# Surface

Surface investigates DNA variants whose health effects are uncertain. Upload an existing sequencing-results file and choose a variant. Surface gathers evidence from scientific databases and literature, checks whether animal studies model the same kind of biological change, and produces a research brief. A scheduled Watcher checks for new findings.

**[Read the four-page engineering portfolio](portfolio/Surface_Portfolio.pdf)** · [Download the editable PowerPoint](portfolio/Surface_Portfolio.pptx) · [Try the public sample locally](#running-locally) · [Deploy to AWS](#aws-deployment)

## See Surface in action

The walkthrough uses a synthetic sequencing-results file carrying a real, public KCNQ1 variant. The scientific sources and model calls run live. The brief shown here found limited evidence, and the variant’s clinical significance remains uncertain. [Live case and source records](docs/CASE_STUDY.md) · [Sample file](public/samples/kcnq1_longqt_VUS.vcf)

![Animated screen capture of the DNA loading sequence during a live KCNQ1 investigation](docs/images/dna-decode.gif)

| Inspect the evidence | Read the Doctor Brief |
| --- | --- |
| ![Surface showing the scientific evidence collected for the KCNQ1 sample](docs/images/evidence-session.webp) | ![Surface Doctor Brief explaining the exact variant and its research confidence](docs/images/doctor-brief.webp) |

## AWS deployment

The repository includes a [production Dockerfile](Dockerfile), an [AWS CloudFormation template](infra/ecs.yaml), a [deployment and teardown runbook](docs/ECS.md), and a [preflight and smoke script](scripts/aws/smoke-test.sh). The template routes HTTPS traffic through an AWS Application Load Balancer to two private tasks on Amazon ECS with AWS Fargate. Amazon ECR stores the image, AWS Secrets Manager supplies credentials, a shared Redis REST store holds run state, and Amazon CloudWatch receives job metrics and logs.

The Linux/ARM64 image builds locally and runs as a non-root user. The CloudFormation template passes static validation. The AWS stack is **unprovisioned**. Deploying requires an AWS account, configured subnets with outbound access, a TLS certificate and DNS name, shared Redis, Inngest, and xAI credentials. The [runbook](docs/ECS.md) lists the inputs, commands, health checks, and cost and teardown steps.

## Results at a glance

Surface began as a two-person hackathon prototype. This repository extends it into a
measured system: a label-blinded scientific backtest, distributed-correctness fixes with
regression tests, fault drills and a 5-seed load study. The [verification matrix](docs/VALIDATION.md) links the results to their tests.

| Area | Measured result | Evidence |
|---|---|---|
| Scientific backtest | 73 VUS later resolved by ClinGen expert panels, ClinVar masked, model blind to variant ID: shipped score AUROC 0.76 / 0.80 (dev / held-out genes). Diagnosed an anti-predictive gene-constraint layer (0.31 / 0.34); a variant-led weighting frozen after dev reached **0.93** on held-out genes (paired Δ +0.14, 95% CI +0.02 to +0.28). AlphaMissense and REVEL had higher held-out point estimates | [BACKTEST.md](docs/BACKTEST.md) |
| Lost-update race | 32 same-turn Watcher registrations: 1 retained before, 32 after (Redis `SADD` + `EVAL`) | `lib/store.test.ts` |
| Exactly one report per run | 12 racing commits → 1 winner; a dropped Redis reply replays without overwriting | `lib/store.test.ts` (Redis integration) |
| Crash recovery | Worker killed mid-job: visible result in 5.52 s median (five single-worker trials). One of two replicas killed mid-burst: **500/500** jobs completed, 0 duplicate commits (n=5) | [PERFORMANCE.md](docs/PERFORMANCE.md) |
| Bottleneck | 1, 2, 4 replicas at cap 5: 2.97–3.03 jobs/s (flat). Inngest step cap 5 → 12: **2.29×** throughput (3.03 → 6.94 jobs/s), **55%** lower p95 (31.2 → 14.0 s) | [PERFORMANCE.md](docs/PERFORMANCE.md) |
| Watcher scan | 10,000 entries: 10,001 → 42 REST requests, 4,437 → 96 ms (**46×**) | `tests/distributed/watch-bench.ts` |
| Load study size | 96 trials, 8,510 completed synthetic jobs + 851 idempotent duplicates; 5 seeds per configuration, block-randomized, fresh orchestrator per trial | `portfolio/evidence/*.jsonl` |
| Deployment | Linux/arm64 image runs as UID 1000; `infra/ecs.yaml` passes cfn-lint; budget-guarded [smoke test](scripts/aws/smoke-test.sh) prepared. **AWS not provisioned.** | [ECS.md](docs/ECS.md) |

Design rationale, including the alternatives rejected, is in [TRADEOFFS.md](docs/TRADEOFFS.md).
Requirements-to-test traceability is in [VALIDATION.md](docs/VALIDATION.md).

**Attribution.** The original prototype has two authors; Vinay Bhagavath wrote the research
engine (6e6e6ff), literature search, and later voice and result-view work. The portfolio
extension (allele pinning, atomic persistence, fault drills, load study, backtest) was
built with AI coding assistants (Codex, then Claude Code) under his direction; git history
records each change.

## The experience (one clean, live flow)

1. **Upload** (`/`) — the VCF is parsed **in the browser** (`lib/vcf.ts`); only
   parsed records leave the page for annotation. The raw upload stays in the browser. Every
   variant is annotated via live VEP (`app/actions/annotate-vcf.ts`).
2. **Pick a variant + clinical context**, then "Investigate this variant" fires
   the real pipeline (`app/actions/start-run.ts` → Inngest) and routes to the
   session.
3. **Decode animation** (`components/SequenceDecodeAnimation.tsx`) plays the
   instant the session opens — a sequence "scan" that resolves onto the **real**
   substitution from the live VEP fragment. It starts immediately (no flash of a
   half-built result) and only hands off to the result view once the real change
   has streamed in.
4. **Live session** (`/session/[runId]`, `components/SessionView.tsx`):
   - **The change we found** — the DNA-level substitution (`SequenceViewer`).
   - **What the agent is thinking** — the agent's live, Grok-written narration as
     a thought trail, plus a high-level checklist of the steps it is running.
     Toggle **"Hear it think"** to have the Grok voice read each thought aloud as
     it happens; tap the speaker on any line to replay it.
   - **What this means** — a plain-language summary written live by Grok on
     completion, grounded in the run's real evidence + real literature, with a
     CRISPR/gene-therapy one-liner and the papers it's based on.
5. **Doctor Brief** (`/brief/[runId]`) — the printable, ACMG-framed brief built
   from the stored `RunOutput`.
6. **Watch** (`/watch`) — each completed full investigation is registered with the Watcher,
   which re-checks the evidence on a schedule and flags changes.

Everything on the session page is driven by the per-run Inngest **Realtime**
stream and the run's real stored output.

---

## The agent thinking voice (Grok TTS)

The pipeline already emits first-person `narration` events at each step
("I'm checking what's known in mice now"). The UI surfaces these as the thought
trail and can speak them:

- `app/api/tts/route.ts` — server proxy to **xAI Text-to-Speech**
  (`POST /v1/tts`, model `grok-voice-think-fast-1.1`). The API key never reaches
  the browser. It strips citations/URLs so lines read cleanly, then returns MP3.
- `lib/voice/useAgentVoice.ts` — a queued player: each new narration is spoken in
  order so thoughts never overlap. It is **additive and fails silent** — no key,
  an upstream error, or a blocked autoplay just leaves the layer quiet; the
  on-screen trail and the rest of the run are unaffected. No audio is pre-recorded.

Voice/model/speed are configurable (`XAI_TTS_VOICE`, `XAI_TTS_MODEL`,
`XAI_TTS_SPEED`). See the [xAI Voice docs](https://docs.x.ai/developers/model-capabilities/audio/voice).

---

## The research pipeline (`lib/pipeline/run-evidence-pipeline.ts`)

One orchestrator, abstracted over `runStep` + `publish`, so the same code runs as
the durable Inngest function and emits the live Realtime events:

| Step | What happens | Source |
| --- | --- | --- |
| 0 | Variant → gene + consequence (router) | Ensembl VEP |
| 1 | Gene constraint (LOEUF / pLI / mis-z) | gnomAD |
| 2 | ClinVar status, gnomAD freq, dbNSFP predictors, conservation | MyVariant + Ensembl |
| — | **Early exit** if already classified in ClinVar or too common | — |
| 2-Grok | Predictor leadership + disagreement read | Grok reasoning |
| 3-Grok | **Mechanism-Compatibility Gate** (0..1 valve) | Grok reasoning (+ Live Search for out-of-table genes) |
| 4 | Cross-species fan-out: ortholog → mouse-KO phenotype → MP↔HPO | DIOPT, IMPC, Monarch |
| 5-Grok | Cross-species sanity check + relevance scoring | Grok reasoning |
| 5b | Scholarly literature pass | Europe PMC |
| 6 | Layered confidence + synthesis (summary, ACMG rows, brief) | deterministic model + Grok |

The **Mechanism Gate** is the key idea: a multiplier in `[0,1]`, not a confidence
bar. A loss-of-function variant in a LoF-intolerant gene opens the gate so the
mouse-knockout signal counts; a gain-of-function condition closes it and
suppresses an otherwise dramatic (e.g. embryonic-lethal) cross-species signal.
Confidence math is deterministic (`lib/confidence/layered-model.ts`); Grok never
overrides the computed label.

---

## Stack

- **Next.js 16** App Router, **React 19**, TypeScript strict. (This is a newer
  Next than most examples — read `node_modules/next/dist/docs/` before changing
  Next APIs.)
- **Tailwind v4** + shadcn/radix UI.
- **Inngest v3** (`inngest@^3.54.2`) with `@inngest/realtime@^0.4.7` middleware
  for the durable pipeline and the per-run Realtime stream.
- **Grok / xAI** through ONE client: the `openai` SDK pointed at `api.x.ai/v1`
  (`lib/grok/client.ts`). One model for reasoning (`grok-4.3` via `XAI_MODEL`):
  chat for light calls, the Responses API for reasoning mode + Live Search. The
  agent voice uses xAI TTS (`grok-voice-think-fast-1.1`).
- **pnpm** is the package manager (single `pnpm-lock.yaml`).

---

## Running locally

```bash
pnpm install

# terminal 1 — Next.js (INNGEST_DEV=1)
pnpm dev

# terminal 2 — Inngest dev server, introspecting /api/inngest
pnpm inngest
```

Set `XAI_API_KEY` in `.env.local` before starting (see [example environment](.env.example)). Open [localhost:3000](http://localhost:3000), upload the [public KCNQ1 sample](public/samples/kcnq1_longqt_VUS.vcf), and select **Long-QT syndrome**. The result uses live public APIs and incurs normal model usage. Development uses an in-memory store when shared Redis is absent.

---

## Example VCF files (verified live VUS)

Upload-ready single-variant fixtures in `public/samples/`. The VCF records are synthetic
carriers of real alleles. Pick the matching **"What is this testing for?"** option on intake.
ClinVar status changes over time: the November 2026 allele audit in
[CASE_STUDY.md](docs/CASE_STUDY.md) found that LDLR `rs879254403` spans two alleles, and the
T>C (p.Phe32Ser) allele in this file now has conflicting classifications. Outcomes in the last
column are historical demo observations; KCNQ1 is the verified live case.

| File | Variant | Testing for | What you'll see |
| --- | --- | --- | --- |
| `ldlr_hypercholesterolemia_VUS.vcf` | LDLR p.Phe32Ser (`rs879254403`) | High cholesterol / lipid disorder | Gate **opens** (LoF gene); strong predictors → **high** confidence |
| `cacna1c_longqt_VUS.vcf` | CACNA1C p.Arg518Trp (`rs776805699`) | Arrhythmia / long-QT | Mechanism gate **closes** (GoF); dramatic mouse signal suppressed |
| `kcnq1_longqt_VUS.vcf` | KCNQ1 p.Ala194Val (`rs2133727494`) | Long-QT syndrome | Predictors **disagree** → honest **moderate/low** |
| `atm_cancer_VUS.vcf` | ATM p.Pro1054His (`rs1800057`) | Cancer predisposition | LoF cancer gene; gate open → **moderate** |
| `patient_PT001_raw.vcf` | 12-variant panel | Cancer predisposition | Mixed: real VUS (TP53, ATM, CHEK2, APC) + correctly early-exiting classified variants (BRCA1, BRCA2, MLH1, PTEN) |

---

## Scripts

| command | purpose |
| --- | --- |
| `pnpm dev` | Next.js app with `INNGEST_DEV=1` |
| `pnpm inngest` | Inngest dev server pointed at `/api/inngest` |
| `pnpm build` | production build |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint (incl. React Compiler hook rules) |
| `pnpm test` | Vitest: confidence model, VCF, store races, submission, HTTP retry, model-output validation |
| `pnpm connectors` | live public-connector smoke tests |
| `pnpm capture <id>` | run the real pipeline locally (dev/debug tooling) |
| `python3 -I scripts/backtest/build_cohort.py <erepo.tabbed.txt>` | select the blinded backtest cohort from the ClinGen export |
| `node --env-file=.env.local --import tsx scripts/backtest/run-backtest.ts` | score the cohort with ClinVar masked using live APIs and xAI |
| `python3 -I scripts/backtest/analyze.py` | pre-registered AUROC, bootstrap CIs, ablations |
| `node tests/distributed/bench.mjs full\|matrix\|full-crash\|full-crash-load\|crash\|permanent` | load and fault drills against the Docker lab |
| `python3 -I tests/distributed/summarize.py portfolio/evidence` | mean ± 95% CI tables for PERFORMANCE.md |
| `python3 portfolio/make_charts.py` | regenerate detailed reference charts from archived results (matplotlib) |
| `scripts/aws/smoke-test.sh preflight` | local-only deployment checks (lint, arm64 image, non-root) |

Backend test trigger (no UI): `GET /api/test-trigger?variant=rs879254403&context=hypercholesterolemia`.

---

## Directory map

```text
app/
  page.tsx                     live VCF intake (browser parse + live VEP)
  session/[runId]/page.tsx     live session shell → SessionView
  brief/[runId]/page.tsx       printable Doctor Brief from stored RunOutput
  watch/page.tsx               Watcher dashboard
  actions/                     start-run, annotate-vcf, patient-summary
  api/inngest/route.ts         Inngest serve endpoint
  api/realtime-token/route.ts  scoped Realtime subscription token
  api/brief/[runId]/route.ts   stored RunOutput JSON
  api/tts/route.ts             agent-voice proxy (xAI TTS)
components/
  SessionView.tsx              live session (change, thinking + voice, summary)
  SequenceDecodeAnimation.tsx  intro decode animation (upload → result)
  SequenceViewer.tsx           DNA-level substitution view
  BriefDocument.tsx            Doctor Brief
inngest/                       v3 client, channels, pipeline fn, watcher
lib/
  types.ts                     canonical shared contract
  pipeline/                    the evidence-pipeline orchestrator
  connectors/                  public genomics connectors (all keyless)
  confidence/                  deterministic layered confidence model
  grok/                        Grok prompts, schemas, reasoning calls
  reference/                   ACMG, gene→mechanism table, panel/HPO maps
  voice/useAgentVoice.ts       queued Grok-voice playback (fails silent)
  useEvidenceRun.ts            live Realtime reducer/subscription hook
  agent-trace.ts               friendly step checklist mapping
  sequence.ts                  VEP fragment → render-ready DNA context
  store.ts                     KV / in-memory run + Watcher store (atomic EVAL commits)
  submit.ts                    run-ID ↔ payload binding, idempotent submission
  http.ts, telemetry.ts        deadlines, jittered retries, CloudWatch EMF metrics
scripts/
  backtest/                    blinded ClinGen backtest: cohort, runner, analysis
  aws/smoke-test.sh            budget-guarded deployment smoke test (not run)
tests/distributed/             Docker lab: Nginx, N workers, Inngest, Redis, upstream simulator
infra/ecs.yaml                 Fargate + ALB CloudFormation template
portfolio/                     PDF, charts, presentation notes, captured evidence
```

See `CLAUDE.md`, `docs/CONTRACT.md`, and `docs/DECISIONS.md` for the integration
contract and the rationale behind each decision.
