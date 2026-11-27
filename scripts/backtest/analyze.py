"""Score the blinded backtest exactly as pre-registered in docs/BACKTEST.md.

Usage: python3 -I scripts/backtest/analyze.py [runs.jsonl] [cohort.json] [out.json]
"""
import json, random, sys

runs_path = sys.argv[1] if len(sys.argv) > 1 else "portfolio/evidence/backtest/runs.jsonl"
cohort_path = sys.argv[2] if len(sys.argv) > 2 else "portfolio/evidence/backtest/cohort.json"
out_path = sys.argv[3] if len(sys.argv) > 3 else "portfolio/evidence/backtest/results.json"
cohort = json.load(open(cohort_path))
featured_vcv = cohort["featured"]["vcv"] if cohort.get("featured") else None
runs = {r["vcv"]: r for r in map(json.loads, filter(None, open(runs_path).read().splitlines()))}
rows = [runs[v["vcv"]] for v in cohort["variants"] if v["vcv"] in runs]


def auroc(pairs):
    """Mann-Whitney AUROC, ties count one half. pairs = [(score, is_pathogenic)]."""
    pos = [s for s, y in pairs if y]
    neg = [s for s, y in pairs if not y]
    if not pos or not neg:
        return None
    wins = sum((p > n) + 0.5 * (p == n) for p in pos for n in neg)
    return wins / (len(pos) * len(neg))


def bootstrap(pairs, n=2000, seed=7):
    pos = [p for p in pairs if p[1]]
    neg = [p for p in pairs if not p[1]]
    rng = random.Random(seed)
    stats = sorted(
        auroc([rng.choice(pos) for _ in pos] + [rng.choice(neg) for _ in neg]) for _ in range(n)
    )
    return stats[int(0.025 * n)], stats[int(0.975 * n) - 1]


def surface(r):
    return 0.0 if r["exit"] == "common" else r["score"]


def layer(name):
    return lambda r: 0.0 if r["exit"] == "common" else (r["layers"] or {}).get(name)


def human_only(r):
    if r["exit"] == "common":
        return 0.0
    gp = r["layers"]["genePrior"] if r["layers"]["genePrior"] is not None else 0.4
    ve = r["layers"]["variantEffect"] if r["layers"]["variantEffect"] is not None else 0.4
    return (0.25 * gp + 0.40 * ve) / 0.65


def ungated(r):
    if r["exit"] == "common":
        return 0.0
    L = r["layers"]
    gate, cs = L.get("gate"), L.get("crossSpecies")
    raw = cs / gate if cs is not None and gate else (cs if cs is not None else 0.2)
    gp = L["genePrior"] if L["genePrior"] is not None else 0.4
    ve = L["variantEffect"] if L["variantEffect"] is not None else 0.4
    return 0.25 * gp + 0.40 * ve + 0.35 * min(1.0, raw)


def variant_led(r):
    """Amendment 1 candidate, frozen after the development run: 0.10 / 0.80 / 0.10."""
    if r["exit"] == "common":
        return 0.0
    L = r["layers"]
    gp = L["genePrior"] if L["genePrior"] is not None else 0.4
    ve = L["variantEffect"] if L["variantEffect"] is not None else 0.4
    cs = L["crossSpecies"] if L["crossSpecies"] is not None else 0.2
    return 0.10 * gp + 0.80 * ve + 0.10 * cs


def paired_delta(f, g, n=2000, seed=11):
    """Stratified paired bootstrap of AUROC(f) - AUROC(g) on the same variants."""
    pos = [r for r in rows if r["label"] == "P"]
    neg = [r for r in rows if r["label"] == "B"]
    rng = random.Random(seed)
    d = []
    for _ in range(n):
        sample = [rng.choice(pos) for _ in pos] + [rng.choice(neg) for _ in neg]
        d.append(auroc([(f(r), r["label"] == "P") for r in sample]) - auroc([(g(r), r["label"] == "P") for r in sample]))
    d.sort()
    return d[int(0.025 * n)], d[int(0.975 * n) - 1]


def predictor(name):
    return lambda r: (r["predictors"] or {}).get(name)


scorers = {
    "Surface overall (pre-registered primary)": surface,
    "Variant-effect layer alone": layer("variantEffect"),
    "Human-only (gene prior + variant effect)": human_only,
    "Surface without the mechanism gate": ungated,
    "Variant-led weights (amendment 1 candidate)": variant_led,
    "AlphaMissense alone": predictor("alphamissense"),
    "REVEL alone": predictor("revel"),
    "CADD alone": predictor("cadd"),
}
results = []
for name, f in scorers.items():
    pairs = [(f(r), r["label"] == "P") for r in rows if f(r) is not None]
    a = auroc(pairs)
    lo, hi = bootstrap(pairs) if a is not None else (None, None)
    results.append({"scorer": name, "n": len(pairs), "auroc": a, "ci95": [lo, hi]})

calls = {"P": {"high": 0, "moderate": 0, "low": 0}, "B": {"high": 0, "moderate": 0, "low": 0}}
for r in rows:
    calls[r["label"]]["low" if r["exit"] == "common" else (r["overall"] or "low")] += 1
tp = calls["P"]["high"] + calls["P"]["moderate"]
tn = calls["B"]["low"]
per_gene = {}
for r in rows:
    per_gene.setdefault(r["gene"], set()).add(r["label"])
summary = {
    "n": len(rows),
    "pathogenic": sum(r["label"] == "P" for r in rows),
    "benign": sum(r["label"] == "B" for r in rows),
    "frequencyExits": sum(r["exit"] == "common" for r in rows),
    "missing": [v["vcv"] for v in cohort["variants"] if v["vcv"] not in runs],
    "aurocs": results,
    "labels": calls,
    "sensitivity": tp / max(1, calls["P"]["high"] + calls["P"]["moderate"] + calls["P"]["low"]),
    "specificity": tn / max(1, sum(calls["B"].values())),
    "genesWithBothLabels": sorted(g for g, s in per_gene.items() if len(s) == 2),
    "meanGateByLabel": {
        lab: sum(r["layers"]["gate"] for r in rows if r["label"] == lab and r["layers"] and r["layers"]["gate"] is not None)
        / max(1, sum(1 for r in rows if r["label"] == lab and r["layers"] and r["layers"]["gate"] is not None))
        for lab in ("P", "B")
    },
    "medianDurationS": sorted(r["durationMs"] for r in rows)[len(rows) // 2] / 1000 if rows else None,
    "featured": runs.get(featured_vcv) if featured_vcv else None,
    "layerAurocs": {  # exploratory diagnosis, not a pre-registered comparison
        name: auroc([(r["layers"][name] if r["layers"][name] is not None else 0.0, r["label"] == "P")
                     for r in rows if r["exit"] != "common" and r["layers"]])
        for name in ("genePrior", "variantEffect", "gate", "crossSpecies")
    },
    "meanLayerByLabel": {
        lab: {name: sum(r["layers"][name] or 0 for r in rows if r["label"] == lab and r["layers"])
              / max(1, sum(1 for r in rows if r["label"] == lab and r["layers"]))
              for name in ("genePrior", "variantEffect", "crossSpecies")}
        for lab in ("P", "B")
    },
    "variantLedMinusCurrent": {
        "delta": auroc([(variant_led(r), r["label"] == "P") for r in rows]) - auroc([(surface(r), r["label"] == "P") for r in rows]),
        "ci95": paired_delta(variant_led, surface),
    },
}
json.dump(summary, open(out_path, "w"), indent=1)
print(f"n={summary['n']} (P={summary['pathogenic']}, B={summary['benign']}), frequency exits {summary['frequencyExits']}")
for r in results:
    ci = f"[{r['ci95'][0]:.2f}, {r['ci95'][1]:.2f}]" if r["auroc"] is not None else ""
    print(f"  {r['scorer']:45s} n={r['n']:2d} AUROC={r['auroc']:.3f} {ci}" if r["auroc"] is not None else f"  {r['scorer']} n/a")
v = summary["variantLedMinusCurrent"]
print(f"variant-led minus current: {v['delta']:+.3f} [{v['ci95'][0]:+.3f}, {v['ci95'][1]:+.3f}]")
print("labels", calls, f"sens={summary['sensitivity']:.2f} spec={summary['specificity']:.2f}")
f = summary["featured"]
if f:
    print("featured", f["gene"], f["exit"], f["score"], f["overall"], f["layers"], f["predictors"])
