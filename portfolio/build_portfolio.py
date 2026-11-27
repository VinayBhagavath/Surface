"""Regenerate the four-page PDF from the captured evidence (ReportLab, Pillow)."""
from pathlib import Path
import json
from statistics import mean, median
from xml.sax.saxutils import escape
from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent
E = ROOT / "evidence"
W, H = 960, 600
c = Canvas(str(ROOT / "Surface_Portfolio.pdf"), pagesize=(W, H), pageCompression=1)
c.setTitle("Surface | Variant evidence and distributed execution")
c.setAuthor("Surface project | Vinay Bhagavath")
ink, sub, teal, pale, paper = "#122C34", "#405A62", "#007365", "#E1F2EC", "#FAFBF8"
line, gold, ochre = "#C5D6D3", "#F8EACB", "#865719"


def fill(color):
    c.setFillColor(HexColor(color))


def box(x, y, w, h, color, stroke=None):
    fill(color)
    if stroke:
        c.setStrokeColor(HexColor(stroke))
    c.rect(x, H-y-h, w, h, fill=1, stroke=bool(stroke))


def txt(x, y, s, size=15, font="Helvetica", color=ink):
    c.setFont(font, size)
    fill(color)
    c.drawString(x, H-y-size, s)


def body(x, y, w, s, size=15, leading=20, color=sub):
    style = ParagraphStyle("text", fontName="Helvetica", fontSize=size, leading=leading,
                           textColor=HexColor(color), spaceBefore=0, spaceAfter=0)
    para = Paragraph(escape(s), style)
    _, height = para.wrap(w, H)
    para.drawOn(c, x, H-y-height)
    return y + height


def rule(x, y, length, color=line):
    box(x, y, length, 1, color)


def label(x, y, s):
    txt(x, y, s.upper(), 11, "Helvetica-Bold", teal)


def page(n, section, title, source):
    box(0, 0, W, H, paper)
    box(0, 0, W, 6, teal)
    label(36, 22, "Surface   /   " + section)
    txt(36, 48, title, 32, "Helvetica-Bold")
    rule(36, 96, 888)
    rule(36, 560, 888)
    txt(36, 571, source, 10, color=sub)
    txt(895, 569, f"{n} / 4", 12, "Helvetica-Bold", teal)


def card(x, y, w, h, title, description):
    box(x, y, w, h, "#FFFFFF", line)
    txt(x+13, y+10, title, 16, "Helvetica-Bold")
    body(x+13, y+35, w-26, description, 13, 17)


def arrow(x, y):
    c.setStrokeColor(HexColor(teal))
    c.setLineWidth(1.5)
    c.line(x, H-y, x+16, H-y)
    c.line(x+11, H-y+4, x+16, H-y)
    c.line(x+11, H-y-4, x+16, H-y)


def read(name):
    return json.loads((E / name).read_text())


def rows(name):
    return [json.loads(s) for s in (E/name).read_text().splitlines() if s]


browser = read("browser-run.json")
metrics = read("browser-metrics.json")
pipeline = browser["output"]["evidenceCard"]["pipeline"]
e2e = next(m["EndToEndMs"] for m in metrics if "EndToEndMs" in m)/1000
matrix = rows("matrix.jsonl")
full = rows("full.jsonl") if (E/"full.jsonl").exists() else []
series = full if len(full) == 16 else matrix
scope = "full research path" if series is full else "unresolved-allele exit"
watch = read("watch-scan.json")
scan = {v: median(x["ms"] for x in watch["trials"] if x["label"] == v) for v in ("v1","v2")}
crash = rows("full-crash.jsonl")[0]


def sample(replicas, cap, traffic="burst", rate=0):
    return [r for r in series if (r["replicas"], r["concurrency"], r["traffic"], r["rate"])
            == (replicas, cap, traffic, rate)]


page(1, "Scientific case", "When variant evidence disagrees",
     "Vinay Bhagavath   |   ClinVar VCV001404542.11   |   Harvey et al., Circulation, PMID 42899351   |   27 November 2026")
body(36, 111, 429, "A variant of uncertain significance leaves a practical question open. Does the evidence connect this DNA change to disease? Surface collects the findings in one reviewable brief.", 17, 23, ink)
label(36, 215, "KCNQ1   /   Long-QT syndrome")
txt(36, 235, "c.581C>T  ·  p.Ala194Val", 22, "Helvetica-Bold")
body(36, 271, 421, "Two predictors pointed in different directions. AlphaMissense scored 0.25 and REVEL scored 0.68. The mouse query returned no significant knockout phenotype.", 15, 21)
body(36, 349, 419, "The browser run assigned low research confidence. ClinVar lists this allele as uncertain. Expert review and independent functional evidence are still needed.", 15, 21)
box(486, 112, 438, 316, "#EAF2EF", line)
# Crop the real rendered brief to its summary and codon panel.
im = Image.open(E/"brief.png").convert("RGB").crop((284, 95, 1444, 870))
c.drawImage(ImageReader(im), 494, H-119-282, width=422, height=282)
txt(498, 406, f"Doctor Brief excerpt   /   {e2e:.1f} s live run", 12, "Helvetica", sub)
rule(36, 444, 888)
label(36, 463, "Original team project")
body(36, 484, 425, "My commits added the research engine, literature search and later voice and result-view work. The team delivered the upload-to-brief application.", 14, 19)
label(488, 463, "Portfolio extension")
body(488, 484, 425, "Codex-assisted work verified allele identity, repaired concurrent writes and tested crash recovery under load. LDLR p.Phe32Ser now has conflicting ClinVar classifications.", 14, 19)
c.showPage()

page(2, "Architecture", "How a run survives a worker restart",
     "Baseline b4ab8f1   |   Next.js 16.2.9   |   Local Docker validation   |   AWS deployment prepared")
label(36,112,"Request and persistence")
for x, title, desc in [(36,"Browser","Upload VCF. Select an allele and clinical context."),
                       (265,"Next.js replicas","Bind a stable run ID. Acknowledge after Inngest accepts."),
                       (494,"Inngest + worker","Checkpoint steps. Resume execution on an available replica."),
                       (723,"Shared Redis","Commit the brief, snapshot and Watcher together.")]:
    card(x,138,201,91,title,desc)
for x in (242,471,700):
    arrow(x,182)
box(36,246,888,89,ink)
txt(53,258,"Inside the evidence worker",16,"Helvetica-Bold","#FFFFFF")
body(53,284,850,"VEP resolves the allele. Human constraint and predictors inform the variant effect. The mechanism gate weights mouse evidence. Literature and deterministic scoring feed the Doctor Brief.",15,20,"#E4F2EF")
label(36,355,"Prepared AWS deployment")
for x, width, name in [(36,108,"HTTPS ALB"), (167,134,"2 Fargate tasks"), (325,115,"Redis REST")]:
    box(x,382,width,32,pale)
    txt(x+10,389,name,13,"Helvetica-Bold",teal)
arrow(146,398)
arrow(304,398)
body(36,433,407,"Tasks pull the same ECR image and read credentials from Secrets Manager. The ALB health check includes a Redis ping.",15,20)
body(36,507,410,"ECS handles rolling releases and replica replacement.",14,18)
label(493,355,"Where the guarantees live")
body(493,377,418,"Inngest can retry an interrupted step. Redis selects one committed report for each run ID. Realtime events update the browser, which can restore the final evidence after reconnecting.",15,21)
body(493,472,418,"Scoring is deterministic for fixed inputs. The model proposed gate values of 0.45 and 0.85 across two live runs. Both results stayed low.",14,19)
c.showPage()

page(3,"Distributed correctness","A Watcher disappeared between two writes",
     "Same-turn regression against the original store and V2   |   Redis integration tests   |   Local Inngest fault injection")
label(36,112,"Before   /   shared JSON array")
label(494,112,"After   /   Redis set and atomic publication")
box(36,137,428,126,"#FBF1DC")
box(494,137,430,126,pale)
for i,s in enumerate(["Worker A reads []    Worker B reads []","A writes [A]","                     B writes [B]","Final index: [B]"]):
    txt(51,147+i*25,s,14,"Courier",ink)
for i,s in enumerate(["SADD index A         SADD index B","Redis serializes both operations.","Final index contains A and B.","Replay of A leaves membership unchanged."]):
    txt(509,147+i*25,s,13,"Courier" if i==0 else "Helvetica",ink)
body(36,278,888,"The row survived the original race, but the scheduler lost the ID it needed to find it. The same stale-read pattern also erased unrelated Watcher field updates.",15,20)
label(36,336,"Requirement")
label(267,336,"Experiment")
label(675,336,"Observed result")
table = [
    ("Keep every registration","Launch 32 registrations in one turn","1 visible before, 32 after"),
    ("Publish one result","Race 12 commits for one run ID","1 winner, 1 Watcher bundle"),
    ("Recover an ambiguous write","Drop the reply after Redis commits","Replay retains original output"),
    ("Resume after termination","Kill and restart the worker during a full run",f"{crash['killToCompletionMs']/1000:.2f} s to visible result"),
    ("Expose terminal failure","Return permanent HTTP 400","Failed state, zero commits"),
]
for i,(a,b,d) in enumerate(table):
    y=359+i*37
    if i%2==0: box(36,y-3,888,34,"#EEF3F0")
    txt(43,y+4,a,13,"Helvetica-Bold")
    txt(267,y+4,b,13)
    txt(675,y+4,d,13,"Helvetica-Bold",teal)
c.showPage()

page(4,"Performance and telemetry","What changed when the queue could run faster",
     "Local Docker + Inngest dev server   |   Two seeds per condition   |   ECS billing and cloud performance remain unmeasured")
body(36,109,882,f"1,600 synthetic jobs completed the {scope}. Each 100-job trial added 10 duplicate submissions. Charts show two-trial means with simulated upstreams.",15,21)
label(36,170,"Burst throughput   /   completed jobs per second")
groups=[(1,5),(2,5),(4,5),(2,12)]
speed=[mean(r["jobsPerSec"] for r in sample(*g)) for g in groups]
for i,((rep,cap),v) in enumerate(zip(groups,speed)):
    y=205+36*i
    txt(36,y,f"{rep} replica{'s' if rep!=1 else ''}, cap {cap}",13)
    box(153,y+3,222*v/max(speed),14,teal if cap==12 else "#78AFA5")
    txt(161+222*v/max(speed),y,f"{v:.1f}",13,"Helvetica-Bold")
label(478,170,"Steady load   /   p95 end-to-end latency")
lat=[mean(r["p95Ms"] for r in sample(2,12,"steady",rate))/1000 for rate in (0,10,20,30)]
for i,(rate,val) in enumerate(zip((0,10,20,30),lat)):
    y=205+i*36
    txt(478,y,f"{rate}% first-call faults",13)
    box(608,y+3,219*val/max(lat),14,"#5991A4")
    txt(616+219*val/max(lat),y,f"{val:.2f} s",13,"Helvetica-Bold")
rule(36,362,888)
label(36,379,"Watcher scan   /   measured optimization")
txt(36,404,f"{scan['v1']:.1f} ms   to   {scan['v2']:.1f} ms",24,"Helvetica-Bold",teal)
body(36,447,407,f"Median scan of {watch['entries']} matching records, nine paired trials. Batched reads replaced one round trip per Watcher. Large watchlists still require pagination.",14,19)
label(478,379,"Reading the telemetry")
q5=mean(r["queueP95Ms"] for r in sample(2,5))/1000
q12=mean(r["queueP95Ms"] for r in sample(2,12))/1000
body(478,405,437,f"At two replicas, raising the cap from 5 to 12 changed burst p95 queue time from {q5:.2f} s to {q12:.2f} s. The live case spent 33.1 s in ortholog lookup and 24.6 s in synthesis.",15,21)
body(478,491,437,"Live upstream quotas and model latency still determine how much concurrency is useful.",14,19)
c.showPage()
c.save()
