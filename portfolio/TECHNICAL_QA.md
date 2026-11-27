# Technical Q&A

### Which parts were yours?

The original repository records two contributors. Vinay Bhagavath authored the research-engine commit 6e6e6ff, later literature integration and several intake, voice and result-view changes. The V2 commits record this Codex-assisted extension. The presentation credits the shared prototype separately from the new experiments.

### Why change the lead case?

LDLR rs879254403 spans two alternate alleles. The exact Ser allele has conflicting ClinVar submissions. The Cys allele is likely pathogenic. Historical Surface confidence came from an rsID-based run. KCNQ1 c.581C>T is an allele-specific VUS and actually traversed the full system.

### Does low confidence mean benign?

Low describes the support Surface could assemble under its research model. The variant remains clinically uncertain. A database search returning zero mouse phenotypes and a human predictor that favors benignity cannot independently establish a benign classification.

### Was the model deterministic?

The confidence combiner was. It weights gene prior, variant effect and gated cross-species scores at 25%, 40% and 35%. An identical structured input reproduced the same scores across 20 replays. The LLM-selected gate differed between the two live KCNQ1 runs, demonstrating an upstream source of variation. Clinical calibration is a separate research question.

### Did the literature establish this variant's effect?

The literature query was gene- and condition-level. It retrieved a relevant KCNQ1 variant-effect mapping paper by Harvey et al. The pipeline did not establish an allele-specific assay result from that paper. The independent exome frequency check had zero alternate observations and a measured denominator. Neither observation settles pathogenicity.

### Why retain Inngest?

A custom executor would need durable checkpoints, replay, scheduling, concurrency limits and retries. Those services already existed. The missing guarantee was at the boundary between a completed step and the application database. The kill test exercised both layers.

### What if the API receives the same request twice?

The caller reuses the same run ID or supplies an Idempotency-Key on POST. Redis binds that ID to a payload digest. An exact repeat of a pending submission can resend the stable Inngest event. A conflicting payload is rejected. A new ID represents a new investigation, so two legitimate requests about the same public variant remain independent.

### Can you claim exactly-once processing?

A worker can complete a scientific API call, crash before the checkpoint, and repeat that call. Inngest handles redelivery. Surface guards the first result commit in Redis. Repeated attempts can consume resources. Exactly one initial report was visible in the tested races. Watcher revisions are intentional subsequent updates.

### Where is the transaction boundary?

Full publication includes the output, snapshot, Watcher row, index membership and terminal marker. A Lua script keeps other clients from observing intermediate writes. Valid key types and a persistent, non-evicting database are assumptions. Redis script runtime failures do not automatically roll back earlier commands. A guard checks mutable index types before initial publication. External API calls and realtime messages sit outside this boundary.

### Why did the existing lock-free code pass ordinary tests?

The original tests covered VCF parsing and scoring. A single registration looks correct. Starting 32 promises together forced all baseline readers to observe the old index before competing writes. Testing the memory and Redis paths matters because one synchronous JavaScript turn and one Redis script implement the same invariant differently.

### What happens if an API stays unavailable?

The HTTP wrapper uses bounded jittered retries and deadlines. Permanent HTTP 400 at VEP reached the Inngest failure handler and left zero commits. An overdue accepted job is failed by the deadline sweep after the scheduler and storage recover. Optional scientific enrichments can return unavailable data. The UI can recover terminal state by polling, even after missing the live stream.

### How representative is the crash result?

Two local SIGKILL and restart trials measured 4.218 seconds for a short job and 5.853 seconds for a full research job with a snapshot and Watcher. Each interval includes redelivery and visibility through a polling sampler. Redis and the Inngest dev server kept running. The test does not measure loss of an AWS availability zone or failure of the orchestration database.

### What was the real bottleneck?

At cap five, one, two and four replicas averaged 3.04, 2.86 and 2.87 full-path jobs/s respectively. Two replicas at cap twelve averaged 6.15 jobs/s. The Watcher scan also amplified network latency through per-row GETs. The measured scan change replaced 269 requests with four, and median latency fell from 123.6 to 4.0 ms. The full live case spent much longer in external calls than in storing its result.

### How were timings and resource use measured?

The harness polls Redis state about every 120 ms and records submission timestamps per job. Throughput divides completed jobs by the trial's wall time. Application logs provide queue latency, retry counts and commits. Docker stats samples aggregate worker CPU and RSS-like memory usage. One fully used core is 100% CPU. Short trials provide sparse samples. The charts use the mean of two trial statistics and do not imply a pooled percentile or confidence interval.

### What can CloudWatch see?

The template ingests Embedded Metric Format records from stdout, plus ALB health and ECS CPU/memory metrics. Stage names are bounded. The correlation field is a truncated hash of the opaque run ID. Genomic evidence and model prompts are workflow data and stay out of these metric records. Redis stores the research report. CloudWatch delivery and billing await an AWS release.

### What prevents overprovisioning?

The template fixes steady state at two tasks, bounds rolling deployment to three, and sets seven-day log retention. It reuses existing network egress. Variable costs still include model calls, ALB traffic, logging and Redis. The checked-in runbook includes teardown. No AWS resources were provisioned for this portfolio.

### Could you backtest against later reclassifications?

SGCA p.Ala107Val had uncertain submissions before a ClinGen expert panel classified it as likely pathogenic for recessive limb-girdle muscular dystrophy. A valid historical evaluation needs dated datasets, literature and a model whose knowledge cannot include the eventual label. The current live pipeline lacks these controls, so retrospective accuracy remains unmeasured.
