# Choosing an allele that tests the scientific question

## LDLR audit

On November 27, 2026, NCBI ESearch for the three sample rsIDs followed by ESummary returned four records, preserved in portfolio/evidence/clinvar.json. The LDLR VCF encodes GRCh38 chr19:11100250 T>C, NM_000527.5:c.95T>C, p.Phe32Ser. ClinVar VCV000929013.6 aggregates conflicting germline classifications. At the same site T>G gives p.Phe32Cys, VCV000251016.1, likely pathogenic. The historical Surface run used the shared rsID and returned a gate of 0.95, cross-species score of 0.95 and high confidence. The repository recorded 33 streamed events and a Watcher. Allele selection in that code depended on response ordering, which limits attribution of the historical scores. [Ser record](https://www.ncbi.nlm.nih.gov/clinvar/variation/929013/) · [Cys record](https://www.ncbi.nlm.nih.gov/clinvar/variation/251016/)

## KCNQ1 public case

The browser uploaded the existing synthetic KCNQ1 sample VCF with the real GRCh38 allele chr11:2570731 C>T. The reference transcript NM_000218.3 gives c.581C>T, p.Ala194Val, rs2133727494. The aggregate classification is uncertain significance (VCV001404542.11). The historical demo used an alternative protein numbering. KCNQ1 contributes to the cardiac slow delayed rectifier potassium current. Reduced channel function can delay repolarization in long-QT syndrome. A knockout can inform a loss-of-function hypothesis, but only if the model and allele share a relevant mechanism. [ClinVar](https://www.ncbi.nlm.nih.gov/clinvar/variation/1404542/) · [Harvey et al., Circulation 2026](https://pubmed.ncbi.nlm.nih.gov/42899351/)

| Observation | Browser run, Nov 27 |
|---|---|
| Human evidence | LOEUF 0.86, missense Z 2.15. AlphaMissense 0.25, REVEL 0.68, CADD 26.7. Conservation supported functional constraint. |
| Population frequency | Missing in the MyVariant response. Independent gnomAD r4 API check returned 0 alternate alleles across 1,459,402 called exome alleles, with no genome object. This external check was excluded from scoring. |
| Mouse evidence | One-to-one Kcnq1 ortholog, 89% identity. No significant phenotype in the queried IMPC result. Monarch had no mouse terms to score. DIOPT rank unavailable. |
| Literature | Europe PMC returned 1,082 gene/condition hits, including Harvey et al. The titles support follow-up, and do not independently validate this allele. |
| Surface result | Gene prior 0.58, variant effect 0.41, mechanism gate 0.85, gated cross-species 0.09, overall low. ClinVar classification remains uncertain. |
| Execution | Real browser upload, real APIs and xAI, local Next/Inngest and shared Redis. Event-to-final telemetry 116.034 s. Browser-observed click-to-commit 116.150 s. Queue 232 ms, commit step 6 ms. Verified Doctor Brief, 10 stored fragments and Watcher/snapshot read-back. |
| Independent direct run | 77.911 s, 24 orchestrator events, gate 0.45, low confidence. The direct runner used the original publication sequence during development. |

The browser captured frames on multiple development WebSocket connections. Raw frames include duplicates and omit the VEP fragment emitted before subscription. The completed evidence card supplies the full trajectory. The session now restores it on reconnect. The research score is uncalibrated. Suggested ACMG rows and summaries are machine-generated and require expert review. The captured prose contains an incomplete final clause in the follow-up field. Artifacts preserve the observed report. [Population record](https://gnomad.broadinstitute.org/variant/11-2570731-C-T?dataset=gnomad_r4)

## Historical comparator and leakage

SGCA NM_000023.4:c.320C>T (p.Ala107Val) illustrates the difficulty of retrospective evaluation. An uncertain submission was evaluated in 2014 with condition unspecified, a likely benign submission followed in 2020, and Revvity evaluated it as uncertain for LGMD2D in 2023. The independent ClinGen limb-girdle muscular dystrophy panel evaluated the allele as likely pathogenic for recessive LGMD on April 28, 2026. [ClinVar submissions](https://www.ncbi.nlm.nih.gov/clinvar/variation/197094/) · [ClinGen interpretation](https://erepo.clinicalgenome.org/evrepo/ui/interpretation/af9bb602-e298-4166-9ed5-e45fa86bb7ce)

A fully time-frozen backtest would need dated source releases and a model whose knowledge predates every decision. Surface queries live services, so that remains out of reach. The label-blinded backtest in [BACKTEST.md](BACKTEST.md) controls the two largest leakage paths instead: ClinVar is masked, and the model calls that feed the score never receive the variant identifier. SGCA p.Ala107Val is its featured case, and the protocol and cohort were committed before any variant was scored.
