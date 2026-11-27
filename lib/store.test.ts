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

import { commitOutput, getJobState, getOutput, getSnapshot, reserveJob, transitionJob, sweepJobs } from "./store";
import type { RunOutput } from "./types";

it("binds one payload and makes the first result, snapshot and watch visible together", async () => {
  const id = crypto.randomUUID();
  const reservations = await Promise.all(Array.from({ length: 12 }, () => reserveJob(id, "same")));
  expect(reservations.filter(x => x === "new")).toHaveLength(1);
  expect(await reserveJob(id, "different")).toBe("conflict");
  const snapshot = { runId: id, variant: "test", geneSymbol: "TEST", mouseGeneSymbol: null,
    clinvarSignificance: null, impcPhenotypeCount: 0, impcMpTermIds: [], overall: "low" as const, takenAt: "t0" };
  const out = { doctorBrief: { runId: id } } as RunOutput;
  const results = await Promise.all(Array.from({ length: 12 }, () => commitOutput(id, out, { entry: entry(id), snapshot })));
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await getOutput(id)).toEqual(out);
  expect(await getSnapshot(id)).toEqual(snapshot);
  expect((await listWatch()).filter(e => e.runId === id)).toHaveLength(1);
  expect(await transitionJob(id, "failed")).toBe("completed");
});
it("expires an interrupted job and fences a late result", async () => {
  const id = crypto.randomUUID();
  await reserveJob(id, "abc");
  await transitionJob(id, "active");
  await sweepJobs(Date.now() + 3 * 3600_000);
  expect(await getJobState(id)).toBe("failed");
  await expect(commitOutput(id, {} as RunOutput)).rejects.toThrow("failed");
  expect(await getOutput(id)).toBeNull();
});
