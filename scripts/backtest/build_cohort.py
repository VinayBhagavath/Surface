"""Select a label-blinded backtest cohort from the ClinGen Evidence Repository export.

Usage: python3 -I scripts/backtest/build_cohort.py <erepo.tabbed.txt> [out.json] [seed] [exclude.json]
A held-out cohort passes a new seed and the development cohort: its genes and its featured
variant are excluded, so no gene appears in both sets.

Inclusion (decided before any Surface run, see docs/BACKTEST.md):
  * ClinGen VCEP assertion P/LP or B/LB, not retracted, GRCh38 SNV, missense.
  * Expert panel maps to one of Surface's clinical contexts.
  * Historically uncertain: before the panel's approval date ClinVar held at least one
    non-ClinGen "Uncertain significance" submission, and no non-ClinGen submission
    already in the eventual direction (an opposite-direction submission is allowed:
    that record was conflicting, not resolved).
Sampling: seeded shuffle, at most 2 variants per gene and 4 per panel, 20 per direction.
"""
import csv, json, random, re, sys, time, urllib.request
import xml.etree.ElementTree as ET

PANEL_CONTEXT = {
    "Monogenic Diabetes VCEP": "metabolic",
    "Phenylketonuria VCEP": "metabolic",
    "Lysosomal Diseases VCEP": "metabolic",
    "Cerebral Creatine Deficiency Syndromes VCEP": "metabolic",
    "ACADVL VCEP": "metabolic",
    "Galactosemia VCEP": "metabolic",
    "Urea Cycle Disorders VCEP": "metabolic",
    "Peroxisomal Disorders VCEP": "metabolic",
    "Rett and Angelman-like Disorders VCEP": "neurodevelopmental",
    "RASopathy VCEP": "neurodevelopmental",
    "Familial Hypercholesterolemia VCEP": "hypercholesterolemia",
    "Limb Girdle Muscular Dystrophy VCEP": "neuromuscular",
    "Congenital Myopathies VCEP": "neuromuscular",
    "Severe Combined Immunodeficiency Disease  VCEP": "immune",
    "Antibody Deficiencies VCEP": "immune",
    "TP53 VCEP": "cancer",
    "ENIGMA BRCA1 and BRCA2 VCEP": "cancer",
    "PTEN VCEP": "cancer",
    "CDH1 VCEP": "cancer",
    "Hereditary Breast, Ovarian and Pancreatic Cancer VCEP": "cancer",
    "InSiGHT Hereditary Colorectal Cancer/Polyposis VCEP": "cancer",
    "DICER1 and miRNA-Processing Gene VCEP": "cancer",
    "VHL VCEP": "cancer",
    "Myeloid Malignancy VCEP": "cancer",
    "Cardiomyopathy VCEP": "cardiomyopathy",
    "Epilepsy Sodium Channel VCEP": "epilepsy",
    "Potassium Channel Arrhythmia VCEP": "long_qt",
}
FEATURED = "197094"  # SGCA c.320C>T, named in docs/CASE_STUDY.md before this backtest existed
MISSENSE = re.compile(r"\(p\.([A-Z][a-z]{2})(\d+)([A-Z][a-z]{2})\)$")
G38 = re.compile(r"CM0006(\d\d)\.2:g\.(\d+)([ACGT])>([ACGT])")
SEED, PER_DIRECTION, PER_GENE, PER_PANEL = 20261127, 20, 2, 4


def direction(text):
    t = text.lower()
    if "uncertain" in t:
        return "U"
    if "pathogenic" in t:
        return "P"
    if "benign" in t:
        return "B"
    return None


def history(vcv):
    url = ("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=clinvar&rettype=vcv"
           f"&is_variationid&id={vcv}&from_esearch=false&tool=surface-backtest")
    req = urllib.request.Request(url, headers={"User-Agent": "surface-backtest"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                root = ET.fromstring(r.read())
            break
        except Exception:
            time.sleep(2 ** attempt)
    else:
        return None
    subs = []
    for ca in root.iter("ClinicalAssertion"):
        acc, cls = ca.find("ClinVarAccession"), ca.find("Classification")
        if acc is None or cls is None:
            continue
        subs.append({
            "scv": acc.get("Accession"),
            "submitter": acc.get("SubmitterName") or "",
            "evaluated": cls.get("DateLastEvaluated") or ca.get("DateCreated"),
            "classification": cls.findtext("GermlineClassification") or "",
        })
    return subs


def main():
    src, out = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "portfolio/evidence/backtest/cohort.json")
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else SEED
    excluded_genes = set()
    if len(sys.argv) > 4:
        dev = json.load(open(sys.argv[4]))
        excluded_genes = {v["gene"] for v in dev["variants"]} | {dev["featured"]["gene"]}
    pool, featured = [], None
    for r in csv.DictReader(open(src), delimiter="\t"):
        m, g = MISSENSE.search(r["#Variation"]), G38.search(r["HGVS Expressions"])
        if not m or m.group(3) == "Ter" or not g or r["Retracted"] != "false":
            continue
        label = direction(r["Assertion"])
        ctx = PANEL_CONTEXT.get(r["Expert Panel"])
        if label not in ("P", "B") or not ctx or not r["ClinVar Variation Id"]:
            continue
        k = int(g.group(1)) - 62
        chrom = {23: "X", 24: "Y"}.get(k, str(k))
        row = {
            "vcv": r["ClinVar Variation Id"], "name": r["#Variation"], "gene": r["HGNC Gene Symbol"],
            "variant": f"{chrom}:g.{g.group(2)}{g.group(3)}>{g.group(4)}", "context": ctx,
            "panel": r["Expert Panel"], "assertion": r["Assertion"], "label": label,
            "approved": r["Approval Date"], "erepo": r["Evidence Repo Link"],
        }
        if row["vcv"] == FEATURED:
            featured = row
        elif row["gene"] not in excluded_genes:
            pool.append(row)
    if excluded_genes:
        featured = None
    random.Random(seed).shuffle(pool)
    chosen, per_gene, per_panel, checked = [], {}, {}, 0
    want = {"P": PER_DIRECTION, "B": PER_DIRECTION}

    def qualifies(row):
        subs = history(row["vcv"])
        time.sleep(0.4)  # NCBI: at most 3 requests/s without a key
        if subs is None:
            return None
        before = [s for s in subs if "clingen" not in s["submitter"].lower()
                  and s["evaluated"] and s["evaluated"] < row["approved"]]
        dirs = [direction(s["classification"]) for s in before]
        row["priorSubmissions"] = before
        return "U" in dirs and row["label"] not in dirs

    for row in pool:
        if not any(want.values()):
            break
        if want[row["label"]] == 0 or per_gene.get(row["gene"], 0) >= PER_GENE \
                or per_panel.get(row["panel"], 0) >= PER_PANEL:
            continue
        checked += 1
        if qualifies(row):
            chosen.append(row)
            want[row["label"]] -= 1
            per_gene[row["gene"]] = per_gene.get(row["gene"], 0) + 1
            per_panel[row["panel"]] = per_panel.get(row["panel"], 0) + 1
            print(f"{len(chosen):2d} {row['label']} {row['gene']:8s} {row['name'][:60]}", flush=True)
    featured_ok = qualifies(featured) if featured else None
    json.dump({
        "source": "ClinGen Evidence Repository export (erepo.tabbed.txt), downloaded 2026-11-27",
        "seed": seed, "excludedGenes": sorted(excluded_genes), "eligiblePool": len(pool), "historyChecked": checked,
        "featured": {**featured, "historicallyUncertain": featured_ok} if featured else None,
        "variants": chosen,
    }, open(out, "w"), indent=1)
    print(f"pool {len(pool)}, checked {checked}, chosen {len(chosen)} -> {out}")


if __name__ == "__main__":
    main()
