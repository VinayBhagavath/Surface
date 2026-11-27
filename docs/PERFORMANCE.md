# Distributed performance measurements

November 27, 2026. Local Docker lab: Next.js standalone worker image
(surface@sha256:5561f9e274ba65d674ea2ad3803a42ee518b4642eadcb876ae96cc516add739c), Nginx, the
Inngest dev server and Redis behind a REST interface, Docker Engine 29.9.3 on Linux/arm64 with 10
virtual CPUs and 7.7 GiB. Host load driver: Node 26. All rates are synthetic.

## What was measured, and how many

| Campaign | Trials | Jobs completed | Extra duplicate submissions | Notes |
|---|---:|---:|---:|---|
| Full research path (`full`) | 40 | 4,000 | 400 | 8 configurations × 5 seeds |
| Unresolved-allele exit (`matrix`) | 40 | 4,000 | 400 | same 8 × 5 |
| Single-worker crash drills | 10 | 10 | 0 | 5 full path + 5 short path |
| Replica-loss drill under load | 5 | 500 | 50 | 1 of 2 replicas killed mid-burst |
| Permanent failure | 1 | 0 (1 failed) | 1 | HTTP 400 at VEP |
| **Total** | **96** | **8,510** | **851** | |

This supersedes the earlier two-seed study (3,200 jobs: 1,600 full-path + 1,600 short-path, which
the previous portfolio reported in mixed ways). Its configuration means are kept in git history.

**Method.** Each trial submits 100 distinct jobs in batches of ten, plus one same-ID repeat per batch
(10 per trial) that must be absorbed idempotently. Burst sends batches as fast as the gateway
acknowledges them; steady pauses 200 ms between batches. Faults: a seeded subset of jobs gets HTTP
429 or 500 on its **first** VEP request and succeeds on retry. Simulated upstreams answer in 15 ms.
Seeds 7, 19, 31, 43 and 57 each run all eight configurations in a seed-specific shuffled order, so
host drift spreads across configurations. **The Inngest dev server is recreated before every
trial:** a first campaign without that reset found it holding every run in memory, 6.6 GiB and 500%
CPU after ~3,000 runs, which would have made later trials measure the orchestrator's history. That
campaign was discarded. The live blinded backtest (a single Node process waiting on remote APIs) ran
on the host during part of this campaign.

Throughput covers first submission to last observed terminal state; the driver samples Redis every
~120 ms, which quantizes latency. Queue p95 is event ingestion to first activation from EMF records.
The concurrency cap counts simultaneously executing steps. Each cell is the mean of per-trial
statistics ± the 95% t-interval half-width across the 5 trials (not a pooled percentile). CPU is
mean aggregate worker utilization (100% = one core); memory is the mean of per-trial peaks.

## Results

### Full research path

40 trials, 4,000 completed jobs, 400 duplicate submissions, 300 connector retries, 0 duplicate commits.

| Replicas | Cap | Traffic | Faults | n | Jobs/s | Queue p95 (s) | Job p50 (s) | Job p95 (s) | Job p99 (s) | Worker CPU (%) | Peak memory (MiB) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | burst | 0% | 5 | 2.97 ± 0.05 | 30.09 ± 0.39 | 17.10 ± 0.26 | 31.75 ± 0.33 | 32.95 ± 0.32 | 48.3 ± 4.7 | 350 ± 25 |
| 2 | 5 | burst | 0% | 5 | 3.03 ± 0.05 | 29.19 ± 0.37 | 16.98 ± 0.34 | 31.23 ± 0.53 | 32.53 ± 0.37 | 65.0 ± 4.1 | 530 ± 90 |
| 4 | 5 | burst | 0% | 5 | 3.03 ± 0.03 | 29.51 ± 0.31 | 16.69 ± 0.30 | 31.19 ± 0.42 | 32.54 ± 0.27 | 84.8 ± 7.5 | 602 ± 180 |
| 2 | 12 | burst | 0% | 5 | 6.94 ± 0.65 | 0.43 ± 0.01 | 8.95 ± 0.95 | 13.98 ± 1.53 | 14.23 ± 1.49 | 134.7 ± 15.0 | 656 ± 61 |
| 2 | 12 | steady | 0% | 5 | 7.03 ± 0.21 | 2.83 ± 1.17 | 7.14 ± 0.49 | 11.69 ± 0.35 | 12.10 ± 0.42 | 132.2 ± 11.7 | 648 ± 28 |
| 2 | 12 | steady | 10% | 5 | 6.96 ± 0.35 | 3.09 ± 2.20 | 7.80 ± 0.93 | 11.96 ± 0.75 | 12.24 ± 0.74 | 131.9 ± 15.6 | 693 ± 91 |
| 2 | 12 | steady | 20% | 5 | 6.77 ± 0.29 | 3.28 ± 2.44 | 7.99 ± 0.61 | 12.29 ± 0.52 | 12.58 ± 0.57 | 122.1 ± 11.7 | 688 ± 63 |
| 2 | 12 | steady | 30% | 5 | 6.60 ± 0.33 | 4.26 ± 2.78 | 7.81 ± 0.52 | 12.60 ± 0.77 | 12.97 ± 0.67 | 122.4 ± 17.4 | 639 ± 54 |

### Unresolved-allele exit (short path)

40 trials, 4,000 completed jobs, 400 duplicate submissions, 300 connector retries, 0 duplicate commits.

| Replicas | Cap | Traffic | Faults | n | Jobs/s | Queue p95 (s) | Job p50 (s) | Job p95 (s) | Job p99 (s) | Worker CPU (%) | Peak memory (MiB) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | burst | 0% | 5 | 23.24 ± 0.25 | 3.67 ± 0.06 | 2.14 ± 0.04 | 3.86 ± 0.09 | 3.98 ± 0.10 | 39.2 ± 7.4 | 177 ± 43 |
| 2 | 5 | burst | 0% | 5 | 23.93 ± 0.52 | 3.56 ± 0.14 | 2.06 ± 0.11 | 3.76 ± 0.13 | 3.90 ± 0.11 | 57.8 ± 11.2 | 272 ± 46 |
| 4 | 5 | burst | 0% | 5 | 23.47 ± 1.06 | 3.58 ± 0.11 | 2.05 ± 0.05 | 3.74 ± 0.11 | 3.89 ± 0.05 | 80.8 ± 15.8 | 409 ± 28 |
| 2 | 12 | burst | 0% | 5 | 55.53 ± 3.52 | 0.50 ± 0.09 | 1.06 ± 0.10 | 1.56 ± 0.17 | 1.67 ± 0.18 | 101.4 ± 39.1 | 279 ± 35 |
| 2 | 12 | steady | 0% | 5 | 40.39 ± 1.27 | 0.27 ± 0.01 | 0.34 ± 0.04 | 0.47 ± 0.06 | 0.55 ± 0.03 | 56.4 ± 7.5 | 361 ± 191 |
| 2 | 12 | steady | 10% | 5 | 37.71 ± 2.80 | 0.27 ± 0.01 | 0.36 ± 0.02 | 0.62 ± 0.08 | 0.90 ± 0.08 | 65.2 ± 8.1 | 263 ± 23 |
| 2 | 12 | steady | 20% | 5 | 35.56 ± 2.72 | 0.30 ± 0.05 | 0.39 ± 0.01 | 0.83 ± 0.06 | 1.00 ± 0.11 | 75.2 ± 31.5 | 290 ± 34 |
| 2 | 12 | steady | 30% | 5 | 34.32 ± 4.10 | 0.37 ± 0.08 | 0.47 ± 0.06 | 0.94 ± 0.09 | 1.07 ± 0.18 | 70.3 ± 14.8 | 282 ± 15 |

### Fault drills

| Drill | n | Jobs per trial | Completed | Result |
|---|---:|---:|---:|---|
| Kill the only worker during the short path | 5 | 1 | 5/5 | kill → visible result median 4.20 s (range 4.17–4.32), 5 commits |
| Kill the only worker during the full path | 5 | 1 | 5/5 | kill → visible result median 5.52 s (range 5.50–5.53), 5 commits |
| Kill 1 of 2 replicas after 30 completions, replacement 10 s later | 5 | 100 | 500/500 | 500 complete report bundles, 0 duplicate commits, p95 15.29 ± 2.64 s, 6.27 ± 0.93 jobs/s |
| Permanent HTTP 400 at VEP | 1 | 1 | 0/1 | failed state, 0 commits, 0 retries |


## Reading the full-path table

- **Replicas do not move throughput at cap 5:** 2.97, 3.03 and 3.03 jobs/s for 1, 2 and 4 replicas,
  while worker CPU rises from 48% to 85%. Queue p95 stays ~30 s: jobs wait for a step slot.
- **The cap does:** two replicas at cap 12 complete 6.94 ± 0.65 jobs/s (2.29× cap 5), with mean
  trial p95 31.2 → 14.0 s (55% lower) and queue p95 29.2 → 0.43 s.
- **Faults are absorbed:** at 30% first-call failures, steady-traffic p95 rises 11.7 → 12.6 s and
  throughput 7.03 → 6.60 jobs/s; every job still completes and commits once.
- **Losing a replica under load:** all 500 jobs complete, all 500 report bundles verified in Redis,
  0 duplicate commits. p95 15.3 s versus 14.0 s without a failure; most bursts finished on the
  surviving replica before the replacement (started 10 s after the kill) was ready.

## Watcher scan

Paired, order-alternating trials after one warm-up pair (FLUSHDB between sizes; each scan checks it
returned the same sorted IDs). Raw: [watch-scan.json](../portfolio/evidence/watch-scan.json).

| Entries | REST requests, original | REST requests, batched | Original median (ms) | Batched median (ms) | Speedup | Pairs |
|---:|---:|---:|---:|---:|---:|---:|
| 250 | 251 | 3 | 103.1 | 2.9 | 36.2× | 9 |
| 1,000 | 1,001 | 6 | 458.1 | 10.1 | 45.3× | 9 |
| 5,000 | 5,001 | 22 | 2,220.7 | 46.9 | 47.4× | 5 |
| 10,000 | 10,001 | 42 | 4,437.2 | 96.4 | 46.0× | 5 |

The original scan made one sequential GET per entry; the batched scan reads the set and legacy index
concurrently, then MGETs 256 rows per request. Both still load every row, so a paged Watcher cron is
the next step once scan time approaches its cadence.

## Live upstream latency

The 74 blinded backtest jobs ran against the real public APIs and xAI. Median scoring time was 28 s
(development) and 34 s (held-out), excluding literature and synthesis, which the backtest skips. The
single full browser run (KCNQ1) took 116 s from ingestion to final metric, including 33 s in ortholog
lookup and 25 s in synthesis. By Little's law, a cap of 12 sustains roughly 12/116 to 12/30, i.e.
0.1–0.4 live jobs/s, far below the synthetic rates above. Each job makes ~5 Ensembl REST requests, so
Ensembl's documented 15 requests/s limit binds only at hundreds of concurrent jobs. Model spend and a
few slow services are the real constraints, which is why production ships cap 5.

## Failure model and limits

Redis and Inngest stayed up in every drill. The study supports comparisons inside this local
configuration. It does not estimate clinical demand, production fault prevalence, the latency of a
model call under load, Fargate performance, or cloud-crash recovery. The AWS account was never
provisioned; cost per job remains unmeasured. Raw trials: [full](../portfolio/evidence/full.jsonl),
[matrix](../portfolio/evidence/matrix.jsonl), [crash](../portfolio/evidence/crash.jsonl),
[full-crash](../portfolio/evidence/full-crash.jsonl),
[full-crash-load](../portfolio/evidence/full-crash-load.jsonl) with its
[per-job timeline](../portfolio/evidence/full-crash-load.timeline.json),
[permanent](../portfolio/evidence/permanent.jsonl).
