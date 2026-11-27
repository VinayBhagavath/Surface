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

Five SIGKILL-and-restart drills per path: the only worker died mid-job, and the result became visible 5.52 s (median, range 5.50–5.53) later on the full path and 4.20 s on the short path. A harder drill killed one of two replicas after 30 of 100 burst jobs and started a replacement 10 s later: 500/500 jobs completed across five drills, every report bundle verified in Redis, zero duplicate commits, p95 15.3 s versus 14.0 s without a failure. Redis and the Inngest dev server kept running. The drills do not measure loss of an availability zone or of the orchestration database.

### What was the real bottleneck?

The Inngest step-concurrency cap. At cap 5, one, two and four replicas completed 2.97, 3.03 and 3.03 full-path jobs/s while worker CPU climbed from 48% to 85%, and queue p95 sat near 30 s. Two replicas at cap 12 completed 6.94 jobs/s (2.29×), with p95 down 55% (31.2 → 14.0 s) and queue p95 0.4 s. The Watcher scan was a second, separate bottleneck: one REST round trip per entry. Batching cut 10,000 entries from 10,001 requests to 42 and from 4.4 s to 96 ms.

### How were timings and resource use measured?

The harness polls Redis state about every 120 ms and records submission timestamps per job. Throughput divides completed jobs by the trial's wall time. Worker EMF logs provide queue latency, per-stage timings, retry counts and commits; docker stats samples aggregate worker CPU and memory. Each configuration ran with 5 seeds in a block-randomized order, with the Inngest dev server recreated before each trial, and tables report the mean of per-trial statistics ± the 95% t-interval. The first 5-seed campaign was thrown away after the dev server grew to 6.6 GiB and 500% CPU: later trials would have measured its accumulated history, not the system.

### What can CloudWatch see?

The template ingests Embedded Metric Format records from stdout, plus ALB health and ECS CPU/memory metrics. Stage names are bounded. The correlation field is a truncated hash of the opaque run ID. Genomic evidence and model prompts are workflow data and stay out of these metric records. Redis stores the research report. CloudWatch delivery and billing await an AWS release.

### What prevents overprovisioning?

The template fixes steady state at two tasks, bounds rolling deployment to three, and sets seven-day log retention. It reuses existing network egress. Variable costs still include model calls, ALB traffic, logging and Redis. The checked-in runbook includes teardown. No AWS resources were provisioned for this portfolio.

### Did you backtest against later reclassifications?

Yes, label-blinded. 40 development and 33 held-out variants (no shared genes) that were uncertain or conflicting in ClinVar before a ClinGen expert panel classified them. The shipped score reached AUROC 0.76 and 0.80. The gene-constraint layer alone scored 0.31 and 0.34, below chance, because every cohort variant already sits in an established disease gene. A variant-led weighting frozen after development raised held-out AUROC to 0.93 (paired 95% CI for the gain +0.02 to +0.28). It matches AlphaMissense (0.95) and REVEL (0.97) and does not beat them. Details: docs/BACKTEST.md.

### How did you keep the model from just remembering the answer?

Three controls. ClinVar is masked at the step boundary, so the classification never reaches the early-exit check, the model or the stored evidence. The model calls that feed the score (predictor reading, mechanism gate, cross-species relevance, gene-mechanism Live Search) receive the gene symbol, consequence class, scores and phenotypes, never the variant ID, HGVS or protein change; you can't recall a variant you can't name. Literature and prose synthesis are skipped because they can't change the score. What remains is gene-level knowledge, which the production system legitimately uses, and predictor training/calibration overlap, which is stated in the protocol.

### How do I know you didn't tune on the test set?

The protocol and the development cohort were committed (9cdb97d) before any variant was scored. After the development run, the candidate weights and the held-out selection rule were committed (6e57ad7) before the held-out cohort existed, and the held-out cohort (ca94d33) before its first score. The one deviation, 33 instead of 40 held-out variants because the gene-disjoint pool ran out, is recorded.

### Why not just ship REVEL?

On ranking alone you nearly could, and the backtest says so. Surface's contribution is the explanation around the number: whether a mouse knockout can model this mechanism, which evidence disagrees, and what result would change the call. The mechanism gate was the one gene-level component that improved ranking in both sets (+0.03, +0.06).

### Why did the featured SGCA case score low?

REVEL 0.86 pointed to damage, but AlphaMissense 0.47 was ambiguous, and gnomAD constraint gave SGCA a low gene prior (0.30) because it causes recessive disease: losing one copy is tolerated in the population. The panel's likely pathogenic call rested on patient data Surface does not see. It was named before the backtest, so it stays in the portfolio as a miss.
