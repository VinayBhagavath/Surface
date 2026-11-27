// Run only against the fixed, disposable Compose fixture after the job matrix.
// FLUSHDB clears lab database 0 (the benchmark database) before each size.
import { writeFileSync } from "node:fs";
import { listWatch, registerWatch } from "@/lib/store";
process.env.KV_REST_API_URL = "http://127.0.0.1:18079";
process.env.KV_REST_API_TOKEN = "local-lab-only";
const SIZES = [250, 1000, 5000, 10000];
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
async function measure(entries: number) {
  await command(["FLUSHDB"]);
  for (let i = 0; i < entries; i += 50)
    await Promise.all(
      Array.from({ length: Math.min(50, entries - i) }, (_, j) =>
        registerWatch({
          runId: "scan-" + (i + j),
          variant: "synthetic",
          geneSymbol: "TEST",
          clinicalContext: "test",
          registeredAt: "t0",
          intervalCron: "0 4 * * *",
          lastCheckedAt: null,
          lastResult: null,
          changeFound: false,
        }),
      ),
    );
  const ids = (await listWatch()).map((e) => e.runId).sort();
  if (ids.length !== entries) throw Error(`expected ${entries} rows, saw ${ids.length}`);
  await command(["SET", "lab:legacy-index", JSON.stringify(ids)]);
  const pairs = entries <= 1000 ? 9 : 5;
  const trials = [];
  // One warm-up pair, then paired trials that alternate execution order.
  for (let i = 0; i <= pairs; i++) {
    for (const label of i % 2 ? ["v2", "v1"] : ["v1", "v2"]) {
      const start = performance.now();
      const rows = await (label === "v1" ? baseline() : listWatch());
      const ms = performance.now() - start;
      if (JSON.stringify(rows.map((e) => e.runId).sort()) !== JSON.stringify(ids)) throw Error("Index mismatch");
      if (i > 0) trials.push({ label, ms });
    }
  }
  return {
    entries,
    restCommands: { v1: entries + 1, v2: 2 + Math.ceil(entries / 256) },
    trials,
  };
}
async function main() {
  const sizes = [];
  for (const n of SIZES) {
    sizes.push(await measure(n));
    console.log(`measured ${n}`);
  }
  await command(["FLUSHDB"]);
  writeFileSync("portfolio/evidence/watch-scan.json", JSON.stringify({ sizes }, null, 2) + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
