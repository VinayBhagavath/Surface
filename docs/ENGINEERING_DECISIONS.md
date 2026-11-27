# Engineering decisions and validation

## Starting point

Baseline b4ab8f10bd1d5f98a99242985b2e75d3697bd0fd. The Next.js 16.2.9 application already accepted VCFs in the browser, annotated variants, streamed Inngest steps, assembled evidence with public APIs and Grok, generated a Doctor Brief and scheduled Watcher rechecks. Date of this investigation was November 27, 2026. Baseline lint and type checking passed. Vitest passed 12 tests in 150 ms. PROGRESS.md recorded a 33-event LDLR run and a Watcher registration, with no baseline distributed throughput series.

Repository attribution supports Vinay Bhagavath's original research-engine commit 6e6e6ff and later upload, result-view, voice and reliability work (4f51963, c727e40, eeca04b). The prototype has two authors. V2 engineering and experiments were implemented with Codex assistance. Git authorship and the project notes support specific contributions, rather than a claim of sole authorship.

## Allele identity precedes scoring

The original parser favored rsID and MyVariant selected the first search result. LDLR rs879254403 has two ClinVar alleles with different classifications. GRCh38 SNVs now carry the called alternate base into VEP, the MyVariant hg38 variant endpoint and the Watcher. Ambiguous MyVariant searches require more specific input. Coverage includes two ALT alleles and genotype 0/2. Complex variants and unrecognized assemblies still use the existing identifier path and need separate validation. Fresh scientific evidence and accessions are in CASE_STUDY.md.

## One shared writer boundary

At baseline, registerWatch read a JSON array, appended and rewrote it. Same-turn Promise.all on 32 distinct IDs retained only the last ID. Two disjoint field patches also lost one field. In V2, Redis SADD records unique IDs. Updates merge the JSON row inside one EVAL invocation. Empty, early-exit and unresolved reports have their own semantics. Full investigations publish output, snapshot, watch row, set membership and terminal state before the completion event. A Watcher change uses the last snapshot revision as a compare-and-set condition before appending to the brief. Each Watcher invocation iterates its entries serially. Overlapping invocations can interleave steps, so changed snapshots use a revision guard.

A process-local mutex only coordinates calls inside one process. A leased lock would need timeout, fencing and stale-owner recovery. Redis already serializes a short script at the database that owns these keys. An initial publication guarded by the output key chooses one winner across retries. The established per-run JSON keys keep old outputs readable. listWatch unions the old JSON index and the new set. Registration preserves a previously patched row. Drain v1 writers before cutover since old code cannot discover new set members.

Scripts require a non-evicting persistent Redis deployment that supports these keys together. Script isolation does not roll back writes following a runtime error. Publication checks mutable collection types before writing. A failed network call is ambiguous until a retry reads the committed state. Loss of the entire Redis database, unauthorized key mutations and a permanently unavailable orchestrator are outside the tested failure model.

## Delivery, deadlines and terminal states

The UI generates a random run ID and keeps it for retries of the same intake. A Redis reservation binds that ID to a digest of variant and context. Reuse with a different payload returns a conflict. Inngest receives a stable event ID and function idempotency key. Acceptance is the successful send acknowledgement. A pending reservation can predate acceptance. Retrying the send after a dropped acknowledgement uses the original ID. Once active or terminal, the submission returns the existing run. The UI polls durable state so browser reconnects and missed completion messages recover.

Inngest owns scheduling, step checkpoints, replay, retries and the concurrency cap. Surface owns payload binding, visible status and the guarded result bundle. An external API call may run again after a crash before checkpointing. Result commit uniqueness lasts as long as the Redis output and terminal state are retained. An exhausted execution invokes the failure handler. A five-minute sweep expires at most 256 reservations per queue per tick after a two-hour pending or active deadline. The scheduler's function finish limit is 90 minutes. Recovery of Redis and the scheduler is required for eventual observation. The project does not promise exactly-once execution.

## Retry policy and telemetry

Each scientific HTTP attempt has an abort deadline covering headers and body. Recoverable HTTP 408, 429, 5xx and network failures get a bounded exponential delay with full jitter. The wrapper honors short Retry-After values. Long 429/503 waits propagate to Inngest via RetryAfterError. Permanent HTTP client errors terminate the step. Optional enrichments may report unavailable data. The model wrapper validates each structured response and permits one repair. Nested attempt budgets can still increase upstream load.

CloudWatch Embedded Metric Format sends submission, queue, stage, terminal, timeout, retry and duplicate counters/timers to stdout. Pending/active are periodic Redis counts. ECS supplies CPU and memory, and ALB supplies healthy targets. A hashed job ID correlates logs and stays outside metric dimensions. The HTTP counters cover fetchJson calls; xAI's SDK has a separate bounded retry policy. Counters are best-effort observations, particularly around a lost acknowledgement. Redis is the authority. The crash harness clocks a known termination against the recovered result. Unplanned cloud-crash recovery time still requires a timed fault drill. Workflow inputs and stored briefs contain the intended research evidence and require access control.

## Capacity and the Watcher bottleneck

The original watchlist loaded each row with a sequential network request. The replacement reads both indexes concurrently and fetches rows with MGET batches of 256. On 268 identical rows the legacy sequence required 269 REST commands and the new scan required four. Nine paired timed trials gave median durations of 123.6 and 4.0 ms. The new read still scales with the number and size of rows. A paged Watcher schedule becomes appropriate when scan duration approaches its cadence.

Two 16-trial local matrices measured the unresolved exit and the full research path. In the full-path burst, two replicas averaged 2.86 jobs/s at cap 5 and 6.15 at cap 12. Mean trial p95 fell from 33.40 to 15.63 s. At cap 5, four replicas averaged 2.87 jobs/s, with more memory in use. The short exit produced 22.0 and 41.7 jobs/s at the two caps. Workload shape matters. The live KCNQ1 case spent tens of seconds in individual external calls. Production defaults to five simultaneous executing steps pending upstream quota and cost measurements. The active-job gauge includes runs between steps and can exceed that cap. Seeds control the first-request faults. OS scheduling and retry jitter remain variable. [Inngest concurrency semantics](https://www.inngest.com/docs/durable-execution/flow-control/concurrency)

## Deployment choice

ECS Fargate supplies the two replicas, rolling replacement, health checking and a CloudWatch integration without introducing a Kubernetes control plane. The image is a non-root Next standalone build, with public and static assets copied into the runtime stage. One immutable build is shared by all replicas. The template uses existing private egress, TLS, Secrets Manager and shared Redis. The ALB admits researchers from the designated CIDR and signed Inngest callbacks. The template targets Linux/arm64, the architecture used for the local multi-replica measurements. An exploratory amd64 build on this ARM host reached Next.js route generation and then its QEMU process exited with signal 11. A native amd64 release was not validated. cfn-lint validated the template. AWS behavior and cost need a separately authorized deployment. Kubernetes experiments were deferred.

## Scientific inference

The confidence combiner weights gene prior, variant effect and gated mouse evidence at 0.25, 0.40 and 0.35. The model proposes input judgments and prose. Gate values on two fresh calls for the same allele differed (0.45 and 0.85). Both yielded low overall confidence. Identical scored inputs replay deterministically. Clinical calibration, prediction accuracy and prospective utility require independent labeled cohorts.
