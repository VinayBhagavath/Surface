import { describe, expect, it } from "vitest";
import { listWatch, registerWatch, updateWatch, type WatchEntry } from "./store";

function entry(runId: string): WatchEntry {
  return { runId, variant: "synthetic", geneSymbol: "TEST", clinicalContext: "test",
    registeredAt: "2026-01-01", intervalCron: "0 0 * * *", lastCheckedAt: null, lastResult: null, changeFound: false };
}
describe("Watcher concurrency", () => {
  it("retains every same-turn registration", async () => {
    const entries = Array.from({ length: 32 }, (_, i) => entry(`race-${i}`));
    await Promise.all(entries.map(registerWatch));
    const ids = (await listWatch()).map(e => e.runId);
    expect(entries.filter(e => ids.includes(e.runId))).toHaveLength(32);
  });
  it("preserves disjoint concurrent patches", async () => {
    await registerWatch(entry("patch"));
    await Promise.all([updateWatch("patch", { changeFound: true }), updateWatch("patch", { lastResult: "updated" })]);
    expect((await listWatch()).find(e => e.runId === "patch")).toMatchObject({ changeFound: true, lastResult: "updated" });
  });
});
