// The three real, no-mocks demo variants, chosen empirically so their LIVE data
// exercises every path of the pipeline. See docs/DEMO_VARIANTS.md for the full
// rationale and the real values behind each.

export type DemoVariant = {
  id: string;
  label: string;
  variant: string; // rsID (assembly-independent input)
  clinicalContext: string;
  expectation: string;
};

export const DEMO_VARIANTS: DemoVariant[] = [
  {
    id: "ldlr",
    label: "LDLR p.Phe32Ser — conflicting ClinVar classifications",
    variant: "19:g.11100250T>C",
    clinicalContext: "hypercholesterolemia",
    expectation:
      "AM 0.99 / REVEL 0.97 / CADD 29 agree deleterious; conserved; clean 1:1 ortholog; Ldlr KO ↑cholesterol p=1.8e-63 matches context; LoF gene → gate open → HIGH",
  },
  {
    id: "cacna1c",
    label: "CACNA1C p.Arg508Trp — mechanism gate CLOSES",
    variant: "12:g.2566435C>T",
    clinicalContext: "arrhythmia",
    expectation:
      "Strong predictors + Cacna1c KO embryonic-lethal (dramatic), BUT Timothy syndrome is gain-of-function → gate ≈ 0 suppresses the cross-species layer",
  },
  {
    id: "kcnq1",
    label: "KCNQ1 p.Ala194Val — uncertainty stays honest",
    variant: "11:g.2570731C>T",
    clinicalContext: "long_qt",
    expectation:
      "AM benign vs REVEL 0.68 vs CADD 23 disagree; no significant IMPC phenotype (found:false); conserved residue → moderate/low",
  },
];

export function demoById(id: string): DemoVariant | undefined {
  return DEMO_VARIANTS.find((d) => d.id === id);
}
