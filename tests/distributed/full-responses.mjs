// Synthetic wire responses for the full-path load test. Loaded by simulator only.
// One sample gene exercises the existing mechanism table. No real patient records.
export async function fixture(req, path) {
  if (path.startsWith("/vep/"))
    return [
      {
        seq_region_name: "11",
        start: 1000,
        allele_string: "C/T",
        most_severe_consequence: "missense_variant",
        transcript_consequences: [
          { gene_symbol: "KCNQ1", canonical: 1, consequence_terms: ["missense_variant"] },
        ],
      },
    ];
  if (path.startsWith("/overlap/")) return [];
  if (path.startsWith("/homology/"))
    return {
      data: [{ homologies: [{ type: "ortholog_one2one", target: { id: "test-mouse", perc_id: 88 } }] }],
    };
  if (path.startsWith("/lookup/")) return { display_name: "Kcnq1" };
  if (path.startsWith("/tools/diopt")) return { results: {} };
  if (path.startsWith("/mi/impc")) return { response: { docs: [] } };
  if (path.startsWith("/europepmc/")) return { hitCount: 0, resultList: { result: [] } };
  if (path === "/api")
    return { data: { gene: { gnomad_constraint: { oe_lof_upper: 0.7, pli: 0, mis_z: 2 } } } };
  if (path === "/v1/query")
    return { hits: [{ clinvar: { rcv: { clinical_significance: "Uncertain significance" } } }] };
  if (path.startsWith("/v1/chat/") || path === "/v1/responses") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const prompt = JSON.parse(Buffer.concat(chunks).toString());
    const system = prompt.instructions ?? prompt.messages[0].content;
    let value;
    if (system.includes("headlinePredictor"))
      value = {
        headlinePredictor: "synthetic",
        headlineValue: "unknown",
        direction: "uncertain",
        agreement: "mixed",
        disagreementNote: null,
        conservationSupport: "neutral",
        interpretation: "synthetic",
      };
    else if (system.includes("mouseInformative"))
      value = { gate: 0.5, mouseInformative: true, reason: "synthetic" };
    else if (system.includes("relevanceById"))
      value = {
        verdict: "insufficient",
        crossSpeciesStrength: "low",
        lethalityHandled: false,
        narration: "synthetic",
        relevanceById: {},
      };
    else
      value = {
        overallReason: "synthetic",
        plainLanguageSummary: "synthetic",
        briefSummary: "synthetic",
        suggestedFollowUp: null,
        whatWouldChangeThis: "synthetic",
        acmgRows: [],
      };
    const text = JSON.stringify(value);
    return path === "/v1/responses"
      ? {
          object: "response",
          output: [{ type: "message", content: [{ type: "output_text", text }] }],
          output_text: text,
        }
      : { choices: [{ message: { content: text } }] };
  }
  throw new Error("Unrecognized synthetic endpoint");
}
