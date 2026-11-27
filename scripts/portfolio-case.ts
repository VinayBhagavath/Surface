// Fixed public example only. No uploads or secrets are included in the capture.
import { mkdirSync, writeFileSync } from "node:fs";
import { runEvidencePipeline } from "@/lib/pipeline/run-evidence-pipeline";
import { getSnapshot, listWatch } from "@/lib/store";
import { demoById } from "@/lib/demo-variants";
import type { RealtimeEvent } from "@/lib/types";

async function main() {
  const d = demoById("kcnq1")!;
  const runId = crypto.randomUUID();
  const events: RealtimeEvent[] = [];
  const stages: { stage: string; ms: number; ok: boolean }[] = [];
  const started = Date.now();
  const dir = "portfolio/evidence";
  mkdirSync(dir, { recursive: true });
  let completed = false;
  try {
    const output = await runEvidencePipeline(
      { ...d, runId },
      {
        publish: async (_, e) => {
          events.push(e);
        },
        runStep: async (stage, fn) => {
          const t = Date.now();
          let ok = false;
          try {
            const result = await fn();
            ok = true;
            return result;
          } finally {
            stages.push({ stage, ms: Date.now() - t, ok });
          }
        },
      },
    );
    const watcher = (await listWatch()).find((entry) => entry.runId === runId);
    writeFileSync(
      `${dir}/case-output.json`,
      JSON.stringify({ output, watcher, snapshot: await getSnapshot(runId) }, null, 2),
    );
    completed = true;
  } finally {
    writeFileSync(
      `${dir}/case-run.json`,
      JSON.stringify(
        { runId, started: new Date(started), completed, durationMs: Date.now() - started, stages, events },
        null,
        2,
      ),
    );
  }
}
main().catch(() => {
  console.error("Case run failed. Inspect the final stage in case-run.json.");
  process.exitCode = 1;
});
