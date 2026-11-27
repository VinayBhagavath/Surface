// Run only against the fixed, disposable Compose fixture after the job matrix.
import { writeFileSync } from "node:fs";
import { listWatch, registerWatch } from "@/lib/store";
process.env.KV_REST_API_URL = "http://127.0.0.1:18079";
process.env.KV_REST_API_TOKEN = "local-lab-only";
async function command(args: string[]) {
  const r = await fetch("http://127.0.0.1:18079", {
    method: "POST",
    headers: { Authorization: "Bearer local-lab-only", "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const { result, error } = await r.json();
  if (error) throw Error(error);
  return result;
}
async function baseline() {
  // Same sequence of GETs as b4ab8f1. Separate index for this comparison.
  const ids: string[] = JSON.parse(await command(["GET", "lab:legacy-index"]));
  const out = [];
  for (const id of ids) out.push(JSON.parse(await command(["GET", "vus:watch:" + id])));
  return out;
}
async function main() {
  for (let i = 0; i < 200; i++)
    await registerWatch({
      runId: "scan-" + i,
      variant: "synthetic",
      geneSymbol: "TEST",
      clinicalContext: "test",
      registeredAt: "t0",
      intervalCron: "0 4 * * *",
      lastCheckedAt: null,
      lastResult: null,
      changeFound: false,
    });
  const ids = (await listWatch()).map((e) => e.runId).sort();
  await command(["SET", "lab:legacy-index", JSON.stringify(ids)]);
  const trials = [];
  for (let i = 0; i < 10; i++) {
    for (const label of i % 2 ? ["v2", "v1"] : ["v1", "v2"]) {
      const start = performance.now();
      const entries = await (label === "v1" ? baseline() : listWatch());
      const ms = performance.now() - start;
      if (JSON.stringify(entries.map((e) => e.runId).sort()) !== JSON.stringify(ids))
        throw Error("Index mismatch");
      if (i > 0) trials.push({ label, ms });
    }
  }
  writeFileSync(
    "portfolio/evidence/watch-scan.json",
    JSON.stringify({ entries: ids.length, trials }, null, 2) + "\n",
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
