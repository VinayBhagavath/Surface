# Requirements, tests and measured outcomes

All tests below ran locally. Final lint and type checks passed, and all 31 Vitest tests passed with the isolated Redis service enabled. GitHub Actions is configured in .github/workflows/verify.yml. A hosted Actions result requires pushing the commits. The public evidence directory contains only the published sample case and synthetic measurements.

| Requirement | Executable check | Measured outcome |
|---|---|---|
| Preserve original behavior | Baseline lint, tsc and Vitest on b4ab8f1 | Lint and typecheck passed. 12/12 tests passed. |
| Preserve concurrent registrations | lib/store.test.ts, 32 same-turn registrations on original and revised store | Original retained 1/32 in its index. Revised memory and real Redis retained 32/32. |
| Merge independent fields | lib/store.test.ts, simultaneous updates to changeFound and lastResult | Baseline dropped changeFound. Both fields survived the V2 test. |
| Bind request identity | lib/submit.test.ts and submit path in Compose | Same payload after lost send acknowledgement reused the identical event. Conflicting payload rejected. Trial-level duplicate counts recorded. |
| Fence publication | 12 concurrent commits with one run ID | 1 successful commit, original report and snapshot readable, 1 Watcher. |
| Recover from a lost database acknowledgement | Redis integration test sends the real EVAL, discards its reply, then replays with different output | Replay rejected the second output. The original result remained visible. |
| Reject stale Watcher writes | Replay a previously committed snapshot revision with a different result | First revision saved; stale replay left the original update intact. |
| Preserve legacy rows | Seed v1 index and watch JSON in Redis, patch and re-register | One visible row with its earlier update preserved. |
| Require shared storage | Enable multi-replica guard with no KV credentials | Read fails explicitly. Production uses the same guard. |
| Recover from a worker loss | tests/distributed/bench.mjs crash and full-crash, kill the only worker after activation, 5 seeds each | Short path 4.20 s median (4.17–4.32), full path 5.52 s median (5.50–5.53), every job committed once with a complete Watcher bundle. |
| Survive a replica loss under load | bench.mjs full-crash-load, kill 1 of 2 replicas after 30 of 100 burst jobs, replacement after 10 s, 5 seeds | 500/500 completed, 500 report bundles verified in Redis, 0 duplicate commits, p95 15.3 ± 2.6 s. |
| Observe permanent failure | Same harness, permanent HTTP 400 at VEP | 1 failed state, 0 commits and 0 HTTP retries. |
| Bound stalled jobs | Advance the sweep clock beyond the active deadline | State became failed. Late commit rejected. |
| Retry transient HTTP failures | lib/http.test.ts, first 429/500, permanent 400 and repeated abort | Transient responses recovered, permanent 400 had one attempt, timeout stopped after three attempts. |
| Validate model output | lib/grok/client.test.ts, malformed first response and permanently invalid schema | One repair succeeded. Two bad responses produced a terminal validation exception containing no answer text. |
| Reproduce confidence | lib/confidence/layered-model.test.ts, repeated identical inputs and GoF/knockout contrast | All 20 replays matched. Near-closed gate kept cross-species score at or below 0.2. |
| Preserve the allele through lookup | lib/vcf.test.ts, lib/connectors/myvariant.test.ts | Correct ALT for 0/2. Exact hg38 request used despite known rsID. Ambiguous search rejected. |
| Verify scientific flow | Browser upload of kcnq1_longqt_VUS.vcf through local Inngest and Redis, with live scientific and model APIs | Low-confidence report, 10 stored fragments, Watcher and snapshot. Evidence list restored after reopening the session. |
| Measure capacity | tests/distributed/bench.mjs, 8 configurations × 5 seeds × 2 paths, block-randomized, fresh orchestrator per trial | 80 trials, 8,000 jobs; cap 5 → 12 gave 2.29× throughput and 55% lower p95; replicas alone flat (docs/PERFORMANCE.md). |
| Score evidence blind to the answer | scripts/backtest, 40 development + 33 held-out expert-resolved VUS, ClinVar masked, model blind to variant ID | Shipped score AUROC 0.76 / 0.80; frozen variant-led weights 0.93 on held-out genes (Δ +0.14, CI +0.02 to +0.28) (docs/BACKTEST.md). |
| Prepare deployment | scripts/aws/smoke-test.sh preflight; cfn-lint 1.61.0 on infra/ecs.yaml | Template lint-clean. Smoke and teardown phases written and refuse to run without SURFACE_CONFIRM_SPEND=yes; not executed. |
| Validate packaging | Docker standalone build and local worker callbacks, cfn-lint infra/ecs.yaml | Final linux/arm64 release ran as UID 1000. Redis readiness returned true, malformed intake returned 400 and the template passed static validation. Account deployment is pending by request. |

## Reproduce

Use Node 22 or later and pnpm 10.34.5. Install with `pnpm install --frozen-lockfile`, then run `pnpm lint`, `pnpm typecheck` and `pnpm test`. Unit tests clear account KV credentials. The integration-only tests require the disposable loopback fixture on port 18078 (database 2). Benchmark runs use port 18079 (database 0). Historical red tests can be inspected in commit 8c7550e, which precedes the store fix.

```sh
docker build -t surface:portfolio .
docker compose -f tests/distributed/compose.yaml up -d
SURFACE_TEST_REDIS=1 pnpm exec vitest run lib/store.test.ts
node tests/distributed/bench.mjs full-smoke
node tests/distributed/bench.mjs matrix
node tests/distributed/bench.mjs full
node tests/distributed/bench.mjs permanent
node tests/distributed/bench.mjs crash
node tests/distributed/bench.mjs full-crash
node tests/distributed/bench.mjs full-crash-load
node --import tsx tests/distributed/watch-bench.ts
python3 -I tests/distributed/summarize.py portfolio/evidence
docker compose -f tests/distributed/compose.yaml down --volumes
```

Run the matrix sequentially on an idle Docker host. The harness adjusts the worker count and Inngest concurrency, recreates the Inngest dev server before every trial (it otherwise accumulates every run in memory) and runs each seed's configurations in a seed-specific shuffled order. Results default to tmp/bench. An optional second argument names the output JSONL. The scan benchmark writes portfolio/evidence/watch-scan.json. The test preload exists only in the mounted lab directory. It redirects scientific services locally and blocks unknown hosts. The normal image contains neither the simulator nor a switch that can enable it.

To capture a fresh public scientific case, run `node --env-file=.env.local --import tsx scripts/portfolio-case.ts` in a dedicated development environment with the intended xAI key. This uses live APIs, writes the public evidence files and incurs normal model charges. For the browser path, run local Next and Inngest with the same store, upload the public KCNQ1 VCF, select Long-QT syndrome and open its brief and Watcher. For portfolio edits, update the [PowerPoint source](../portfolio/Surface_Portfolio.pptx) and export its four slides to PDF. The screenshot and raw measurements are in `portfolio/evidence`.

For repeatable Chrome screenshots, install Playwright in an isolated tools directory and set NODE_PATH to its node_modules. With Chrome installed, run `SURFACE_CAPTURE_URL=http://127.0.0.1:3000 node portfolio/capture-browser.mjs`. It writes to tmp/browser-case, captures the real source list, and checks the Watcher row. Set `SURFACE_CAPTURE_ANIMATION=1` to record frames of the DNA-loading animation. The browser capture requires a live model configuration.
