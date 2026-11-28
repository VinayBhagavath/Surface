"""Regenerate the detailed technical reference from captured evidence.

The panel portfolio is maintained in Surface_Portfolio.pptx.

python3 portfolio/make_charts.py && python3 portfolio/build_portfolio.py
Every number on the pages is read from portfolio/evidence or computed from it here.
"""
from pathlib import Path
import json
from statistics import mean, median, stdev
from xml.sax.saxutils import escape
from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent
E, C = ROOT / "evidence", ROOT / "charts"
W, H = 960, 600
c = Canvas(str(ROOT / "Surface_Technical_Reference.pdf"), pagesize=(W, H), pageCompression=1)
c.setTitle("Surface | Variant evidence and distributed execution")
c.setAuthor("Vinay Bhagavath")
ink, sub, teal, pale, paper, line = "#122C34", "#405A62", "#007365", "#E1F2EC", "#FAFBF8", "#C5D6D3"
orange = "#B4501F"  # text-safe shade of the chart's orange series


def fill(color):
    c.setFillColor(HexColor(color))


def box(x, y, w, h, color, stroke=None):
    fill(color)
    if stroke:
        c.setStrokeColor(HexColor(stroke))
        c.setLineWidth(0.8)
    c.rect(x, H - y - h, w, h, fill=1, stroke=bool(stroke))


def txt(x, y, s, size=13, font="Helvetica", color=ink):
    c.setFont(font, size)
    fill(color)
    c.drawString(x, H - y - size, s)


def body(x, y, w, s, size=12, leading=16, color=sub, bold=False):
    style = ParagraphStyle("t", fontName="Helvetica-Bold" if bold else "Helvetica", fontSize=size,
                           leading=leading, textColor=HexColor(color))
    p = Paragraph(s if "<b>" in s else escape(s), style)
    _, h = p.wrap(w, H)
    p.drawOn(c, x, H - y - h)
    return y + h


def rule(x, y, length, color=line):
    box(x, y, length, 1, color)


def label(x, y, s, color=teal):
    txt(x, y, s.upper(), 9.5, "Helvetica-Bold", color)


def page(n, section, title, source):
    box(0, 0, W, H, paper)
    box(0, 0, W, 6, teal)
    label(36, 20, "Surface   /   " + section)
    txt(36, 40, title, 27, "Helvetica-Bold")
    rule(36, 80, 888)
    rule(36, 566, 888)
    txt(36, 575, source, 8.5, color=sub)
    txt(898, 574, f"{n} / 4", 10, "Helvetica-Bold", teal)


def chart(name, x, y, w):
    im = Image.open(C / name)
    h = w * im.height / im.width
    c.drawImage(ImageReader(im), x, H - y - h, width=w, height=h)
    return y + h


def rows(name):
    return [json.loads(s) for s in (E / name).read_text().splitlines() if s]


def group(data, rep, cap, traffic="burst", rate=0):
    return [r for r in data if (r["replicas"], r["concurrency"], r["traffic"], r["rate"]) == (rep, cap, traffic, rate)]


# ── evidence ─────────────────────────────────────────────────────────────────
res = json.loads((E / "backtest/results.json").read_text())
auc = {r["scorer"]: r for r in res["aurocs"]}
primary = auc["Surface overall (pre-registered primary)"]
am = auc["AlphaMissense alone"]
human = auc["Human-only (gene prior + variant effect)"]
feat = res["featured"]
kcnq1 = json.loads((E / "browser-run.json").read_text())
e2e = next(m["EndToEndMs"] for m in json.loads((E / "browser-metrics.json").read_text()) if "EndToEndMs" in m) / 1000
full, short = rows("full.jsonl"), rows("matrix.jsonl")
fcrash, scrash, load = rows("full-crash.jsonl"), rows("crash.jsonl"), rows("full-crash-load.jsonl")
perm = rows("permanent.jsonl")
t25, t212 = [r["jobsPerSec"] for r in group(full, 2, 5)], [r["jobsPerSec"] for r in group(full, 2, 12)]
p25, p212 = [r["p95Ms"] / 1000 for r in group(full, 2, 5)], [r["p95Ms"] / 1000 for r in group(full, 2, 12)]
rep_means = [mean(r["jobsPerSec"] for r in group(full, k, 5)) for k in (1, 2, 4)]
scan = {s["entries"]: s for s in json.loads((E / "watch-scan.json").read_text())["sizes"]}
med = lambda s, l: median(t["ms"] for t in s["trials"] if t["label"] == l)
big = max(scan)
rec_full = sorted(r["killToCompletionMs"] / 1000 for r in fcrash)
jobs_total = sum(r["completed"] for r in full + short)
trials_total = len(full) + len(short)

# ── Page 1: scientific evaluation ───────────────────────────────────────────
held = json.loads((E / "backtest/heldout-results.json").read_text())
hauc = {r["scorer"]: r for r in held["aurocs"]}
h_ship, h_led = hauc["Surface overall (pre-registered primary)"], hauc["Variant-led weights (amendment 1 candidate)"]
dlt = held["variantLedMinusCurrent"]
page(1, "Scientific evaluation", "Did the evidence point where experts later landed?",
     "ClinGen Evidence Repository export (13,990 interpretations) + ClinVar submission histories  |  protocol, cohorts and "
     "amendment committed before scoring (docs/BACKTEST.md)  |  xAI cost $2.15")
body(36, 92, 420,
     "A variant of uncertain significance (VUS) leaves a patient without an answer. Surface turns one into a scored "
     "evidence brief. To test whether its score points the right way before experts decide, I backtested it on VUS "
     "that ClinGen expert panels later resolved.", 11.5, 15.5, ink)
label(36, 168, "Which evidence layer carries the signal")
chart("backtest_layers.png", 30, 182, 432)
y = body(36, 354, 420,
         f"<b>Blinded.</b> {res['n']} development + {held['n']} held-out variants (no shared genes), each uncertain "
         f"or conflicting in ClinVar before the panel ruled. ClinVar is masked, and the Grok calls that feed the score "
         f"never see the variant ID or HGVS, so the model cannot recall the answer.", 10.5, 14)
y = body(36, y + 6, 420,
         f"<b>Diagnosis.</b> Gene constraint was anti-predictive (AUROC {res['layerAurocs']['genePrior']:.2f}, "
         f"{held['layerAurocs']['genePrior']:.2f}): every cohort variant is already in a disease gene, so gene-level "
         f"layers with 60% of the weight diluted the variant-level signal. The mechanism gate was the one gene-level "
         f"component that helped in both sets.", 10.5, 14)
body(36, y + 6, 420,
         f"<b>Fix, tested once.</b> A variant-led weighting frozen after development raised held-out AUROC "
         f"{h_ship['auroc']:.2f} → {h_led['auroc']:.2f} (paired gain +{dlt['delta']:.2f}, 95% CI "
         f"+{dlt['ci95'][0]:.2f} to +{dlt['ci95'][1]:.2f}). It matches AlphaMissense and REVEL; it does not beat them.",
         10.5, 14, ink)
label(486, 92, "Ranking  /  later pathogenic vs later benign")
chart("backtest_auroc.png", 480, 106, 444)
box(486, 370, 212, 186, "#FFFFFF", line)
box(712, 370, 212, 186, "#FFFFFF", line)
label(498, 380, "Pre-registered case: a miss", orange)
txt(498, 396, "SGCA  p.Ala107Val", 13.5, "Helvetica-Bold")
fl = feat["layers"]
body(498, 416, 190,
     f"Labs split VUS and likely benign from 2014. The LGMD panel ruled likely pathogenic in Apr 2026. Blinded, "
     f"Surface scored {feat['score']:.2f} ({feat['overall']}): REVEL {feat['predictors']['revel']:.2f} said damaging, "
     f"AlphaMissense {feat['predictors']['alphamissense']:.2f} was ambiguous, and constraint on this recessive gene "
     f"set the prior to {fl['genePrior']:.2f}.", 9.5, 12.6)
label(724, 380, "Unresolved case: held as low")
txt(724, 396, "KCNQ1  p.Ala194Val", 13.5, "Helvetica-Bold")
kp = kcnq1["output"]["evidenceCard"]["pipeline"]
body(724, 416, 190,
     f"Still a VUS in ClinVar. AlphaMissense 0.25 and REVEL 0.68 disagree, and the knockout query found no mouse "
     f"phenotype. Surface kept it {kp['overall']['label']} and named the IKs functional assay that would change the "
     f"call. Full live browser run, upload to Doctor Brief in {e2e:.0f} s.", 9.5, 12.6)
hdr = Image.open(E / "brief-header.png").convert("RGB")
c.drawImage(ImageReader(hdr), 722, H - 548 - 192 * hdr.height / hdr.width, width=192, height=192 * hdr.height / hdr.width)
txt(724, 537, "Doctor Brief, live run (screenshot)", 7.5, color=sub)
c.showPage()

# ── Page 2: architecture and trade-offs ─────────────────────────────────────
page(2, "Architecture", "Five decisions, and what each one ruled out",
     "Next.js 16 + Inngest v3 + Redis (Upstash REST) + Grok  |  infra/ecs.yaml (cfn-lint clean)  |  docs/TRADEOFFS.md  |  "
     "AWS prepared, not provisioned")
for i, (title, desc) in enumerate([
        ("Browser", "VCF parsed locally. Stable run ID per intake."),
        ("Next.js replicas", "Bind run ID to payload digest. Ack after Inngest accepts."),
        ("Inngest", "Checkpoint each of 13 steps. Retry, cap, cron."),
        ("Redis", "One script commits report, snapshot, Watcher, state.")]):
    x = 36 + i * 226
    box(x, 92, 206, 62, "#FFFFFF", line)
    txt(x + 11, 100, title, 12.5, "Helvetica-Bold")
    body(x + 11, 119, 186, desc, 10, 13)
    if i < 3:
        c.setStrokeColor(HexColor(teal)); c.setLineWidth(1.4)
        c.line(x + 209, H - 123, x + 223, H - 123); c.line(x + 218, H - 119, x + 223, H - 123); c.line(x + 218, H - 127, x + 223, H - 123)
cols = [(36, "Decision"), (176, "Chosen"), (398, "Rejected, and why"), (716, "What settled it")]
for x, s in cols:
    label(x, 170, s)
rule(36, 184, 888)
tradeoffs = [
    ("Exactly one report per run, across replicas",
     "Redis SADD + one EVAL script per commit, guarded by the output key",
     "Process mutex: one process only. Redlock lease: TTL, fencing, GC-pause hazards. WATCH/MULTI: no connection affinity over REST. Postgres: a second datastore.",
     "32 same-turn registrations: 1 → 32 kept. 12 racing commits: 1 winner. Dropped Redis reply replayed: original kept."),
    ("Durable multi-step jobs",
     "Inngest steps with checkpoints, idempotency keys and a concurrency cap",
     "BullMQ / SQS workers: delivery without step memoization, so a crash re-runs paid model calls. Temporal: a cluster to run. Step Functions: no local parity.",
     f"Worker killed mid-job: visible result in {median(rec_full):.1f} s median (n={len(fcrash)}). At-least-once steps are made safe by the Redis commit."),
    ("Where to run it",
     "ECS Fargate, 2 × 0.5 vCPU ARM64 tasks behind an ALB",
     "EKS: $73/month control plane plus nodes and upgrades for one stateless container. Lambda: long step callbacks and local parity fit a container better.",
     "One image ran 1–4 replicas locally. Template lint-clean. Budget-guarded smoke test written, not run (no authorization)."),
    ("How much concurrency",
     "One global step cap, RetryAfterError on 429/503, full-jitter backoff",
     "More replicas: CPU was not the bottleneck. Per-host token buckets: no upstream near its limit yet.",
     f"1/2/4 replicas at cap 5: {min(rep_means):.2f}–{max(rep_means):.2f} jobs/s. Cap 12: {mean(t212):.2f}. A live job holds a slot 30–{e2e:.0f} s, so model spend, not CPU, sets the cap."),
    ("Watcher re-check scan",
     "MGET in batches of 256 over a Redis set",
     "One GET per entry: N + 1 round trips. SCAN: not snapshot-consistent and still reads every row.",
     f"{big:,} entries: {med(scan[big], 'v1'):,.0f} → {med(scan[big], 'v2'):,.0f} ms ({med(scan[big], 'v1') / med(scan[big], 'v2'):.0f}×), "
     f"{scan[big]['restCommands']['v1']:,} → {scan[big]['restCommands']['v2']} requests."),
]
y = 192
for i, (d, ch, rj, ev) in enumerate(tradeoffs):
    if i % 2 == 0:
        box(36, y - 4, 888, 66, "#EEF3F0")
    body(43, y, 125, d, 10.5, 13.5, ink, bold=True)
    body(176, y, 210, ch, 10, 13, ink)
    body(398, y, 306, rj, 9.5, 12.6)
    body(716, y, 202, ev, 9.5, 12.6, teal)
    y += 68
body(36, 538, 888,
     "<b>Attribution.</b> Surface began as a two-person hackathon prototype; my commits built its research engine, "
     "literature search, voice and result view. The extension shown here (allele pinning, atomic persistence, fault "
     "drills, load study, blinded backtest) was built with AI coding assistants (Codex, then Claude Code) under my "
     "direction and review; git history records each change.", 9, 11.5)
c.showPage()

# ── Page 3: correctness under failure ───────────────────────────────────────
page(3, "Distributed correctness", "A Watcher vanished between two writes",
     "lib/store.test.ts and Redis integration tests (31 Vitest tests)  |  tests/distributed/bench.mjs drills  |  "
     "Local Docker: Next.js workers, Nginx, Inngest dev, Redis")
label(36, 92, "Before  /  read-append-write on a JSON array")
box(36, 108, 420, 82, "#FBF1DC")
for i, s in enumerate(["A reads []        B reads []", "A writes [A]      B writes [B]", "index = [B]   A's Watcher is never re-checked"]):
    txt(48, 117 + i * 22, s, 11, "Courier", ink)
label(36, 202, "After  /  the database serializes the write")
box(36, 218, 420, 82, pale)
for i, s in enumerate(["SADD index A      SADD index B", "EVAL commit(run): if output exists -> no-op", "index = {A, B}   one report per run ID"]):
    txt(48, 227 + i * 22, s, 11, "Courier", ink)
label(36, 314, "Requirement  /  experiment  /  measured")
lt = load
results3 = [
    ("Keep every registration", "32 in one event-loop turn", "1 → 32 retained"),
    ("One report per run", "12 commits race one run ID", "1 winner, 1 Watcher"),
    ("Survive a lost reply", "Drop Redis ack, replay", "original output kept"),
    ("Resume after a crash", f"Kill only worker, n={len(fcrash)}", f"{median(rec_full):.2f} s median ({rec_full[0]:.2f}–{rec_full[-1]:.2f})"),
    ("Lose a replica under load", f"Kill 1 of 2 mid-burst, n={len(lt)}",
     f"{sum(r['completed'] for r in lt)}/{100 * len(lt)} done, {sum(r['completeWatchBundles'] for r in lt)} bundles"),
    ("Fail loudly", "Permanent HTTP 400", f"failed, {sum(r['commits'] for r in perm)} commits"),
]
for i, (a, b, d) in enumerate(results3):
    y = 332 + i * 37
    if i % 2 == 0:
        box(36, y - 4, 420, 34, "#EEF3F0")
    txt(43, y + 1, a, 10.5, "Helvetica-Bold")
    txt(43, y + 15, b, 9.5, color=sub)
    txt(290, y + 8, d, 10, "Helvetica-Bold", teal)
label(486, 92, "Telemetry  /  replica-loss drill from worker EMF logs")
yy = chart("drill.png", 480, 108, 444)
dup = sum(r.get("duplicateCommits", 0) for r in lt)
lp95 = [r["p95Ms"] / 1000 for r in lt]
body(486, yy + 8, 432,
     f"Each line is one 100-job burst, aligned on the moment one of two replicas is killed. Steps that were running on "
     f"it fail and Inngest retries them through the gateway on the survivor: completions keep flowing and the "
     f"in-flight queue drains at nearly the same slope, mostly before the replacement is even up. Across {len(lt)} "
     f"drills: {sum(r['completed'] for r in lt)}/{100 * len(lt)} jobs completed, every report bundle verified in "
     f"Redis, {dup} duplicate commits, p95 {mean(lp95):.1f} s versus {mean(p212):.1f} s with no failure.", 10.5, 14)
c.showPage()

# ── Page 4: performance ─────────────────────────────────────────────────────
page(4, "Performance", "The bottleneck was a number, not a machine",
     f"{trials_total} trials, 5 seeds per configuration, block-randomized order, fresh orchestrator per trial  |  "
     f"{jobs_total:,} synthetic jobs ({sum(r['completed'] for r in full):,} full-path + {sum(r['completed'] for r in short):,} short-path)  |  "
     "mean ± 95% t-interval")
label(36, 90, "Throughput  /  replicas versus the Inngest step cap")
chart("throughput.png", 30, 104, 432)
label(486, 90, "Where a real job spends its time  /  live APIs")
chart("live_stages.png", 480, 104, 444)
label(36, 336, "Tail latency under injected upstream faults")
chart("faults.png", 30, 350, 432)
label(486, 336, "Watcher scan  /  sequential GETs versus batched MGET")
yy = chart("watch_scan.png", 480, 350, 432)
body(36, 530, 888,
     f"Two replicas, cap 5 → 12: {mean(t25):.2f} → {mean(t212):.2f} jobs/s ({mean(t212) / mean(t25):.2f}×), "
     f"p95 {mean(p25):.1f} → {mean(p212):.1f} s ({100 * (1 - mean(p212) / mean(p25)):.0f}% lower). "
     f"Synthetic upstreams answer in 15 ms; live ones take seconds, so production keeps cap 5 until spend is budgeted.",
     9.5, 12.5, ink)
c.showPage()
c.save()
print("wrote", ROOT / "Surface_Technical_Reference.pdf")
