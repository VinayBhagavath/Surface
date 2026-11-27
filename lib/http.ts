// Small fetch wrapper shared by every connector.
//
// Contract: throws on a genuine HTTP/network failure (so Inngest's step retry
// kicks in), retries transient 5xx/429/network errors a couple of times, and
// returns parsed JSON otherwise. A real query that returns an empty *result*
// is NOT an error — that's the connector's job to express as `found: false`.

import { metric } from "./telemetry";

export class HttpError extends Error {
  constructor(public status: number, public retryAfterMs = 0) {
    super(`Upstream HTTP ${status}`);
    this.name = "HttpError";
  }
}
export type FetchJsonOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  retries?: number; // retry attempts on network error / 5xx / 429
  retryDelayMs?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson<T = unknown>(
  url: string,
  opts: FetchJsonOptions = {},
): Promise<T> {
  const {
    method = "GET",
    headers = {},
    body,
    timeoutMs = 20_000,
    retries = 2,
    retryDelayMs = 600,
  } = opts;

  for (let attempt = 0; ; attempt++) {
    const signal = AbortSignal.timeout(timeoutMs);
    let delay = Math.random() * Math.min(10_000, retryDelayMs * 2 ** attempt);
    try {
      const res = await fetch(url, { method, headers, body, signal });
      if (!res.ok) {
        const hint = res.headers.get("Retry-After");
        const ms = hint && !Number.isNaN(Number(hint)) ? Number(hint) * 1000 : Date.parse(hint ?? "") - Date.now();
        await res.body?.cancel();
        throw new HttpError(res.status, Number.isFinite(ms) ? Math.max(0, ms) : 0);
      }
      const text = await res.text(); // deadline covers headers AND body
      if (!text) return undefined as T;
      try { return JSON.parse(text) as T; }
      catch { throw new Error("Upstream returned invalid JSON"); }
    } catch (error) {
      metric("ApiFailure");
      if (signal.aborted) metric("ApiTimeout");
      if (attempt >= retries) throw error;
      if (error instanceof HttpError) {
        if (error.status < 500 && ![408, 429].includes(error.status)) throw error;
        if (error.retryAfterMs > 10_000) throw error; // let the durable scheduler wait
        delay = Math.max(delay, error.retryAfterMs);
      }
      metric("ApiRetry");
      await sleep(delay);
    }
  }
}

/** Build a query string from a record, skipping null/undefined. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) sp.append(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
