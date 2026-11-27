import { afterEach, it, expect, vi } from "vitest";
import { fetchJson } from "./http";
afterEach(() => vi.unstubAllGlobals());

it.each([429, 500])("recovers after HTTP %i", async (status) => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("", { status }))
    .mockResolvedValueOnce(new Response("42"));
  vi.stubGlobal("fetch", fetch);
  expect(await fetchJson("https://example.invalid", { retryDelayMs: 0 })).toBe(42);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("bounds retry attempts during timeouts", async () => {
  const fetch = vi.fn(
    (_url, { signal }) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      ),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(fetchJson("https://example.invalid", { timeoutMs: 5, retryDelayMs: 0 })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("returns permanent failures immediately without leaking the request", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response("private", { status: 400 }));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchJson("https://example.invalid/private")).rejects.toThrow(/^Upstream HTTP 400$/);
  expect(fetch).toHaveBeenCalledTimes(1);
});
