# Surface | 10-minute presentation

Vinay Bhagavath · Blue Origin Software Developer internship portfolio. The PDF contains every visual needed for the talk. Use the terminal-state result on page 3 and the two-replica comparison on page 4 as the main engineering examples.

## 0:00–2:30 · A public allele and a real result

**0:00–0:40.** A VUS leaves a researcher with scattered evidence and a concrete question. Does this particular change plausibly affect the gene in a way that fits the condition? Introduce Surface by pointing to the report. The uploaded file is synthetic. The allele, databases, literature and model calls in this case are real.

**0:40–1:20.** Explain why the original LDLR example changed. An rsID identifies a site that can have multiple alternate bases. At this one, T>C gives serine and has conflicting classifications. T>G gives cysteine and is listed as likely pathogenic. The old lookup requested the first match. Preserving the VCF alternate base changed both the software and the choice of case. The KCNQ1 C>T fixture has a verified uncertain classification.

**1:20–2:05.** Point to p.Ala194Val. KCNQ1 encodes a component of a cardiac potassium channel. Reduced current can delay repolarization. AlphaMissense and REVEL disagreed. The allele was unobserved among 1,459,402 called exome alleles in a separate gnomAD check. The animal query found a one-to-one ortholog but no significant knockout phenotype. The browser run produced low research confidence and a Doctor Brief in about 116 seconds. The clinical classification stayed uncertain.

**2:05–2:30.** Attribute the work. The original team built Surface. My commits included the research engine, literature lookup and later voice and result-view work. The Codex-assisted portfolio extension added allele verification, atomic publication, fault experiments and performance measurement. Explain the individual implementation details you have reviewed and can defend.

## 2:30–4:30 · Follow one job

**2:30–3:15.** Walk left to right. The browser supplies a stable run ID. The app binds it to a digest of the allele and context. It acknowledges submission after Inngest accepts the event. A subsequent callback can reach any replica. Inngest remembers completed steps. Redis holds the user-visible state, report and Watcher.

**3:15–3:55.** Explain a scientific decision. The mouse evidence is multiplied by a mechanism-compatibility gate before it contributes to confidence. A knockout models a loss of gene function. If the human disease acts through a gain of function, a severe mouse phenotype can have little relevance. The arithmetic is deterministic with fixed inputs. The model's judgments can vary. The KCNQ1 gate was 0.45 in the direct run and 0.85 in the browser run. Both overall labels were low.

**3:55–4:30.** Describe the AWS release boundary. The prepared template uses ECR, an HTTPS ALB, two private Fargate tasks and a shared Redis REST store. Worker readiness includes a storage ping. ECS already supplies the required placement and replacement. The image ran locally and the template passed static validation. AWS provisioning, billing and cloud failover measurements remain pending.

## 4:30–7:30 · Reconstruct the failure

**4:30–5:20.** Use two fingers to represent two workers reading the empty index. Each appended its own ID and wrote the entire array. Both calls returned successfully. The last assignment made the first Watcher invisible to the scheduler. The row itself still existed. In the deterministic 32-registration test, only one ID remained discoverable.

**5:20–6:05.** Explain the repair in database terms. Redis SADD makes membership unique. A short script merges a Watcher patch where the row lives. A guarded result commit writes the report, snapshot, Watcher and terminal state inside one serialized invocation. A process-local mutex cannot span replicas. A distributed lease adds ownership and expiry mechanics to a problem the data store can already serialize.

**6:05–6:50.** Walk through the ambiguous acknowledgement. Redis commits and the worker loses the response. Inngest may invoke that step again. The second attempt sees the existing result. Twelve contenders produced one committed report. A late failure callback cannot turn a completed run into a failed run. The Watcher can later append a legitimate evidence update using a snapshot revision check.

**6:50–7:30.** Walk through the measured fault. The harness observed an active job, killed the only worker, then restarted it. Inngest and Redis remained available. The full research job published its report and Watcher 5.85 seconds after the kill. A separate short job recovered in 4.22 seconds. A permanent HTTP 400 produced a failed state and zero commits. A deadline sweep covers stranded reservations after services recover. An indefinite storage outage lies outside these guarantees.

## 7:30–10:00 · Read the measurements

**7:30–8:10.** Identify the workload and unit before reading bars. Each trial submits 100 synthetic jobs, plus ten repeated submissions. Seeds 7 and 19 determine which first upstream calls fail. The application, Redis, load balancer, orchestration and scoring are real. Synthetic upstreams control latency and avoid burning real API quota. The two plots show different traffic patterns. Latency is measured from submission to the observed terminal state.

**8:10–8:55.** Compare the first three bars with a fixed Inngest concurrency of five. Then hold the replica count at two and move the cap from five to twelve. Full-path throughput rose from 2.86 to 6.15 jobs/s, and mean trial p95 end-to-end latency fell from 33.40 to 15.63 s. More app processes cannot by themselves remove a scheduler limit. Discuss the 30% first-call-failure condition on the right. Two repeats support a local engineering comparison. They are insufficient for a broad performance claim.

**8:55–9:35.** Explain the Watcher optimization independently. The sequential implementation fetched one indexed row per network round trip. Batching reduced 269 requests to four for 268 records in this trial. Nine paired scans measured about 124 ms versus 4 ms at the median. Both paths returned the same IDs. This removes read overhead during rechecks and still leaves the cost of querying upstreams for each Watcher.

**9:35–10:00.** Close with the limits. The live run spent 33 seconds in ortholog lookup and 25 seconds in synthesis. Local synthetic throughput cannot predict those upstream quotas or their cost. The next evidence worth collecting is a bounded ECS measurement and a frozen, independently labeled scientific evaluation. Leave page 4 on screen for questions.
