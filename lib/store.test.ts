import { describe, expect, it, vi } from "vitest";
import { listWatch, registerWatch, updateWatch, type WatchEntry } from "./store";

function entry(runId: string): WatchEntry {
  return {
    runId,
    variant: "synthetic",
    geneSymbol: "TEST",
    clinicalContext: "test",
    registeredAt: "2026-01-01",
    intervalCron: "0 0 * * *",
    lastCheckedAt: null,
    lastResult: null,
    changeFound: false,
  };
}
describe("Watcher concurrency", () => {
  it("retains every same-turn registration", async () => {
    const prefix = crypto.randomUUID();
    const entries = Array.from({ length: 32 }, (_, i) => entry(`${prefix}-${i}`));
    await Promise.all(entries.map(registerWatch));
    const ids = (await listWatch()).map((e) => e.runId);
    expect(entries.filter((e) => ids.includes(e.runId))).toHaveLength(32);
  });
  it("preserves disjoint concurrent patches", async () => {
    const id = crypto.randomUUID();
    await registerWatch(entry(id));
    await Promise.all([updateWatch(id, { changeFound: true }), updateWatch(id, { lastResult: "updated" })]);
    expect((await listWatch()).find((e) => e.runId === id)).toMatchObject({
      changeFound: true,
      lastResult: "updated",
    });
  });
});

import {
  commitRecheck,
  commitOutput,
  getJobState,
  getOutput,
  getSnapshot,
  reserveJob,
  transitionJob,
  sweepJobs,
} from "./store";
import type { RunOutput } from "./types";

it("binds one payload and makes the first result, snapshot and watch visible together", async () => {
  const id = crypto.randomUUID();
  const reservations = await Promise.all(Array.from({ length: 12 }, () => reserveJob(id, "same")));
  expect(reservations.filter((x) => x === "new")).toHaveLength(1);
  expect(await reserveJob(id, "different")).toBe("conflict");
  const snapshot = {
    runId: id,
    variant: "test",
    geneSymbol: "TEST",
    mouseGeneSymbol: null,
    clinvarSignificance: null,
    impcPhenotypeCount: 0,
    impcMpTermIds: [],
    overall: "low" as const,
    takenAt: "t0",
  };
  const out = { doctorBrief: { runId: id } } as RunOutput;
  const results = await Promise.all(
    Array.from({ length: 12 }, () => commitOutput(id, out, { entry: entry(id), snapshot })),
  );
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await getOutput(id)).toEqual(out);
  expect(await getSnapshot(id)).toEqual(snapshot);
  expect((await listWatch()).filter((e) => e.runId === id)).toHaveLength(1);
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

it.runIf(process.env.SURFACE_TEST_REDIS === "1")(
  "recovers from a lost Redis reply without republishing",
  async () => {
    const id = crypto.randomUUID();
    const original = globalThis.fetch;
    const loseReply = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async (url, options) => {
      const response = await original(url, options);
      expect((await response.json()).result).toBe(1); // server applied the script
      throw new Error("connection closed before client received acknowledgement");
    });
    const out = { doctorBrief: { runId: id } } as RunOutput;
    try {
      await expect(commitOutput(id, out)).rejects.toThrow("acknowledgement");
    } finally {
      loseReply.mockRestore();
    }
    expect(await commitOutput(id, {} as RunOutput)).toBe(false);
    expect(await getOutput(id)).toEqual(out);
  },
);

it("requires shared storage when configured for replicas", async () => {
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("SURFACE_REQUIRE_KV", "1");
  try {
    await expect(getOutput("test")).rejects.toThrow("Shared KV credentials required");
  } finally {
    vi.unstubAllEnvs();
  }
});

it.runIf(process.env.SURFACE_TEST_REDIS === "1")(
  "reads legacy rows, merges patches and deduplicates index membership",
  async () => {
    const id = crypto.randomUUID(),
      legacyKey = "vus:watch:index";
    const cmd = async (...args: string[]) => {
      const res = await fetch("http://127.0.0.1:18078", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer local-test-only",
        },
        body: JSON.stringify(args),
      });
      return (await res.json()).result;
    };
    const old = await cmd("GET", legacyKey);
    try {
      await cmd("MSET", legacyKey, JSON.stringify([id]), "vus:watch:" + id, JSON.stringify(entry(id)));
      await updateWatch(id, { changeFound: true });
      await registerWatch(entry(id));
      const matches = (await listWatch()).filter((e) => e.runId === id);
      expect(matches).toHaveLength(1);
      expect(matches[0].changeFound).toBe(true);
    } finally {
      if (old === null) await cmd("DEL", legacyKey);
      else await cmd("SET", legacyKey, old);
    }
  },
);

it("applies a Watcher revision once even when the old check is replayed", async () => {
  const id = crypto.randomUUID();
  const initial = {
    runId: id,
    variant: "synthetic",
    geneSymbol: "TEST",
    mouseGeneSymbol: null,
    clinvarSignificance: null,
    impcPhenotypeCount: 0,
    impcMpTermIds: [],
    overall: "low" as const,
    takenAt: "t0",
  };
  const before = { doctorBrief: { runId: id, summary: "original" } } as RunOutput;
  const after = { doctorBrief: { runId: id, summary: "one change" } } as RunOutput;
  await commitOutput(id, before, { entry: entry(id), snapshot: initial });
  expect(await commitRecheck(initial, { ...initial, takenAt: "t1" }, { changeFound: true }, after)).toBe(1);
  expect(await commitRecheck(initial, { ...initial, takenAt: "t2" }, { changeFound: false }, before)).toBe(0);
  expect(await getOutput(id)).toEqual(after);
  expect((await getSnapshot(id))?.takenAt).toBe("t1");
  expect((await listWatch()).find((e) => e.runId === id)?.changeFound).toBe(true);
});
