# Label-blinded retrospective backtest

Protocol written and committed on November 27, 2026, **before** any cohort variant was run.
Results are added below the protocol after the run, without changing the protocol.

## Question

When a variant was still uncertain in ClinVar, did Surface's evidence score point in the
direction that a ClinGen expert panel later chose?

## Cohort (`portfolio/evidence/backtest/cohort.json`)

Built by `scripts/backtest/build_cohort.py` from the public ClinGen Evidence Repository export,
downloaded November 27, 2026 (13,990 interpretations).

- ClinGen VCEP assertion Pathogenic/Likely pathogenic (P/LP) or Benign/Likely benign (B/LB), not
  retracted, GRCh38 single-nucleotide missense.
- The panel maps to a Surface clinical context (27 panels; e.g. TP53 VCEP → cancer, LGMD VCEP →
  neuromuscular). Retinal, hearing, coagulation and other panels without a context are excluded.
- **Historically uncertain.** Using each ClinVar submission's last-evaluated date, before the panel
  approval date ClinVar held at least one non-ClinGen "Uncertain significance" submission and no
  non-ClinGen submission already in the eventual direction. An opposite-direction submission is
  allowed: that record was conflicting, not resolved.
- Seeded shuffle (seed 20261127) of the 2,783 eligible interpretations, then ClinVar history checks
  in that order until 20 P/LP and 20 B/LB qualified, with at most 2 variants per gene and 4 per
  panel. 387 histories were checked. 40 variants, 29 genes, 8 contexts.
- **Featured case, named before this backtest existed:** SGCA NM_000023.4:c.320C>T
  (p.Ala107Val), cited in `docs/CASE_STUDY.md` in commit 2187046. Before the LGMD VCEP's
  April 28, 2026 Likely pathogenic decision, ClinVar held three VUS and two Likely benign
  submissions. It is reported separately and excluded from cohort metrics.

## Blinding (`scripts/backtest/run-backtest.ts`)

The runner calls the production orchestrator (`runEvidencePipeline`) with evaluation-only
interceptions at its step boundary:

1. **ClinVar masked.** No classification reaches the early-exit check, the model or the stored
   fragments.
2. **Literature skipped.** The score never reads literature; skipping it keeps post-decision papers
   out of generated prose.
3. **Synthesis stopped.** Prose cannot change the computed score.

The four model calls that feed the score (predictor reading, mechanism gate, cross-species
relevance, and Live Search gene-mechanism research for genes missing from the curated table)
receive the gene symbol, consequence class, predictor scores and phenotypes. They never receive the
variant identifier, HGVS or protein change, so the model cannot look up or recall this variant's
classification. Gene-level knowledge is allowed: that is what the production system uses.

**Residual leakage, stated in advance.** gnomAD v4, AlphaMissense (2023) and the current REVEL/CADD
releases may postdate a panel decision, and REVEL's training set and AlphaMissense's calibration
used public clinical labels, possibly including some cohort variants. Panels also use computational
predictors (PP3/BP4) and population frequency (BA1/BS1) as evidence, so agreement with predictors
is partly built into the labels. This is a label-blinded backtest, not a time-frozen one.

## Analysis (`scripts/backtest/analyze.py`)

- **Primary:** AUROC of the Surface overall score (0.25 gene prior + 0.40 variant effect + 0.35
  gated cross-species) for later-P/LP versus later-B/LB, with a 2,000-resample stratified
  bootstrap 95% CI. A frequency early exit (gnomAD AF > 1%) scores 0.
- **Comparators on the same MyVariant response:** AlphaMissense, REVEL and CADD alone (variants
  missing a score are excluded from that comparator, and n is reported).
- **Ablations from stored layers:** variant-effect layer alone; human-only score (gene prior +
  variant effect); Surface without the gate.
- **Labels:** high/moderate versus low against P/LP versus B/LB.
- No success threshold is forced. With 40 variants the CI is wide: this is a pilot measurement,
  not clinical validation, and the score is not calibrated for clinical use.

## Development result (run November 27, 2026)

All 40 cohort variants and the featured case were scored (0 failures, 155 xAI calls, $1.12 by the
API's reported cost). `portfolio/evidence/backtest/results.json` holds the numbers below.

| Scorer | AUROC (95% bootstrap CI) |
|---|---|
| **Surface overall (pre-registered primary)** | **0.76 (0.59–0.92)** |
| Variant-effect layer alone | 0.87 (0.75–0.97) |
| Human-only (gene prior + variant effect) | 0.77 (0.60–0.91) |
| Surface without the mechanism gate | 0.73 (0.57–0.89) |
| AlphaMissense / REVEL / CADD alone | 0.88 / 0.89 / 0.89 |

Labels: 16/20 later-P/LP scored moderate or high; 11/20 later-B/LB scored low. The featured SGCA
p.Ala107Val case scored **0.32 (low)**: AlphaMissense 0.47 was ambiguous, REVEL 0.86 supported
damage, and gnomAD constraint gave a low gene prior (0.30). Surface did not anticipate the panel's
likely pathogenic call.

**Diagnosis (exploratory, development set only).** The gene-prior layer alone had AUROC 0.31:
later-benign variants sat in *more* constrained genes (mean 0.77 versus 0.60). Every cohort variant
is already in an established disease gene, so gene-level evidence (gene constraint, and the
gene-dominated cross-species layer, AUROC 0.65) cannot separate variants within a gene, and with
60% of the weight it dilutes the variant-level signal. Neutralizing the gene prior for recessive
genes, where heterozygous loss-of-function constraint is uninformative, explained little
(0.76 → 0.79). The mechanism gate helped slightly (0.73 ungated → 0.76).

## Amendment 1: held-out test of a variant-led weighting (frozen before the held-out run)

- **Candidate, chosen on the development set:** overall = 0.10 gene prior + 0.80 variant effect +
  0.10 gated cross-species (development AUROC 0.87; +0.11 over the current weights, paired bootstrap
  95% CI +0.02 to +0.21). Thresholds and every other part of the pipeline are unchanged.
- **Held-out cohort:** the same builder and inclusion rules with seed 20261128, excluding every
  gene in the development cohort (and SGCA), 20 P/LP + 20 B/LB.
- **Held-out primary comparison:** AUROC of the candidate minus AUROC of the current weights, with
  a stratified paired bootstrap 95% CI. The candidate is adopted as a recommendation only if the
  CI excludes zero. It is not changed after this commit.
- Production weights stay as they are in this change either way. Re-weighting the shipped model is
  a separate, reviewed decision.

## Held-out result (run November 27, 2026)

**Deviation:** after excluding the 29 development genes, the eligible pool yielded 33 qualifying
variants (17 P/LP, 16 B/LB) instead of 40 under the unchanged caps. All 33 were scored, 0 failures,
129 xAI calls, $1.03. Raw rows: `heldout-runs.jsonl`; summary: `heldout-results.json`.

| Scorer | Development (n=40) | Held-out genes (n=33) |
|---|---|---|
| Surface, shipped weights 0.25/0.40/0.35 | 0.76 (0.59–0.92) | 0.80 (0.61–0.95) |
| **Variant-led candidate 0.10/0.80/0.10** | 0.87 (chosen here) | **0.93 (0.82–1.00)** |
| Variant-effect layer alone | 0.87 | 0.95 |
| Surface without the mechanism gate | 0.73 | 0.73 |
| AlphaMissense / REVEL / CADD alone | 0.88 / 0.89 / 0.89 | 0.95 / 0.97 / 0.82 |
| Gene-prior layer alone (diagnostic) | 0.31 | 0.34 |

**Primary comparison:** variant-led minus shipped = **+0.14 (paired bootstrap 95% CI +0.02 to
+0.28)**. The CI excludes zero, so the candidate is adopted as a recommendation under the amendment.

**Reading it honestly.**

1. The finding replicated on unseen genes: the gene-constraint layer is anti-predictive among
   variants already in disease genes (0.31, 0.34), and giving it plus gene-level mouse evidence 60%
   of the weight costs about 0.1–0.15 AUROC.
2. The mechanism gate is the one gene-level component that helped in both sets (ungated → gated:
   +0.03 development, +0.06 held-out), because it uses the variant's predicted direction.
3. Re-weighted, Surface matches but does not beat the best single predictor (REVEL 0.97 held-out).
   Its value over a raw score is the explanation (mechanism, mouse evidence, what would change the
   call), not better ranking. Claims of superior discrimination are not supported.
4. 73 variants is a pilot. CIs are wide, labels partly encode predictors (PP3/BP4) and frequency, and
   nothing here is clinical validation or calibration. Production weights are unchanged in this
   commit; adopting the variant-led weights is a separate, reviewed change.
