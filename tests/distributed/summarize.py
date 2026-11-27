"""Summarize benchmark trial files into the tables in docs/PERFORMANCE.md.

python3 -I tests/distributed/summarize.py portfolio/evidence
Each cell is the mean of per-trial statistics, ± the 95% t-interval half-width across trials.
"""
import json, sys
from pathlib import Path
from statistics import mean, median, stdev

T = {2: 12.706, 3: 4.303, 4: 3.182, 5: 2.776, 6: 2.571}
E = Path(sys.argv[1] if len(sys.argv) > 1 else "portfolio/evidence")


def rows(name):
    p = E / name
    return [json.loads(s) for s in p.read_text().splitlines() if s] if p.exists() else []


def fmt(vals, scale=1.0, digits=2):
    v = [x / scale for x in vals if x is not None]
    if not v:
        return "n/a"
    half = T.get(len(v), 2.0) * stdev(v) / len(v) ** 0.5 if len(v) > 1 else 0
    return f"{mean(v):.{digits}f} ± {half:.{digits}f}"


def table(name, title):
    data = rows(name)
    if not data:
        return ""
    keys = []
    for r in data:
        k = (r["replicas"], r["concurrency"], r["traffic"], r["rate"])
        if k not in keys:
            keys.append(k)
    keys.sort(key=lambda k: (k[2] != "burst", k[1], k[0], k[3]))
    out = [f"### {title}", "",
           f"{len(data)} trials, {sum(r['completed'] for r in data):,} completed jobs, "
           f"{sum(r['duplicateSubmissions'] for r in data)} duplicate submissions, "
           f"{sum(r['retries'] for r in data)} connector retries, "
           f"{sum(r.get('duplicateCommits', 0) for r in data)} duplicate commits.", "",
           "| Replicas | Cap | Traffic | Faults | n | Jobs/s | Queue p95 (s) | Job p50 (s) | Job p95 (s) | Job p99 (s) | Worker CPU (%) | Peak memory (MiB) |",
           "|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for k in keys:
        g = [r for r in data if (r["replicas"], r["concurrency"], r["traffic"], r["rate"]) == k]
        out.append(
            f"| {k[0]} | {k[1]} | {k[2]} | {k[3]}% | {len(g)} | {fmt([r['jobsPerSec'] for r in g])} | "
            f"{fmt([r['queueP95Ms'] for r in g], 1000)} | {fmt([r['p50Ms'] for r in g], 1000)} | "
            f"{fmt([r['p95Ms'] for r in g], 1000)} | {fmt([r['p99Ms'] for r in g], 1000)} | "
            f"{fmt([r['meanCpuPercent'] for r in g], 1, 1)} | {fmt([r['peakSampledMiB'] for r in g], 1, 0)} |")
    return "\n".join(out) + "\n"


def drills():
    out = ["### Fault drills", "", "| Drill | n | Jobs per trial | Completed | Result |", "|---|---:|---:|---:|---|"]
    for name, label in [("crash.jsonl", "Kill the only worker during the short path"),
                        ("full-crash.jsonl", "Kill the only worker during the full path")]:
        d = rows(name)
        if d:
            rec = sorted(r["killToCompletionMs"] / 1000 for r in d)
            out.append(f"| {label} | {len(d)} | 1 | {sum(r['completed'] for r in d)}/{len(d)} | "
                       f"kill → visible result median {median(rec):.2f} s (range {rec[0]:.2f}–{rec[-1]:.2f}), "
                       f"{sum(r['commits'] for r in d)} commits |")
    d = rows("full-crash-load.jsonl")
    if d:
        out.append(f"| Kill 1 of 2 replicas after 30 completions, replacement 10 s later | {len(d)} | 100 | "
                   f"{sum(r['completed'] for r in d)}/{100 * len(d)} | "
                   f"{sum(r['completeWatchBundles'] for r in d)} complete report bundles, "
                   f"{sum(r.get('duplicateCommits', 0) for r in d)} duplicate commits, "
                   f"p95 {fmt([r['p95Ms'] for r in d], 1000)} s, {fmt([r['jobsPerSec'] for r in d])} jobs/s |")
    d = rows("permanent.jsonl")
    if d:
        out.append(f"| Permanent HTTP 400 at VEP | {len(d)} | 1 | 0/{len(d)} | failed state, "
                   f"{sum(r['commits'] for r in d)} commits, {sum(r['retries'] for r in d)} retries |")
    return "\n".join(out) + "\n"


print(table("full.jsonl", "Full research path"))
print(table("matrix.jsonl", "Unresolved-allele exit (short path)"))
print(drills())
