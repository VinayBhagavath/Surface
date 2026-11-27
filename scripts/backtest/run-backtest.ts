// Label-blinded retrospective backtest. Protocol: docs/BACKTEST.md.
//
//   node --env-file=.env.local --import tsx scripts/backtest/run-backtest.ts [cohort.json] [runs.jsonl]
//
// Runs the SAME orchestrator the Inngest function runs, with three evaluation-only
// interceptions at its step boundary (product code is unchanged):
//   1. step2-myvariant  — ClinVar is masked: no classification reaches the early-exit
//                         check, the predictor call or the stored fragments.
//   2. step5-literature — skipped: the score never reads literature, and post-decision
//                         papers could otherwise reach generated prose.
//   3. grok-synthesis   — stopped: prose generation cannot change the computed score.
// The Grok calls that DO feed the score (predictor, gate, cross-species, optional gene
// mechanism research) receive the gene, consequence class, scores and phenotypes — never
// the variant identifier, HGVS or protein change.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { runEvidencePipeline } from "@/lib/pipeline/run-evidence-pipeline";
import { overallScore } from "@/lib/confidence/layered-model";
import type { MyVariantParsed } from "@/lib/connectors/myvariant";
import type { ConfidencePipelineState, EvidenceFragment, RealtimeEvent } from "@/lib/types";

// Never touch a configured durable store from an evaluation run.
for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"])
  delete process.env[k];

type CohortRow = { vcv: string; gene: string; variant: string; context: string; label: "P" | "B"; name: string };
const STOP = Symbol("stop-before-synthesis");
const cohortPath = process.argv[2] ?? "portfolio/evidence/backtest/cohort.json";
const outPath = process.argv[3] ?? "portfolio/evidence/backtest/runs.jsonl";
const PARALLEL = 4;

function maskClinvar(mv: { fragments: EvidenceFragment[]; parsed: MyVariantParsed }) {
  return {
    parsed: {
      ...mv.parsed,
      clinvarSignificance: null,
      clinvarStatus: "none" as const,
      clinvarRecordCount: 0,
      alreadyClassified: false,
    },
    fragments: mv.fragments.map((f) =>
      f.id === "step2-myvariant-clinvar"
        ? { ...f, found: false, summary: "ClinVar: masked for blinded evaluation", raw: { masked: true } }
        : f,
    ),
  };
}

async function retry<T>(fn: () => Promise<T>): Promise<T> {
  // Mirrors the Inngest step retry budget the production function relies on.
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
  }
}

async function evaluate(row: CohortRow) {
  const stages: { stage: string; ms: number }[] = [];
  const captured: Record<string, unknown> = {};
  let pipeline: ConfidencePipelineState | null = null;
  let exit: "scored" | "common" | "unresolved" = "scored";
  const started = Date.now();
  const publish = async (key: string, e: RealtimeEvent) => {
    if (e.type === "pipeline_update") pipeline = e.data;
    if (key === "p-early") exit = "common";
    if (key === "c-unresolved") exit = "unresolved";
  };
  const runStep = async <T,>(stage: string, fn: () => Promise<T>): Promise<T> => {
    if (stage === "grok-synthesis") throw STOP;
    if (stage === "step5-literature") return { found: false, count: 0, query: "", papers: [] } as T;
    const t = Date.now();
    try {
      let out: T = await retry(fn);
      if (stage === "step2-myvariant") out = maskClinvar(out as never) as T;
      if (stage.startsWith("grok-") || stage === "step2-myvariant") captured[stage] = out;
      return out;
    } finally {
      stages.push({ stage, ms: Date.now() - t });
    }
  };
  try {
    await runEvidencePipeline(
      { runId: `backtest-${row.vcv}-${crypto.randomUUID()}`, variant: row.variant, clinicalContext: row.context },
      { runStep, publish, registerWatcher: false },
    );
  } catch (e) {
    if (e !== STOP) throw e;
  }
  const mv = captured["step2-myvariant"] as { parsed: MyVariantParsed } | undefined;
  const p = pipeline as ConfidencePipelineState | null;
  return {
    vcv: row.vcv,
    gene: row.gene,
    name: row.name,
    label: row.label,
    context: row.context,
    exit,
    score: exit === "scored" && p ? Math.round(overallScore(p) * 1000) / 1000 : null,
    overall: p?.overall?.label ?? null,
    layers: p
      ? {
          genePrior: p.genePrior?.value ?? null,
          variantEffect: p.variantEffect?.value ?? null,
          gate: p.mechanismGate?.value ?? null,
          crossSpecies: p.crossSpecies?.value ?? null,
        }
      : null,
    predictors: mv
      ? {
          alphamissense: mv.parsed.alphamissense.score,
          revel: mv.parsed.revel,
          cadd: mv.parsed.cadd,
          gnomadAf: mv.parsed.gnomadAf,
        }
      : null,
    grok: {
      predictor: captured["grok-predictor"] ?? null,
      gate: captured["grok-gate"] ?? null,
      crossSpecies: captured["grok-crossspecies"] ?? null,
      mechanismResearched: Boolean(captured["grok-mech-research"]),
    },
    stages,
    durationMs: Date.now() - started,
    model: process.env.XAI_MODEL ?? "grok-4.3",
    at: new Date().toISOString(),
  };
}

async function main() {
  const cohort = JSON.parse(readFileSync(cohortPath, "utf8"));
  const rows: CohortRow[] = [...cohort.variants, ...(cohort.featured ? [cohort.featured] : [])];
  mkdirSync(dirname(outPath), { recursive: true });
  const done = new Set(
    existsSync(outPath)
      ? readFileSync(outPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).vcv)
      : [],
  );
  const queue = rows.filter((r) => !done.has(r.vcv));
  console.log(`${queue.length} to run (${done.size} already recorded)`);
  let failures = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          const result = await evaluate(row);
          appendFileSync(outPath, JSON.stringify(result) + "\n");
          console.log(`${row.label} ${row.gene.padEnd(8)} ${result.exit} score=${result.score} ${(result.durationMs / 1000).toFixed(1)}s`);
        } catch (e) {
          failures++;
          console.error(`FAILED ${row.vcv} ${row.gene}: ${(e as Error).message?.slice(0, 200)}`);
        }
      }
    }),
  );
  if (failures) process.exitCode = 1;
}
main();
