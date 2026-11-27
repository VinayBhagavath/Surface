import { afterEach, expect, it, vi } from "vitest";
import { myvariant } from "./myvariant";
afterEach(() => vi.unstubAllGlobals());
it("uses the exact hg38 allele even when a multiallelic rsID is known", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({
          clinvar: { rcv: { clinical_significance: "Conflicting classifications of pathogenicity" } },
        }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const { parsed } = await myvariant({ variant: "19:g.11100250T>C", rsId: "rs879254403" });
  const url = new URL(fetch.mock.calls[0][0]);
  expect(decodeURIComponent(url.pathname)).toBe("/v1/variant/chr19:g.11100250T>C");
  expect(url.searchParams.get("assembly")).toBe("hg38");
  expect(parsed.clinvarStatus).toBe("conflicting");
  expect(parsed.alreadyClassified).toBe(false);
});
it("rejects an ambiguous rsID-only response", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"hits":[{},{}]}')));
  await expect(myvariant({ variant: "rs879254403" })).rejects.toThrow("Ambiguous");
});
