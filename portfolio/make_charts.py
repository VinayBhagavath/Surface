"""Render the portfolio charts from the committed evidence files (matplotlib).

python3 portfolio/make_charts.py  ->  portfolio/charts/*.png
Every number plotted is read from portfolio/evidence; nothing is typed in by hand.
"""
from pathlib import Path
import json
from statistics import mean, median, stdev
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent
E, OUT = ROOT / "evidence", ROOT / "charts"
OUT.mkdir(exist_ok=True)
INK, SUB, GRID, SURF = "#122C34", "#5A6E73", "#DCE5E2", "#FFFFFF"
BLUE, ORANGE, AQUA = "#2A78D6", "#EB6834", "#1BAF7A"  # validated categorical slots 1-3
T4 = 2.776  # two-sided 95% t critical value, 4 degrees of freedom (5 trials)
plt.rcParams.update({
    "font.family": ["Arial", "Helvetica", "DejaVu Sans"], "font.size": 9,
    "axes.edgecolor": GRID, "axes.labelcolor": SUB, "xtick.color": SUB, "ytick.color": SUB,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True,
    "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "figure.facecolor": SURF, "axes.facecolor": SURF, "savefig.facecolor": SURF,
})


def rows(name):
    return [json.loads(s) for s in (E / name).read_text().splitlines() if s]


def ci(values):
    return T4 * stdev(values) / len(values) ** 0.5 if len(values) > 1 else 0


def save(fig, name):
    fig.savefig(OUT / name, dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)


# ── 1. Backtest: which layer carries the signal ─────────────────────────────
res = json.loads((E / "backtest/results.json").read_text())
held_r = json.loads((E / "backtest/heldout-results.json").read_text())
layers = [("variantEffect", "Variant effect (predictors + conservation)"), ("gate", "Mechanism gate"),
          ("crossSpecies", "Cross-species (gated mouse evidence)"), ("genePrior", "Gene prior (gnomAD constraint)")]
fig, ax = plt.subplots(figsize=(4.3, 1.95))
for i, (key, name) in enumerate(layers[::-1]):
    for off, src, color in [(0.17, res, BLUE), (-0.17, held_r, ORANGE)]:
        v = src["layerAurocs"][key]
        ax.barh(i + off, v - 0.5, left=0.5, height=0.3, color=color)
        ax.text(v + (0.012 if v >= 0.5 else -0.012), i + off, f"{v:.2f}", va="center",
                ha="left" if v >= 0.5 else "right", fontsize=7.5, color=INK)
ax.axvline(0.5, color=INK, linewidth=0.9)
ax.text(0.5, len(layers) - 0.35, "chance", ha="center", fontsize=7.5, color=SUB)
ax.set_yticks(range(len(layers)), [n for _, n in layers[::-1]], fontsize=8)
ax.set_xlim(0.15, 1.0)
ax.set_xlabel("Single-layer AUROC (blue: development, orange: held-out genes)")
ax.grid(axis="y", visible=False)
save(fig, "backtest_layers.png")

# ── 2. Backtest: AUROC, development vs held-out ─────────────────────────────
held = json.loads((E / "backtest/heldout-results.json").read_text())
show = ["Surface overall (pre-registered primary)", "Variant-led weights (amendment 1 candidate)",
        "Variant-effect layer alone", "AlphaMissense alone", "REVEL alone", "CADD alone"]
names = {"Surface overall (pre-registered primary)": "Surface, shipped weights",
         "Variant-led weights (amendment 1 candidate)": "Surface, variant-led (frozen)",
         "Variant-effect layer alone": "Variant-effect layer only"}
dev_a = {r["scorer"]: r for r in res["aurocs"]}
held_a = {r["scorer"]: r for r in held["aurocs"]}
fig, ax = plt.subplots(figsize=(4.4, 2.5))
for i, key in enumerate(show[::-1]):
    for off, src, color, lab in [(0.17, dev_a, BLUE, f"development (n={res['n']})"),
                                 (-0.17, held_a, ORANGE, f"held-out genes (n={held['n']})")]:
        r = src[key]
        ax.plot(r["ci95"], [i + off] * 2, color=color, linewidth=1.4, alpha=0.75, solid_capstyle="round")
        ax.scatter(r["auroc"], i + off, s=22, color=color, zorder=3, edgecolor=SURF, linewidth=0.7,
                   label=lab if i == 0 else None)
        ax.text(1.003, i + off, f"{r['auroc']:.2f}", va="center", fontsize=7.5, color=INK,
                transform=ax.get_yaxis_transform())
ax.axvline(0.5, color=SUB, linewidth=0.8, linestyle=(0, (3, 3)))
ax.set_yticks(range(len(show)), [names.get(k, k) for k in show[::-1]], fontsize=8)
ax.set_xlim(0.3, 1.0)
ax.set_xlabel("AUROC, later P/LP vs B/LB (95% bootstrap CI)")
ax.grid(axis="y", visible=False)
ax.legend(frameon=False, fontsize=7.5, loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2,
          handletextpad=0.2, columnspacing=1)
save(fig, "backtest_auroc.png")

# ── 3. Throughput by configuration (5 trials) ───────────────────────────────
full = rows("full.jsonl")
groups = [(1, 5), (2, 5), (4, 5), (2, 12)]
fig, ax = plt.subplots(figsize=(4.3, 2.2))
for i, (rep, cap) in enumerate(groups):
    vals = [r["jobsPerSec"] for r in full if (r["replicas"], r["concurrency"], r["traffic"], r["rate"]) == (rep, cap, "burst", 0)]
    color = ORANGE if cap == 12 else BLUE
    ax.barh(i, mean(vals), height=0.56, color=color, alpha=0.9)
    ax.errorbar(mean(vals), i, xerr=ci(vals), color=INK, capsize=3, linewidth=1)
    ax.scatter(vals, [i] * len(vals), s=9, color=INK, zorder=3, alpha=0.7)
    ax.text(mean(vals) + ci(vals) + 0.15, i, f"{mean(vals):.2f} ± {ci(vals):.2f}", va="center", fontsize=8, color=INK)
ax.set_yticks(range(4), [f"{r} replica{'s' if r > 1 else ''} · cap {c}" for r, c in groups])
ax.invert_yaxis()
ax.set_xlabel("Completed full-path jobs / s (burst, mean ± 95% CI, dots = trials)")
ax.set_xlim(0, max(r["jobsPerSec"] for r in full) * 1.35)
ax.grid(axis="y", visible=False)
save(fig, "throughput.png")

# ── 4. p95 latency under injected faults ────────────────────────────────────
fig, ax = plt.subplots(figsize=(4.6, 1.65))
rates = [0, 10, 20, 30]
for traffic_rows, label, color in [(full, "Full research path", ORANGE)]:
    ms = [[r["p95Ms"] / 1000 for r in traffic_rows if (r["replicas"], r["concurrency"], r["traffic"], r["rate"]) == (2, 12, "steady", x)] for x in rates]
    ax.errorbar(rates, [mean(v) for v in ms], yerr=[ci(v) for v in ms], color=color, marker="o",
                markersize=5, linewidth=2, capsize=3)
    for x, v in zip(rates, ms):
        ax.text(x, mean(v) + ci(v) + 0.6, f"{mean(v):.1f} s", ha="center", fontsize=8, color=INK)
ax.set_xticks(rates, [f"{x}%" for x in rates])
ax.set_xlabel("Share of jobs whose first VEP call returns 429/500 (2 replicas, cap 12, steady)")
ax.set_ylabel("p95 job latency (s)")
ax.set_ylim(0, 16)
save(fig, "faults.png")

# ── 5. Replica-loss drill telemetry ─────────────────────────────────────────
tl = json.loads((E / "full-crash-load.timeline.json").read_text())
fig, (a1, a2) = plt.subplots(2, 1, figsize=(4.6, 2.9), sharex=True, gridspec_kw={"height_ratios": [1.3, 1]})
for k, trial in enumerate(tl):
    kill = trial["killAtMs"] / 1000
    jobs = [j for j in trial["jobs"] if j.get("done") is not None]
    end = max(j["done"] for j in jobs) / 1000 - kill
    xs = [x / 2 for x in range(int(-kill * 2) - 1, int(end * 2) + 2)]
    rate = [sum(1 for j in jobs if t <= j["done"] / 1000 - kill < t + 1) for t in xs]
    inflight = [sum(1 for j in trial["jobs"] if j["sent"] / 1000 - kill <= t < (j.get("done") or 1e12) / 1000 - kill) for t in xs]
    style = dict(color=ORANGE if k == 0 else BLUE, linewidth=1.6 if k == 0 else 0.9, alpha=1 if k == 0 else 0.45)
    a1.plot(xs, rate, **style, label="trial 1" if k == 0 else ("trials 2–5" if k == 1 else None))
    a2.plot(xs, inflight, **style)
restart = median(t["restartAtMs"] - t["killAtMs"] for t in tl if t["restartAtMs"]) / 1000
for ax in (a1, a2):
    ax.axvline(0, color=INK, linewidth=1)
    ax.axvline(restart, color=SUB, linewidth=1, linestyle=(0, (3, 3)))
a1.text(0.3, a1.get_ylim()[1] * 0.92, "worker killed", fontsize=7.5, color=INK, va="top")
a1.text(restart - 0.3, a1.get_ylim()[1] * 0.92, "replacement\nstarts", fontsize=7.5, color=SUB, va="top", ha="right")
a1.set_ylabel("completions / s", fontsize=8)
a2.set_ylabel("jobs in flight", fontsize=8)
a2.set_xlabel("seconds relative to kill (1 of 2 replicas, 100-job burst, cap 12)")
a1.legend(frameon=False, fontsize=7.5, loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2)
save(fig, "drill.png")

# ── 6. Watcher scan scaling ─────────────────────────────────────────────────
scan = json.loads((E / "watch-scan.json").read_text())["sizes"]
fig, ax = plt.subplots(figsize=(4.6, 1.65))
for label, name, color in [("v1", "Original: one GET per entry", BLUE), ("v2", "Batched MGET (256/request)", ORANGE)]:
    xs = [s["entries"] for s in scan]
    ys = [median(t["ms"] for t in s["trials"] if t["label"] == label) for s in scan]
    ax.plot(xs, ys, marker="o", markersize=4.5, color=color, linewidth=2, label=name)
    ax.text(xs[-1] * 1.12, ys[-1], f"{ys[-1]:,.0f} ms" if ys[-1] >= 100 else f"{ys[-1]:.1f} ms", va="center", fontsize=8, color=INK)
ax.set_xscale("log")
ax.set_yscale("log")
ax.set_xticks([s["entries"] for s in scan], [f"{s['entries']:,}" for s in scan])
ax.minorticks_off()
ax.set_xlim(scan[0]["entries"] * 0.8, scan[-1]["entries"] * 2.2)
ax.set_xlabel("Watcher entries (median of paired trials)")
ax.set_ylabel("scan time (ms, log)")
ax.legend(frameon=False, fontsize=7.5, loc="lower right")
save(fig, "watch_scan.png")

# ── 7. Live upstream stage latency across real backtest jobs ────────────────
live = [r for r in rows("backtest/runs.jsonl") + rows("backtest/heldout-runs.jsonl") if r["exit"] == "scored"]
names = {"step0-vep": "VEP annotation", "step1-constraint": "gnomAD constraint", "step2-myvariant": "MyVariant / dbNSFP",
         "step2-conservation": "Ensembl conservation", "grok-predictor": "Grok predictor read",
         "grok-mech-research": "Grok Live Search (mechanism)", "grok-gate": "Grok mechanism gate",
         "step4-diopt": "Ortholog lookup (DIOPT/Ensembl)", "step4-impc": "IMPC knockout", "step4-monarch": "Monarch similarity",
         "grok-crossspecies": "Grok cross-species"}
stats = []
for key, label in names.items():
    v = sorted(s["ms"] / 1000 for r in live for s in r["stages"] if s["stage"] == key)
    if v:
        stats.append((label, median(v), v[min(len(v) - 1, int(0.95 * len(v)))], len(v)))
stats.sort(key=lambda s: s[1])
fig, ax = plt.subplots(figsize=(4.3, 2.6))
for i, (label, p50, p95, n) in enumerate(stats):
    ax.plot([p50, p95], [i, i], color=BLUE, linewidth=1.4, alpha=0.6)
    ax.scatter(p50, i, s=22, color=BLUE, zorder=3)
    ax.scatter(p95, i, s=22, color=ORANGE, zorder=3)
    ax.text(p95 + 0.6, i, f"{p50:.1f} / {p95:.1f} s", va="center", fontsize=7.5, color=INK)
ax.set_yticks(range(len(stats)), [s[0] for s in stats], fontsize=8)
ax.set_xlabel(f"Live stage latency, p50 (blue) → p95 (orange), {len(live)} real jobs")
ax.set_xlim(0, max(s[2] for s in stats) * 1.35)
ax.grid(axis="y", visible=False)
save(fig, "live_stages.png")
print("charts written to", OUT)
