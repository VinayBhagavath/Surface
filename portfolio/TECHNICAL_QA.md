# Surface | Technical Q&A

For implementation checks and raw results, see the [verification matrix](../docs/VALIDATION.md) and [engineering decisions](../docs/ENGINEERING_DECISIONS.md).

## Ownership and system design

### Why this project at an autonomous healthcare hackathon?

A genetic test can identify a DNA change while its effect on health remains uncertain. Human evidence takes time to build, and researchers can spend time searching across databases and papers. Surface automates evidence collection and follow-up so an expert can review one brief alongside clinical findings.

### Which parts were yours?

“I built the research engine in the original two-person prototype and contributed to literature lookup, intake, voice and results. The follow-on reliability changes and experiments used AI coding assistants.” The project history documents the original research-engine work in 6e6e6ff and the later extension in separate commits.

### Why retain Inngest?

A custom executor would need durable checkpoints, replay, scheduling, concurrency limits and retries. Those services already existed. The missing guarantee was at the boundary between a completed step and the application database. The kill test exercised both layers.

### Why AWS Fargate for the proposed release?

Surface packages as one stateless Next.js container. ECS can replace unhealthy tasks and roll out releases behind an HTTPS load balancer. Kubernetes would add a control plane and operational work without a requirement for custom placement or a service mesh. The ARM64 release was smoke-tested locally. The configuration uses two private Amazon ECS tasks on AWS Fargate, AWS Secrets Manager, Amazon CloudWatch and shared Redis. AWS service behavior and costs are unmeasured. [Deployment runbook](../docs/ECS.md)

### What can Amazon CloudWatch see?

The template ingests Embedded Metric Format records from stdout, plus ALB health and ECS CPU/memory metrics. Stage names are bounded. The correlation field is a truncated hash of the opaque run ID. Genomic evidence and model prompts are workflow data and stay out of these metric records. Redis stores the research report. CloudWatch delivery and billing await an AWS release.

### What prevents overprovisioning?

The template fixes steady state at two tasks, bounds rolling deployment to three, and sets seven-day log retention. It reuses existing network egress. Variable costs still include model calls, ALB traffic, logging and Redis. The checked-in runbook includes teardown. No AWS resources were provisioned for this portfolio.

## Correctness and failure recovery

### Why use Redis atomics instead of a mutex?

A process mutex serializes only that process. Workers A and B can still read and overwrite the same shared index. A lease across workers introduces expiry, stale ownership and fencing. Redis owns the relevant keys and can add each ID with SADD and serialize the guarded publication in Lua. The old JSON index remains readable. New membership uses the Redis set. [Alternatives and migration](../docs/TRADEOFFS.md)

### Why did the existing lock-free code pass ordinary tests?

The original tests covered VCF parsing and scoring. A single registration looks correct. Starting 32 promises together forced all baseline readers to observe the old index before competing writes. Testing the memory and Redis paths matters because one synchronous JavaScript turn and one Redis script implement the same invariant differently.

### Where is the transaction boundary?

Full publication includes the output, snapshot, Watcher row, index membership and terminal marker. A Lua script keeps other clients from observing intermediate writes. Valid key types and a persistent, non-evicting database are assumptions. Redis script runtime failures do not automatically roll back earlier commands. A guard checks mutable index types before initial publication. External API calls and realtime messages sit outside this boundary.

### What if the API receives the same request twice?

The caller reuses the same run ID or supplies an Idempotency-Key on POST. Redis binds that ID to a payload digest. An exact repeat of a pending submission can resend the stable Inngest event. A conflicting payload is rejected. A new ID represents a new investigation, so two legitimate requests about the same public variant remain independent.

### Can you claim exactly-once processing?

The application enforces one committed initial result per retained run ID. An API call can run again if a worker dies before its checkpoint, and a second attempt can incur upstream charges. Inngest retries step execution. Redis serializes the conditional publish operation. Scheduled Watcher revisions are intentional subsequent updates.

### What happens if an API stays unavailable?

The HTTP wrapper uses bounded jittered retries and deadlines. Permanent HTTP 400 at VEP reached the Inngest failure handler and left zero commits. An overdue accepted job is failed by the deadline sweep after the scheduler and storage recover. Optional scientific enrichments can return unavailable data. The UI can recover terminal state by polling, even after missing the live stream.

### How representative is the crash result?

Five SIGKILL-and-restart drills per path: the only worker died mid-job, and the result became visible 5.52 s (median, range 5.50–5.53) later on the full path and 4.20 s on the short path. A harder drill killed one of two replicas after 30 of 100 burst jobs and started a replacement 10 s later: 500/500 jobs completed across five drills, every report bundle verified in Redis, zero duplicate commits, p95 15.3 s versus 14.0 s without a failure. Redis and the Inngest dev server kept running. The drills do not measure loss of an availability zone or of the orchestration database.

## Performance and experimental design

### What was the real bottleneck?

The Inngest step cap. Across full-path synthetic bursts at cap 5, throughput with one, two and four workers was 2.97 ± 0.05, 3.03 ± 0.05 and 3.03 ± 0.03 jobs/s. At two workers and cap 12 it was 6.94 ± 0.65 jobs/s, with mean trial p95 dropping from 31.23 to 13.98 s and queue p95 from 29.19 to 0.43 s. The intervals are 95% t-intervals across five trials per configuration. The cap counts active steps, and the benchmark does not establish production capacity. [Full tables and raw trials](../docs/PERFORMANCE.md)

### How were timings and resource use measured?

The harness polls Redis state about every 120 ms and records submission timestamps per job. Throughput divides completed jobs by the trial's wall time. Worker EMF logs provide queue latency, per-stage timings, retry counts and commits; docker stats samples aggregate worker CPU and memory. Each configuration ran with 5 seeds in a block-randomized order, with the Inngest dev server recreated before each trial, and tables report the mean of per-trial statistics ± the 95% t-interval. The first 5-seed campaign was thrown away after the dev server grew to 6.6 GiB and 500% CPU: later trials would have measured its accumulated history, not the system.

### What changed in the Watcher scan?

The original scan made one sequential REST read per entry after reading the index. The new scan reads both indexes concurrently and batches rows in groups of 256 using MGET. At 10,000 identical entries, median scan time across five paired trials fell from 4.44 s to 96 ms, with 10,001 requests reduced to 42. Both scans read the entire collection, so scan cost still increases with watchlist size. [Scan benchmark](../docs/PERFORMANCE.md#watcher-scan)

## Scientific evidence

### Why change the lead case?

LDLR rs879254403 spans two alternate alleles. The exact Ser allele has conflicting ClinVar submissions. The Cys allele is likely pathogenic. Historical Surface confidence came from an rsID-based run. KCNQ1 c.581C>T is an allele-specific VUS and actually traversed the full system.

### Does low confidence mean benign?

Low describes the support Surface could assemble under its research model. The variant remains clinically uncertain. A database search returning zero mouse phenotypes and a human predictor that favors benignity cannot independently establish a benign classification.

### Was the model deterministic?

The confidence combiner was. It weights gene prior, variant effect and gated cross-species scores at 25%, 40% and 35%. An identical structured input reproduced the same scores across 20 replays. The LLM-selected gate differed between the two live KCNQ1 runs, demonstrating an upstream source of variation. Clinical calibration is a separate research question.

### Did the literature establish this variant's effect?

The literature query was gene- and condition-level. It retrieved a relevant KCNQ1 variant-effect mapping paper by Harvey et al. The pipeline did not establish an allele-specific assay result from that paper. The independent exome frequency check had zero alternate observations and a measured denominator. Neither observation settles pathogenicity.

### Did you backtest against later reclassifications?

Yes. There were 40 development variants and 33 held-out variants in genes excluded from development. ClinGen experts had later established classifications for these alleles. The shipped score reached AUROC 0.76 and 0.80. A candidate weighting of 10% gene prior, 80% variant effect and 10% gated cross-species evidence reached 0.93 on held-out genes. The paired bootstrap 95% interval for the gain was +0.02 to +0.28. AlphaMissense and REVEL had higher held-out point estimates of 0.95 and 0.97. The result is a small retrospective ranking pilot. Production still uses the existing weights. [Cohorts, analysis and limitations](../docs/BACKTEST.md)

### Which held-out case agreed with experts, and why was it uncertain at first?

ACTC1 p.Ile284Phe was studied for hypertrophic cardiomyopathy, a condition in which the heart muscle thickens. An early lab’s 2014 assessment cited limited case evidence and inconclusive computational predictions. In November 2025, the ClinGen cardiomyopathy panel called it likely pathogenic. The panel cited a higher frequency among affected cases than controls, the variant tracking with disease in affected relatives, rarity in population data and computational predictions. [Earlier lab assessments](https://www.ncbi.nlm.nih.gov/clinvar/variation/45191/) · [ClinGen expert rationale](https://erepo.clinicalgenome.org/evrepo/ui/classification/92989cc9-1b37-431b-88dc-403615912054?version=1.0)

In the later label-blinded scoring run, Surface recorded 0.682 and a high research-confidence label. AlphaMissense (0.9806) and REVEL (0.924) both pointed to a damaging change, and the mechanism check reduced the contribution of the mouse knockout result. Surface’s recorded frequency field was missing. The panel had evidence from patients and families, and both evaluations drew in part on computational prediction. This is one selected agreement in the held-out set. The same evaluation includes false positives and misses. [ACTC1 recorded run, ClinVar ID 45191](evidence/backtest/heldout-runs.jsonl) · [Backtest results](../docs/BACKTEST.md)

### What did Surface find that the original test couldn’t determine?

The test detected the A-to-T variant. Several labs saw the exact change and initially classified its significance as uncertain. Surface evaluated evidence about its possible effect on heart disease. In a later retrospective run with the expert label withheld, the high research score agreed with ClinGen’s likely pathogenic classification. Surface used contemporary data and its benchmark shared some predictor inputs with the panel’s review. The contribution was to assemble and filter evidence for a known change, including withholding weight from a poorly matched animal experiment. [Original lab submissions](https://www.ncbi.nlm.nih.gov/clinvar/variation/45191/) · [Independent panel evidence](https://erepo.clinicalgenome.org/evrepo/ui/classification/92989cc9-1b37-431b-88dc-403615912054?version=1.0) · [Backtest protocol and limits](../docs/BACKTEST.md)

### What does the ACTC1 mouse experiment tell us?

ClinVar lists an A-to-T substitution at coding position 850 on transcript NM_005159.5. The genomic reference uses the opposite strand and lists T-to-A. The protein change is p.Ile284Phe. Surface maps the human gene to the corresponding mouse gene and queries the International Mouse Phenotyping Consortium. The consortium recorded complete preweaning lethality in mice homozygous for its knockout allele. [ClinVar allele record](https://www.ncbi.nlm.nih.gov/clinvar/variation/45191/) · [Mouse phenotype data](https://www.mousephenotype.org/data/genes/MGI%3A87905)

That experiment removes gene function, while the human variant changes one amino acid. The recorded mechanism gate used a 0.10 compatibility multiplier, leaving a cross-species score of 0.09. The high overall score depended mainly on the human evidence layers, including agreement between predictors. This was a retrospective agreement with the panel, whose review included affected families and case enrichment. [Recorded backtest row, ClinVar ID 45191](evidence/backtest/heldout-runs.jsonl) · [ClinGen expert rationale](https://erepo.clinicalgenome.org/evrepo/ui/classification/92989cc9-1b37-431b-88dc-403615912054?version=1.0)

### How did you keep the model from just remembering the answer?

The evaluation masks ClinVar at the step boundary. Calls that influence the score receive the gene, consequence class, predictor scores and phenotypes, with allele identifiers withheld. Literature search and brief synthesis are skipped because they cannot affect scoring. These controls reduce direct label exposure. The API data and model knowledge are contemporary, and predictors may have been trained or calibrated on public labels overlapping the cohort. [Evaluation protocol](../docs/BACKTEST.md)

### How do I know you didn't tune on the test set?

The protocol and the development cohort were committed (9cdb97d) before any variant was scored. After the development run, the candidate weights and the held-out selection rule were committed (6e57ad7) before the held-out cohort existed, and the held-out cohort (ca94d33) before its first score. The one deviation, 33 instead of 40 held-out variants because the gene-disjoint pool ran out, is recorded.

### Why not just ship REVEL?

On ranking alone you nearly could, and the backtest says so. Surface's contribution is the explanation around the number: whether a mouse knockout can model this mechanism, which evidence disagrees, and what result would change the call. The mechanism gate was the one gene-level component that improved ranking in both sets (+0.03, +0.06).

### Why did the featured SGCA case score low?

REVEL 0.86 pointed to damage, but AlphaMissense 0.47 was ambiguous, and gnomAD constraint gave SGCA a low gene prior (0.30) because it causes recessive disease: losing one copy is tolerated in the population. The panel's likely pathogenic call rested on patient data Surface does not see. It was named before the backtest, so it stays in the portfolio as a miss.
