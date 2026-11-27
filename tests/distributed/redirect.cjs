// Loaded only by the isolated Compose worker. Public upstreams fail closed.
const original = globalThis.fetch;
globalThis.fetch = function (input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (["rest.ensembl.org", "www.flyrnai.org", "www.ebi.ac.uk", "gnomad.broadinstitute.org", "myvariant.info"].includes(url.hostname)) {
    return original(new URL(url.pathname + url.search, "http://simulator:8081"), init);
  }
  if (!["rest", "inngest", "gateway", "simulator", "localhost", "127.0.0.1", "worker"].includes(url.hostname)) {
    throw new Error("External traffic disabled in the benchmark");
  }
  return original(input, init);
};
