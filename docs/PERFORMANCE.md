# Distributed performance measurements

November 27, 2026. Both local matrices used a real Next.js worker image, Inngest, Nginx and shared Redis behind a REST interface. Docker Engine 29.9.3 on Linux/arm64 had 10 virtual CPUs and 8,319,438,848 bytes available. The full-path measurement image was surface@sha256:5561f9e274ba65d674ea2ad3803a42ee518b4642eadcb876ae96cc516add739c. The host load driver ran Node 26.13.1. Each condition ran twice, with seeds 7 and 19. All rates below are synthetic.

The short path returns an empty VEP response and publishes the real unresolved report. The full path simulates scientific and model responses across the entire evidence pipeline, performs the deterministic scoring, then commits and verifies its Watcher row and snapshot. Mocked endpoints run in a separate container. The historical and live public case files are independent of these fixtures.

For each trial 100 distinct IDs were accepted plus 10 same-ID repeat submissions. Burst traffic sent batches of ten as quickly as the gateway acknowledged them. Steady traffic paused 200 ms between batches. The scheduled fault rate applies to the **first VEP request per job**. A seeded permutation selects the affected jobs. They receive an HTTP 429 or 500 and succeed on a later request. The lab injected 15 ms response latency for successful simulated upstream calls. The production retry policy retained randomized jitter.

Throughput covers the first submission through the last observed terminal state. The load driver samples Redis about every 120 ms. This quantizes latency and includes request overhead. Queue p95 measures event ingestion to first activation from EMF records. A concurrency cap counts simultaneously executing steps. An active job can still wait between steps. Percentiles and throughput below are the means of the two per-trial statistics, rather than percentiles pooled across jobs. CPU is mean aggregate worker utilization, where 100% is one core. Memory is the mean of each trial's peak sampled aggregate worker memory. Storage, scheduler and gateway resource consumption are outside these two worker metrics.

## Full research path

All 1,600 jobs completed. There were 160 duplicate submissions and 120 recorded connector retries. Raw measurements are in [the trial file](../portfolio/evidence/full.jsonl).

| Replicas | Cap | Traffic | Faults | Jobs/s | Queue p95 (s) | Job p50 (s) | Job p95 (s) | Job p99 (s) | Worker CPU (%) | Memory (MiB) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | burst | 0% | 3.04 | 29.08 | 15.42 | 31.03 | 32.33 | 53.44 | 355.65 |
| 2 | 5 | burst | 0% | 2.86 | 30.91 | 17.89 | 33.40 | 34.65 | 56.92 | 580.55 |
| 4 | 5 | burst | 0% | 2.87 | 31.23 | 17.62 | 33.20 | 34.30 | 73.43 | 884.60 |
| 2 | 12 | burst | 0% | 6.15 | 2.44 | 9.60 | 15.63 | 15.94 | 127.08 | 601.75 |
| 2 | 12 | steady | 0% | 6.14 | 3.93 | 8.65 | 13.68 | 14.23 | 114.08 | 724.45 |
| 2 | 12 | steady | 10% | 5.92 | 3.62 | 8.48 | 14.44 | 14.87 | 103.73 | 767.70 |
| 2 | 12 | steady | 20% | 5.75 | 3.08 | 9.10 | 15.02 | 15.20 | 89.99 | 800.30 |
| 2 | 12 | steady | 30% | 5.81 | 5.98 | 8.35 | 14.56 | 15.19 | 91.58 | 829.95 |

## Unresolved-allele exit

All 1,600 jobs completed. There were 160 duplicate submissions and 120 recorded connector retries. Raw measurements are in [the trial file](../portfolio/evidence/matrix.jsonl).

| Replicas | Cap | Traffic | Faults | Jobs/s | Queue p95 (s) | Job p50 (s) | Job p95 (s) | Job p99 (s) | Worker CPU (%) | Memory (MiB) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | burst | 0% | 21.59 | 4.00 | 2.29 | 4.21 | 4.33 | 48.53 | 175.75 |
| 2 | 5 | burst | 0% | 21.98 | 3.91 | 2.20 | 4.09 | 4.23 | 65.83 | 322.15 |
| 4 | 5 | burst | 0% | 23.98 | 3.54 | 1.97 | 3.73 | 3.81 | 83.78 | 528.43 |
| 2 | 12 | burst | 0% | 41.71 | 0.84 | 1.35 | 2.11 | 2.17 | 91.33 | 283.55 |
| 2 | 12 | steady | 0% | 39.95 | 0.33 | 0.42 | 0.66 | 0.72 | 69.45 | 401.05 |
| 2 | 12 | steady | 10% | 39.25 | 0.28 | 0.36 | 0.61 | 0.78 | 67.59 | 434.75 |
| 2 | 12 | steady | 20% | 34.49 | 0.32 | 0.38 | 0.81 | 0.97 | 58.05 | 483.90 |
| 2 | 12 | steady | 30% | 32.00 | 0.35 | 0.58 | 0.91 | 1.15 | 51.91 | 552.55 |

## Watcher optimization

After one warm-up pair, nine paired scans of 268 identical records alternated execution order. The measured median of the original serial GET sequence was 123.575 ms. Set membership, the legacy index read and MGET batches reduced that to 3.965 ms (31.2x local speedup). Each scan checked that it returned the same sorted IDs. A single large database round trip is especially valuable when network latency dominates. Both paths still load the watchlist into memory. [Scan timings](../portfolio/evidence/watch-scan.json)

## Failure model and limits

The short-path crash drill killed the only active worker and restarted it. Its single report became visible 4.218 s after the kill. A separate full-path job recovered 5.853 s after the kill and published one report, snapshot and Watcher. Redis and Inngest remained available in both drills. [Full-path crash record](../portfolio/evidence/full-crash.jsonl) A separate permanent-400 trial reached failed with zero commits. Unit and Redis integration tests exercise repeated commit attempts and loss of a successful Redis acknowledgement. [Crash record](../portfolio/evidence/crash.jsonl) · [Permanent failure record](../portfolio/evidence/permanent.jsonl)

Trial order was fixed. Desktop CPU scheduling, other local activity, caching, background work, process restarts and retry jitter contribute noise. Short trials have few resource samples. The local dev server used a 20 ms queue tick and a one-second function retry interval. This study supports comparisons inside the tested configuration. It does not estimate clinical workload demand, production fault prevalence, the latency of a model call, or performance on Fargate.

The single browser-based scientific case took 116.034 s from ingestion to final workflow metric. It used real upstreams, including 33.115 s in ortholog lookup and 24.629 s in synthesis. The AWS account was never provisioned. Infrastructure cost per completed job, sustained production load and cloud-crash recovery time remain unmeasured.
