# Surface | 10-minute presentation

Vinay Bhagavath · Blue Origin Software Development Engineer internship portfolio. One page of the
PDF per section; every number below is in `portfolio/evidence` and the docs it cites.

## 0:00–2:45 · Page 1: does the score point the right way?

**0:00–0:30 · Problem.** A VUS is a DNA change nobody can yet call harmful or harmless. Surface
gathers human predictors, gene constraint, mouse knockout data and literature into one scored brief.
A score like that is only useful if it points the right way *before* experts decide.

**0:30–1:20 · The test.** ClinGen expert panels publish dated decisions. I took variants that were
uncertain or conflicting in ClinVar before a panel ruled, masked ClinVar, and ran the real pipeline.
The leakage risk is the LLM remembering the answer, so I checked: the model calls that feed the
score get the gene, scores and phenotypes, never the variant ID. Protocol, cohort and any change to
it were committed to git *before* scoring. Total model cost $2.15.

**1:20–2:15 · What it found.** Point at the layer chart. The shipped score reached 0.76 AUROC: better
than chance, worse than its own predictor layer. Gene constraint was *anti*-predictive, 0.31 and
0.34. Every variant here is already in a disease gene, so gene-level evidence can't separate them,
and it had 60% of the weight. I froze a variant-led weighting after the development set and tested
it once on 33 variants in genes the development set never saw: 0.80 → 0.93, paired 95% CI for the
gain +0.02 to +0.28. The mechanism gate, the idea the original project was built on, was the one
gene-level piece that helped in both sets.

**2:15–2:45 · Honesty.** Re-weighted, Surface matches AlphaMissense and REVEL; it does not beat them.
The pre-registered SGCA case was a miss: it scored low, and the panel called it likely pathogenic.
KCNQ1 shows the other side: still a VUS, Surface held it low and named the assay that would change it.

## 2:45–4:45 · Page 2: five decisions and what they ruled out

**2:45–3:15 · One job, left to right.** Browser keeps a stable run ID. Next.js binds it to a payload
digest and acknowledges only after Inngest accepts the event. Inngest checkpoints each step. Redis
holds the report, snapshot, Watcher row and terminal state.

**3:15–4:25 · Walk the table.** For each row: the alternative, why it lost, and the measurement.
- Redis script vs locks: a mutex is per process; a lease needs TTLs and fencing and fails on a long
  GC pause; WATCH/MULTI needs connection affinity that the REST interface doesn't have.
- Inngest vs a queue: a queue gives delivery, not step memoization, so a crash would re-run paid
  model calls. Its steps are at-least-once, which is why the commit guard lives in Redis.
- Fargate vs EKS: one stateless container doesn't justify a control plane. Prepared, not provisioned.
- Concurrency: covered on page 4.
- Watcher scan: N + 1 round trips became ⌈N/256⌉ + 2.

**4:25–4:45 · Attribution.** Two-person prototype; my commits built the research engine, literature,
voice and result view. The extension was built with AI coding assistants under my direction. I can
explain every mechanism on the next two pages at the implementation level.

## 4:45–7:15 · Page 3: a Watcher vanished between two writes

**4:45–5:30 · The bug.** Two workers read the empty index, each appends its own ID, each writes the
whole array. Both calls succeed. The last write wins and the first Watcher is never re-checked. The
row still exists, so nothing looks wrong. 32 same-turn registrations: 1 survived.

**5:30–6:10 · The fix.** SADD makes membership a set operation. The result commit is one Lua script:
if the output key exists, do nothing; otherwise write output, snapshot, Watcher, index and state.
Redis runs a script to completion, so no other client sees half a commit. Scripts do not roll back on
a runtime error, so the script checks key types before its first write.

**6:10–7:15 · The drills.** Kill the only worker mid-job: 5.5 s median from kill to a visible result, five times out of five. Kill one of two replicas mid-burst,
replacement after 10 s: 500 of 500 jobs completed across five drills, every report bundle verified in Redis, zero duplicate commits, p95 15.3 s against 14.0 s with no failure. Read the chart: completions dip at the kill and recover on the
surviving replica before the replacement is up; in-flight jobs drain. A permanent HTTP 400 fails
loudly with zero commits.

## 7:15–10:00 · Page 4: the bottleneck was a number

**7:15–8:00 · Method.** 5 seeds per configuration, block-randomized order, and a fresh orchestrator
per trial. That last one came from a finding: the Inngest dev server kept every run in memory and
grew to 6.6 GiB and 500% CPU after ~3,000 runs, so later trials were measuring its history. I threw
away that campaign and reran. 96 trials, 8,510 completed jobs plus 851 deliberate duplicate submissions.

**8:00–8:50 · Throughput.** One, two and four replicas at cap 5 all landed at 2.97 to 3.03 jobs/s.
Adding machines did nothing. Raising the step cap to 12 on the same two replicas: 6.94 jobs/s, 2.29×, and p95 down 55% from 31.2 to 14.0 s. Queue p95 went from 29 s to 0.4 s, which says the wait was in the scheduler, not the CPU.

**8:50–9:30 · Why production still ships cap 5.** The lab's upstreams answer in 15 ms. The live
chart shows real ones take seconds; across 74 real jobs scoring took ~30 s, and a full brief took
116 s. By Little's law, cap 12 is about 0.1–0.4 live jobs/s. The binding constraint is model spend and slow public APIs, so raising the cap
is a budget decision, not a CPU one.

**9:30–10:00 · Watcher scan and close.** The Watcher scan did one GET per entry. Batching cut 10,000 entries from 10,001 requests to 42 and from 4.4 s to 96 ms. Next steps: adopt the variant-led weights after
review, a larger backtest, and a budgeted Fargate smoke test with the script that is already written.
