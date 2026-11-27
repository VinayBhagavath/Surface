# Engineering trade-offs

Each decision below names the alternatives that were considered, why they lost, and the
measurement or failure mode that settled it. Details of the mechanisms are in
[ENGINEERING_DECISIONS.md](ENGINEERING_DECISIONS.md); measurements are in
[PERFORMANCE.md](PERFORMANCE.md).

## 1. Atomic Redis operations instead of locks

**Problem.** The Watcher index was a JSON array: read, append, write. 32 registrations in one
event-loop turn left 1 ID visible (`lib/store.test.ts`). Report, snapshot, Watcher row and terminal
state also had to become visible together, exactly once per run ID, across replicas and retries.

| Option | Why not |
|---|---|
| Process-local mutex | Serializes one Node process. Two Fargate tasks still race. |
| Distributed lease (Redlock-style `SET NX PX`) | Needs a TTL, fencing tokens and stale-owner recovery. A GC pause longer than the lease lets two writers proceed; the store still has to check a fence. More moving parts than the bug. |
| Optimistic `WATCH`/`MULTI` | Not available through the stateless Redis REST interface the deployment uses (no connection affinity). |
| Move to Postgres transactions | Correct, but adds a second datastore, migrations and a connection pool to a project whose state is a few keys per run. |
| **Chosen: `SADD` for membership, one `EVAL` script per commit** | Redis runs a script to completion before the next command, so the guarded commit (output key absent → write all keys + state) is one serialized step at the database that owns the keys. No lease, no clock assumptions. |

**Cost of the choice.** Scripts are not rollback transactions: a runtime error midway leaves
earlier writes, so the script validates key types before its first write. Redis must be
persistent and non-evicting. A lost reply is ambiguous until the retry reads the committed
state; the replay test (`SURFACE_TEST_REDIS=1`) drops a real reply and proves the retry keeps
the original output.

## 2. Inngest instead of a custom queue/orchestrator

| Option | Why not |
|---|---|
| In-process `Promise` pipeline (the hackathon original) | A restart loses the job. No retry, no backpressure. |
| BullMQ / SQS + hand-written workers | Gives delivery, not step memoization: a crash after 6 of 12 steps re-runs every paid model call. I would own retries, dead-lettering, concurrency limits and a scheduler for the Watcher cron. |
| Temporal | Same durable-step model, but a cluster (or Temporal Cloud) to operate and a worker SDK unlike the existing Next.js deployment. |
| AWS Step Functions | Durable, but each step becomes a Lambda or activity, the Realtime stream needs another path, and local dev loses parity. |
| **Chosen: Inngest v3 steps + Realtime** | Each `step.run` result is checkpointed, so a replayed job skips finished stages (5.5 s median from worker kill to visible result, n = 5; 500/500 jobs completed when one of two replicas was killed mid-burst). Concurrency caps, retries with `RetryAfterError`, cron and idempotency keys come with it. |

**Cost of the choice.** Inngest guarantees at-least-once step execution, not exactly-once. An
external call can run twice if the worker dies before checkpointing, so result uniqueness is
enforced by the Redis commit (1), not assumed from the orchestrator. Vendor coupling is limited
to `inngest/` and `lib/pipeline` takes a generic `runStep`, which is how the backtest runner
reuses the same orchestrator outside Inngest.

## 3. ECS Fargate instead of Kubernetes

| Option | Why not |
|---|---|
| EKS | ~$73/month control plane before any node, plus node groups, ingress controller, IRSA and upgrades. The workload is one stateless container with no sidecars, no custom scheduling and no service mesh. |
| Lambda | Next.js standalone server, Inngest step callbacks and an always-warm Realtime path fit a long-running container better than per-request functions; local Docker parity would also be lost. |
| **Chosen: 2 × Fargate tasks (0.5 vCPU, 1 GiB, ARM64) behind an ALB** | Rolling deploys with a circuit breaker, health checks that ping Redis, Secrets Manager injection and CloudWatch EMF with no cluster to run. |

**Cost of the choice.** No pod-level autoscaling primitives or Kubernetes tooling to demonstrate.
Deployment is prepared but **not provisioned**; `scripts/aws/smoke-test.sh` is the budget-guarded
procedure to run once authorized.

## 4. Concurrency cap versus upstream rate limits

**Measured.** Adding replicas did not help: 1, 2 and 4 replicas at cap 5 completed
2.97–3.03 jobs/s (5 trials each) while worker CPU rose from 48% to 85%. Raising the Inngest
step-concurrency cap from 5 to 12 at two replicas gave 2.29× throughput (6.94 jobs/s) and cut p95
by 55% (31.2 → 14.0 s); queue p95 fell from 29 s to 0.4 s. The cap, not CPU, was the bottleneck.

**Why production still ships cap 5.** In the lab each simulated upstream answers in 15 ms. Live,
a job holds a slot for 30 s (median scoring time across 74 real backtest jobs) to 116 s (the full
KCNQ1 brief, 33 s of it in ortholog lookup). By Little's law, sustainable throughput ≈ cap ÷ job
time, so cap 12 is ≈ 0.1–0.4 live jobs/s.
Each job makes ~5 Ensembl REST requests, so the documented 15 requests/s Ensembl limit binds only
near a few hundred concurrent jobs. The binding constraints are xAI spend per job and the
latency of a few slow public services. Raising the cap is a cost decision, not a CPU one.

| Option | Why not (yet) |
|---|---|
| Autoscale replicas on CPU | CPU was not the bottleneck; more tasks did not raise throughput at a fixed cap. |
| Per-upstream token buckets (Inngest `throttle` keyed by host) | The right next step once real traffic exists; today no upstream is near its published limit. |
| **Chosen: one global cap, `RetryAfterError` on 429/503, full-jitter backoff** | Simple to reason about, and the measured fault matrix shows bounded p95 growth at 30% first-call failures. |

## 5. Batched Watcher reads instead of one GET per entry

The legacy scan made N + 1 sequential REST round trips. `MGET` in batches of 256 makes
⌈N/256⌉ + 2 (two index reads in parallel). At 10,000 entries: 10,001 → 42 requests and
4,437 → 96 ms median (46×). The alternative of `SCAN`-ing keys was rejected because it is not snapshot-consistent
and still returns every row. At large N the scan still loads every row; a paged cron is the next
step when scan time approaches the Watcher cadence.
