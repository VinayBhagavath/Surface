// Fixed local-only destinations. Start the compose project before running.
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
const exec = promisify(execFile);
const compose = ["compose", "-f", "tests/distributed/compose.yaml"];
const base = "http://127.0.0.1:18080";
async function docker(args, env = {}) {
  const { stdout } = await exec("docker", args, { env: { ...process.env, ...env }, maxBuffer: 80_000_000 });
  return stdout.trim();
}
async function redis(command) {
  const res = await fetch("http://127.0.0.1:18079", {
    method: "POST",
    headers: { Authorization: "Bearer local-lab-only", "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const { result, error } = await res.json();
  if (error) throw new Error(error);
  return result;
}
async function send(data) {
  const res = await fetch(base + "/api/test-trigger", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`submit HTTP ${res.status}`);
}
const q = (a, quantile) =>
  a.length ? a.toSorted((x, y) => x - y)[Math.ceil(quantile * a.length) - 1] : null;
// crash: false | "active" (kill once a job is active) | { after: n, restartMs } (kill one of
// several replicas after n completions, restart it after restartMs to mimic task replacement).
async function trial(replicas, concurrency, rate, traffic, seed, count, crash = false) {
  // A fresh orchestrator per trial: the Inngest dev server keeps every run in memory and grew
  // to 6.6 GiB / 500% CPU after ~3,000 runs, which would make later trials measure its history.
  await docker([...compose, "rm", "-sf", "inngest"]);
  await docker([...compose, "up", "-d", "--scale", `worker=${replicas}`], {
    SURFACE_CONCURRENCY: String(concurrency),
  });
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(base + "/api/health", { signal: AbortSignal.timeout(3000) })
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await sleep(500);
  }
  await sleep(10000); // fresh Inngest dev server starts, then syncs the app (polls every five seconds)
  const prefix = Date.now(),
    jobs = Array.from({ length: count }, (_, i) => ({
      runId: randomUUID(),
      variant: `rs${mode.startsWith("full") ? "8" : "9"}${prefix}${String(rate).padStart(2, "0")}${String(seed).padStart(3, "0")}${String(i).padStart(3, "0")}`,
      clinicalContext: "synthetic",
    }));
  const start = Date.now(),
    sentAt = new Map(),
    done = new Map();
  const cpu = [],
    memoryMiB = [];
  let stopped = false,
    killTime,
    restartTime,
    recoveredAt,
    samplesError;
  const loadCrash = typeof crash === "object" && crash !== null;
  const workerIds = (await docker([...compose, "ps", "-q", "worker"])).split(/\s+/);
  const sampling = (async () => {
    while (!stopped) {
      try {
        const lines = await docker([
          "stats",
          "--no-stream",
          "--format",
          "{{.CPUPerc}} {{.MemUsage}}",
          ...workerIds,
        ]);
        let c = 0,
          m = 0;
        for (const line of lines.split("\n")) {
          const [cp, mem] = line.split(" ");
          c += parseFloat(cp);
          m += parseFloat(mem) * (mem.endsWith("GiB") ? 1024 : mem.endsWith("KiB") ? 1 / 1024 : 1);
        }
        if (Number.isFinite(c + m)) {
          cpu.push(c);
          memoryMiB.push(m);
        }
      } catch {
        samplesError = true;
      }
      await sleep(300);
    }
  })();
  const monitor = (async () => {
    while (done.size < count && !stopped) {
      if (Date.now() - start > 420000) throw new Error("job deadline exceeded");
      const states = await redis(["MGET", ...jobs.map((j) => "vus:state:" + j.runId)]);
      if (crash && !loadCrash && !killTime && states.includes("active")) {
        await sleep(400);
        killTime = Date.now();
        await docker(["kill", workerIds[0]]);
        await docker(["start", workerIds[0]]);
      }
      if (loadCrash && !killTime && done.size >= crash.after) {
        killTime = Date.now();
        await docker(["kill", workerIds[0]]);
        setTimeout(() => {
          restartTime = Date.now();
          docker(["start", workerIds[0]]).catch(() => {});
        }, crash.restartMs);
      }
      states.forEach((s, i) => {
        if ((s === "completed" || s === "failed") && !done.has(i)) {
          done.set(i, { state: s, at: Date.now() });
          if (killTime && s === "completed") recoveredAt ??= Date.now();
        }
      });
      await sleep(120);
    }
  })();
  let submitted = 0;
  try {
    // 10% duplicate deliveries use identical payloads and stable job IDs.
    for (let offset = 0; offset < count; offset += 10) {
      await Promise.all(
        jobs.slice(offset, offset + 10).map(async (job, i) => {
          sentAt.set(offset + i, Date.now());
          await send(job);
          submitted++;
          if (i === 0 && (!crash || loadCrash)) await send(job);
        }),
      );
      if (traffic === "steady") await sleep(200);
    }
    await monitor;
  } finally {
    stopped = true;
    await Promise.allSettled([monitor, sampling]);
  }
  if (loadCrash && !restartTime) {
    await sleep(crash.restartMs);
  }
  const finish = Math.max(...Array.from(done.values(), (x) => x.at));
  const latencies = Array.from(done, ([i, result]) => result.at - sentAt.get(i));
  const ok = Array.from(done.values()).filter((x) => x.state === "completed").length;
  const lines = await docker([
    ...compose,
    "logs",
    "--no-log-prefix",
    "--since",
    new Date(start).toISOString(),
    "worker",
  ]);
  const ids = new Set(jobs.map((j) => createHash("sha256").update(j.runId).digest("hex").slice(0, 24)));
  const metrics = lines
    .split("\n")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    })
    .filter((m) => ids.has(m.job));
  const values = (key) => metrics.flatMap((m) => (typeof m[key] === "number" ? [m[key]] : []));
  const result = {
    replicas,
    concurrency,
    rate,
    traffic,
    seed,
    submitted,
    completed: ok,
    failed: count - ok,
    elapsedMs: finish - start,
    jobsPerSec: (ok * 1000) / (finish - start),
    p50Ms: q(latencies, 0.5),
    p95Ms: q(latencies, 0.95),
    p99Ms: q(latencies, 0.99),
    queueSamples: values("QueueMs").length,
    queueP95Ms: q(values("QueueMs"), 0.95),
    retries: values("ApiRetry").length,
    commits: values("Committed").length,
    duplicateCommits: values("DuplicateCommit").length,
    duplicateSubmissions: values("DuplicateSubmission").length,
    cpuSamples: cpu.length,
    meanCpuPercent: cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : null,
    peakSampledMiB: memoryMiB.length ? Math.max(...memoryMiB) : null,
    sampleError: !!samplesError,
    killToCompletionMs: recoveredAt ? recoveredAt - killTime : null,
    killAtMs: killTime ? killTime - start : null,
    restartAtMs: restartTime ? restartTime - start : null,
    image,
  };
  // Per-job telemetry timeline (relative ms) for the operations chart.
  const byJob = new Map();
  for (const m of metrics) {
    const row = byJob.get(m.job) ?? { queueMs: null, retries: 0, stages: [] };
    if (typeof m.QueueMs === "number") row.queueMs = m.QueueMs;
    if (typeof m.ApiRetry === "number") row.retries++;
    if (typeof m.StageMs === "number")
      row.stages.push({ stage: m.Stage, ms: m.StageMs, end: m._aws.Timestamp - start });
    byJob.set(m.job, row);
  }
  timelines.push({
    key: { replicas, concurrency, rate, traffic, seed, crash: !!crash },
    killAtMs: result.killAtMs,
    restartAtMs: result.restartAtMs,
    jobs: jobs.map((j, i) => ({
      sent: sentAt.get(i) - start,
      done: done.get(i)?.at - start,
      state: done.get(i)?.state,
      ...(byJob.get(createHash("sha256").update(j.runId).digest("hex").slice(0, 24)) ?? {}),
    })),
  });
  if (mode.startsWith("full")) {
    const bundle = await redis([
      "MGET",
      ...jobs.flatMap((j) => ["vus:watch:" + j.runId, "vus:snapshot:" + j.runId]),
    ]);
    result.completeWatchBundles = jobs.filter((_, i) => bundle[2 * i] && bundle[2 * i + 1]).length;
    if (result.completeWatchBundles !== count) throw new Error("Missing full-path Watcher bundle");
  }
  console.log(JSON.stringify(result));
  const expected = rate === 98 ? 0 : count;
  // A worker killed between its Redis commit and its log flush records the replay as a
  // DuplicateCommit, so the load drill checks Redis-visible results instead of log counts.
  if (ok !== expected || (!loadCrash && result.commits !== expected))
    throw new Error("terminal or commit count mismatch");
  return result;
}
const mode = process.argv[2] ?? "matrix";
const timelines = [];
const image = await docker(["image", "inspect", "surface:portfolio", "--format", "{{.Id}}"]).catch(() => null);
const SEEDS = [7, 19, 31, 43, 57];
// Block-randomized order: every seed runs all configurations, in a seed-specific order,
// so drift on the host (thermal, caches, background work) spreads across configurations.
function shuffled(list, seed) {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const matrix = [
  [1, 5, 0, "burst"],
  [2, 5, 0, "burst"],
  [4, 5, 0, "burst"],
  [2, 12, 0, "burst"],
  [2, 12, 0, "steady"],
  [2, 12, 10, "steady"],
  [2, 12, 20, "steady"],
  [2, 12, 30, "steady"],
];
function scenariosFor(mode) {
  switch (mode) {
    case "smoke":
    case "full-smoke":
      return [[1, 5, 0, "burst", 7, 2]];
    case "permanent":
      return [[1, 5, 98, "burst", 7, 1]];
    case "crash":
    case "full-crash":
      return SEEDS.map((seed) => [1, 5, 99, "burst", seed, 1, "active"]);
    case "full-crash-load":
      // Lose one of two replicas mid-burst; the replacement starts 10 s later.
      return SEEDS.map((seed) => [2, 12, 0, "burst", seed, 100, { after: 30, restartMs: 10000 }]);
    case "matrix":
    case "full":
      return SEEDS.flatMap((seed) => shuffled(matrix, seed).map((s) => [...s, seed, 100]));
    default:
      throw new Error("Unknown benchmark mode");
  }
}
const scenarios = scenariosFor(mode);
const output = process.argv[3] ?? `tmp/bench/${mode}-${Date.now()}.jsonl`;
mkdirSync(dirname(output), { recursive: true });
const results = [];
for (const scenario of scenarios) {
  results.push(await trial(...scenario));
  writeFileSync(output + ".partial", results.map((row) => JSON.stringify(row)).join("\n") + "\n");
  writeFileSync(output.replace(/\.jsonl$/, "") + ".timeline.json", JSON.stringify(timelines));
}
renameSync(output + ".partial", output);
console.log(`Saved ${results.length} trials to ${output}`);
