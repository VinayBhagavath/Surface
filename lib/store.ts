import { getKvConfig } from "@/lib/env";
import type { ConfidenceLabel, RunOutput } from "@/lib/types";

export type WatchSnapshot = {
  runId: string;
  variant: string;
  geneSymbol: string;
  mouseGeneSymbol: string | null;
  clinvarSignificance: string | null;
  impcPhenotypeCount: number;
  impcMpTermIds: string[];
  overall: ConfidenceLabel;
  takenAt: string;
};

export type WatchEntry = {
  runId: string;
  variant: string;
  geneSymbol: string;
  clinicalContext: string;
  intervalCron: string;
  registeredAt: string;
  lastCheckedAt: string | null;
  lastResult: string | null; // "no change" | "update found: ..."
  changeFound: boolean;
};

// Keep v1 output, snapshot and per-run Watcher keys readable. New registrations
// use a separate Redis set so the legacy JSON index never changes type.
const outputKey = (id: string) => `vus:output:${id}`;
const watchKey = (id: string) => `vus:watch:${id}`;
const snapshotKey = (id: string) => `vus:snapshot:${id}`;
const stateKey = (id: string) => `vus:state:${id}`;
const bindingKey = (id: string) => `vus:binding:${id}`;
const index = "vus:v2:watches";
const legacyIndex = "vus:watch:index";
const pending = "vus:v2:pending";
const active = "vus:v2:active";
export const JOB_DEADLINE_MS = 2 * 60 * 60 * 1000;
export type JobState = "pending" | "active" | "completed" | "failed";

const g = globalThis as typeof globalThis & {
  __vusStore?: Map<string, string>;
  __vusWatchIds?: Set<string>;
  __vusJobs?: Map<string, number>;
};
const memory = (g.__vusStore ??= new Map());
const watchIds = (g.__vusWatchIds ??= new Set());
const deadlines = (g.__vusJobs ??= new Map());

function config() {
  const kv = getKvConfig();
  if (!kv && (process.env.NODE_ENV === "production" || process.env.SURFACE_REQUIRE_KV === "1")) {
    throw new Error("Shared KV credentials required");
  }
  return kv;
}
export function storeMode() {
  return config() ? "kv" : "memory";
}

async function command<T>(cmd: (string | number)[], local: () => T): Promise<T> {
  const kv = config();
  if (!kv) return local(); // no await inside a local mutation
  const res = await fetch(kv.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${kv.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
  const reply = await res.json();
  if (reply.error || !Object.hasOwn(reply, "result")) throw new Error("KV command failed");
  return reply.result as T;
}
function atomic<T>(script: string, keys: string[], args: string[], local: () => T) {
  return command(["EVAL", script, keys.length, ...keys, ...args], local);
}
function get(key: string) {
  return command(["GET", key], () => memory.get(key) ?? null);
}
async function readJson<T>(key: string): Promise<T | null> {
  const raw = await get(key);
  return raw ? JSON.parse(raw) : null;
}
export function getOutput(id: string) {
  return readJson<RunOutput>(outputKey(id));
}
export function getSnapshot(id: string) {
  return readJson<WatchSnapshot>(snapshotKey(id));
}
export function pingStore() {
  return command(["PING"], () => "PONG");
}

export async function registerWatch(entry: WatchEntry) {
  const key = watchKey(entry.runId);
  const raw = JSON.stringify(entry);
  await atomic(
    "redis.call('SADD', KEYS[1], ARGV[1]); redis.call('SETNX', KEYS[2], ARGV[2]); return 1",
    [index, key],
    [entry.runId, raw],
    () => {
      watchIds.add(entry.runId);
      if (!memory.has(key)) memory.set(key, raw);
      return 1;
    },
  );
}
export async function listWatch(): Promise<WatchEntry[]> {
  const [old, ids] = await Promise.all([
    readJson<string[]>(legacyIndex),
    command(["SMEMBERS", index], () => [...watchIds]),
  ]);
  const keys = Array.from(new Set([...(old ?? []), ...ids]), watchKey);
  const entries: WatchEntry[] = [];
  for (let i = 0; i < keys.length; i += 256) {
    const batch = keys.slice(i, i + 256);
    const rows = await command(["MGET", ...batch], () => batch.map((k) => memory.get(k) ?? null));
    for (const row of rows) if (row) entries.push(JSON.parse(row));
  }
  return entries;
}
export async function updateWatch(id: string, patch: Partial<Omit<WatchEntry, "runId">>) {
  const key = watchKey(id);
  await atomic(
    `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return 0 end
    local entry = cjson.decode(raw)
    for k,v in pairs(cjson.decode(ARGV[1])) do entry[k] = v end
    redis.call('SET', KEYS[1], cjson.encode(entry))
    return 1`,
    [key],
    [JSON.stringify(patch)],
    () => {
      const raw = memory.get(key);
      if (!raw) return 0;
      memory.set(key, JSON.stringify({ ...JSON.parse(raw), ...patch }));
      return 1;
    },
  );
}

export async function reserveJob(id: string, fingerprint: string) {
  const deadline = Date.now() + JOB_DEADLINE_MS;
  return atomic(
    `
    local bound = redis.call('GET', KEYS[1])
    if bound and bound ~= ARGV[1] then return 'conflict' end
    if bound then return redis.call('GET', KEYS[2]) end
    if redis.call('EXISTS', KEYS[3]) == 1 then return 'conflict' end
    redis.call('ZADD', KEYS[4], ARGV[3], ARGV[2])
    redis.call('MSET', KEYS[1], ARGV[1], KEYS[2], 'pending')
    return 'new'`,
    [bindingKey(id), stateKey(id), outputKey(id), pending],
    [fingerprint, id, String(deadline)],
    () => {
      const bound = memory.get(bindingKey(id));
      if (bound) return bound === fingerprint ? memory.get(stateKey(id))! : "conflict";
      if (memory.has(outputKey(id))) return "conflict";
      memory.set(bindingKey(id), fingerprint);
      memory.set(stateKey(id), "pending");
      deadlines.set(id, deadline);
      return "new";
    },
  );
}

export async function getJobState(id: string): Promise<JobState | null> {
  return ((await get(stateKey(id))) as JobState | null) ?? ((await get(outputKey(id))) ? "completed" : null);
}
export async function transitionJob(id: string, next: "active" | "failed") {
  const deadline = Date.now() + JOB_DEADLINE_MS;
  return atomic(
    `
    local state = redis.call('GET', KEYS[1])
    if state == 'completed' or state == 'failed' then return state end
    if redis.call('EXISTS', KEYS[4]) == 1 then return 'completed' end
    redis.call('ZREM', KEYS[2], ARGV[1])
    if ARGV[2] == 'active' then redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])
    else redis.call('ZREM', KEYS[3], ARGV[1]) end
    redis.call('SET', KEYS[1], ARGV[2])
    return ARGV[2]`,
    [stateKey(id), pending, active, outputKey(id)],
    [id, next, String(deadline)],
    () => {
      const state = memory.get(stateKey(id));
      if (state === "completed" || state === "failed") return state;
      if (memory.has(outputKey(id))) return "completed";
      memory.set(stateKey(id), next);
      if (next === "active") deadlines.set(id, deadline);
      else deadlines.delete(id);
      return next;
    },
  );
}

// Queries and expiry happen in one server-side turn so a worker that moved
// from pending to active just before the sweep retains its new deadline.
export async function sweepJobs(now = Date.now()) {
  return atomic(
    `
    local count = 0
    for _,key in ipairs(KEYS) do
      local ids = redis.call('ZRANGEBYSCORE', key, '-inf', ARGV[1], 'LIMIT', 0, 256)
      for _,id in ipairs(ids) do
        redis.call('SET', 'vus:state:' .. id, 'failed')
        redis.call('ZREM', key, id)
        count = count + 1
      end
    end
    return {count, redis.call('ZCARD', KEYS[1]), redis.call('ZCARD', KEYS[2])}
  `,
    [pending, active],
    [String(now)],
    () => {
      let expired = 0,
        queued = 0,
        running = 0;
      for (const [id, deadline] of deadlines) {
        if (deadline <= now) {
          memory.set(stateKey(id), "failed");
          deadlines.delete(id);
          expired++;
        } else if (memory.get(stateKey(id)) === "active") running++;
        else queued++;
      }
      return [expired, queued, running];
    },
  );
}

export async function commitOutput(
  id: string,
  output: RunOutput,
  watch?: { entry: WatchEntry; snapshot: WatchSnapshot },
) {
  const args = [
    id,
    JSON.stringify(output),
    watch ? JSON.stringify(watch.entry) : "",
    watch ? JSON.stringify(watch.snapshot) : "",
  ];
  const result = await atomic(
    `
    if redis.call('GET', KEYS[1]) == 'failed' then return -1 end
    if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
    -- Redis scripts isolate other clients but do not roll back a runtime error.
    -- Validate the collection types before writing any part of the bundle.
    redis.call('ZCARD', KEYS[6])
    redis.call('ZCARD', KEYS[7])
    if ARGV[3] ~= '' then
      redis.call('SADD', KEYS[3], ARGV[1])
      redis.call('MSET', KEYS[4], ARGV[3], KEYS[5], ARGV[4])
    end
    redis.call('ZREM', KEYS[6], ARGV[1])
    redis.call('ZREM', KEYS[7], ARGV[1])
    redis.call('MSET', KEYS[1], 'completed', KEYS[2], ARGV[2])
    return 1`,
    [stateKey(id), outputKey(id), index, watchKey(id), snapshotKey(id), pending, active],
    args,
    () => {
      if (memory.get(stateKey(id)) === "failed") return -1;
      if (memory.has(outputKey(id))) return 0;
      if (watch) {
        watchIds.add(id);
        memory.set(watchKey(id), args[2]);
        memory.set(snapshotKey(id), args[3]);
      }
      deadlines.delete(id);
      memory.set(stateKey(id), "completed");
      memory.set(outputKey(id), args[1]);
      return 1;
    },
  );
  if (result < 0) throw new Error("Run already failed");
  return result === 1;
}

// Compare the original snapshot revision before replacing the three views.
// A replay after a lost acknowledgement observes the new revision and exits.
export async function commitRecheck(
  before: WatchSnapshot,
  snapshot: WatchSnapshot,
  patch: Partial<WatchEntry>,
  output: RunOutput,
) {
  const id = before.runId;
  const args = [before.takenAt, JSON.stringify(snapshot), JSON.stringify(patch), JSON.stringify(output)];
  return atomic(
    `
    local snap = redis.call('GET', KEYS[1])
    if not snap or cjson.decode(snap).takenAt ~= ARGV[1] then return 0 end
    local entry = cjson.decode(redis.call('GET', KEYS[2]))
    for k,v in pairs(cjson.decode(ARGV[3])) do entry[k] = v end
    redis.call('MSET', KEYS[1], ARGV[2], KEYS[2], cjson.encode(entry), KEYS[3], ARGV[4])
    return 1`,
    [snapshotKey(id), watchKey(id), outputKey(id)],
    args,
    () => {
      const raw = memory.get(snapshotKey(id));
      if (!raw || JSON.parse(raw).takenAt !== before.takenAt) return 0;
      const entry = JSON.parse(memory.get(watchKey(id))!);
      memory.set(snapshotKey(id), args[1]);
      memory.set(watchKey(id), JSON.stringify({ ...entry, ...patch }));
      memory.set(outputKey(id), args[3]);
      return 1;
    },
  );
}
