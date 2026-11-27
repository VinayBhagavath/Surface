"use client";

// The investigation — fully LIVE, one calm vertical flow:
//   0. an intro "decode" animation that plays the moment the session opens and
//      hands off only once the real change is in (between upload & result)
//   1. the DNA change we found (SequenceViewer, from the live VEP fragment)
//   2. what the agent is THINKING — its live, Grok-written narration, shown as a
//      thought trail and (optionally) spoken aloud in the Grok voice, plus a
//      high-level checklist of the steps it is running
//   3. a plain-language summary written by Grok from the run's real output
//
// Everything is driven by the live Inngest Realtime stream for `runId` and the
// run's real stored output. No fixtures, no demo replay, no deterministic
// fallbacks — if the model/output isn't available, the UI says so honestly.

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  Eye,
  Loader2,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";

import type { EvidenceCard } from "@/lib/types";
import { useEvidenceRun } from "@/lib/useEvidenceRun";
import { parseSequenceContext } from "@/lib/sequence";
import { type PatientSummary } from "@/lib/patient-summary";
import { summarizeForPatient } from "@/app/actions/patient-summary";
import { useAgentVoice } from "@/lib/voice/useAgentVoice";
import { TRACE_STAGES, stageStatuses, type StageStatus } from "@/lib/agent-trace";
import { SequenceViewer } from "@/components/SequenceViewer";
import { SequenceDecodeAnimation } from "@/components/SequenceDecodeAnimation";
import type { ConfidenceLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const CONF_CHIP: Record<ConfidenceLabel, string> = {
  high: "bg-confidence-high-soft text-confidence-high-ink border-confidence-high/40",
  moderate: "bg-confidence-moderate-soft text-confidence-moderate-ink border-confidence-moderate/40",
  low: "bg-confidence-low-soft text-confidence-low-ink border-confidence-low/40",
};

function StageRow({ stage, status }: { stage: (typeof TRACE_STAGES)[number]; status: StageStatus }) {
  return (
    <li className="flex items-center gap-3 py-1.5">
      <span
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors",
          status === "done" && "border-confidence-high/40 bg-confidence-high-soft text-confidence-high-ink",
          status === "active" && "border-primary/40 bg-primary/10 text-primary",
          status === "pending" && "border-border bg-muted text-muted-foreground/50",
        )}
      >
        {status === "done" ? (
          <Check className="size-3.5" />
        ) : status === "active" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <span className="size-1.5 rounded-full bg-current" />
        )}
      </span>
      <span
        className={cn(
          "text-sm transition-colors",
          status === "active" && "font-medium text-foreground",
          status === "done" && "text-foreground/80",
          status === "pending" && "text-muted-foreground/60",
        )}
      >
        {status === "active" ? `${stage.activeLabel}…` : stage.label}
      </span>
    </li>
  );
}

export function SessionView({
  runId,
  variant,
  clinicalContext,
  gene,
}: {
  runId: string;
  variant?: string;
  clinicalContext?: string;
  gene?: string;
}) {
  const live = useEvidenceRun(runId, { source: "live" });

  const [terminal, setTerminal] = React.useState<"completed" | "failed" | null>(null);
  const complete = live.complete || terminal === "completed";
  const [card, setCard] = React.useState<EvidenceCard | null>(null);
  const fragments = card?.fragments ?? live.fragments;
  const pipeline = card?.pipeline ?? live.pipeline;
  const narrations = live.narrations;
  React.useEffect(() => {
    if (!complete) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function restore() {
      try {
        const res = await fetch(`/api/brief/${encodeURIComponent(runId)}`, { signal: abort.signal });
        if (!res.ok) throw new Error("Brief unavailable");
        const { evidenceCard } = await res.json();
        if (!abort.signal.aborted) setCard(evidenceCard);
      } catch {
        if (!abort.signal.aborted) timer = setTimeout(restore, 5000);
      }
    }
    void restore();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [complete, runId]);
  React.useEffect(() => {
    if (complete || terminal) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(runId)}`, { signal: abort.signal });
        if (res.ok) {
          const { state } = await res.json();
          if (state === "completed" || state === "failed") {
            if (!abort.signal.aborted) setTerminal(state);
            return;
          }
        }
      } catch { /* A transient status-read failure is retried below. */ }
      if (!abort.signal.aborted) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [runId, complete, terminal]);

  const statuses = stageStatuses({ fragments, pipeline, complete });

  // DNA view: parsed from the live Ensembl VEP fragment as it streams in.
  const liveVep = fragments.find((f) => f.source === "ensembl_vep");
  const seqCtx = React.useMemo(
    () => (liveVep ? parseSequenceContext(liveVep, gene ?? variant ?? "") : null),
    [liveVep, gene, variant],
  );

  const displayGene = seqCtx?.gene ?? gene ?? "";
  const displayVariant = variant ?? "";

  // Intro "decode" animation: starts immediately when the session opens (so we
  // never flash the half-built result first), and hands off once the real change
  // is in. Bail out early if the run finishes with nothing drawable, or if VEP
  // arrived but this variant can't be drawn (don't block the UI on a stuck scan).
  const [introDone, setIntroDone] = React.useState(false);
  const onIntroDone = React.useCallback(() => setIntroDone(true), []);
  const vepUnDrawable = Boolean(liveVep) && !seqCtx;
  const showIntro = !introDone && !complete && !vepUnDrawable && (Boolean(liveVep) || !fragments.length);

  // ── agent thinking voice (Grok TTS, optional, fails silent) ────────────────
  const {
    enabled: voiceEnabled,
    speaking: voiceSpeaking,
    speakingText: voiceSpeakingText,
    toggle: voiceToggle,
    enqueue: voiceEnqueue,
    playNow: voicePlayNow,
  } = useAgentVoice();

  const spokenIdx = React.useRef(0);
  React.useEffect(() => {
    if (!voiceEnabled) {
      // Don't backlog while muted — start speaking from "now" when switched on.
      spokenIdx.current = narrations.length;
      return;
    }
    if (narrations.length > spokenIdx.current) {
      voiceEnqueue(narrations.slice(spokenIdx.current));
      spokenIdx.current = narrations.length;
    }
  }, [narrations, voiceEnabled, voiceEnqueue]);

  const onToggleVoice = React.useCallback(() => {
    if (voiceEnabled) {
      voiceToggle();
      return;
    }
    voiceToggle();
    // Speak the latest thought right away, tied to this click (unlocks autoplay).
    const latest = narrations[narrations.length - 1];
    if (latest) voicePlayNow(latest);
  }, [voiceEnabled, voiceToggle, voicePlayNow, narrations]);

  // Keep the thought trail scrolled to the newest line.
  const trailRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = trailRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [narrations]);

  // Patient summary: written LIVE by Grok on completion. No fake fallback —
  // failure surfaces an honest retry.
  const [summary, setSummary] = React.useState<PatientSummary | null>(null);
  const [summaryError, setSummaryError] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  const summaryAttempt = React.useRef(0);

  const writeSummary = React.useCallback(() => {
    summaryAttempt.current += 1;
    setSummaryError(false);
    setWriting(true);
    summarizeForPatient({ runId })
      .then((s) => setSummary(s))
      .catch(() => setSummaryError(true))
      .finally(() => setWriting(false));
  }, [runId]);

  const requestedRef = React.useRef(false);
  React.useEffect(() => {
    if (!complete || requestedRef.current) return;
    requestedRef.current = true;
    writeSummary();
  }, [complete, writeSummary]);

  const briefHref = (() => {
    const p = new URLSearchParams({ live: "1" });
    if (variant) p.set("variant", variant);
    if (clinicalContext) p.set("context", clinicalContext);
    if (gene) p.set("gene", gene);
    return `/brief/${runId}?${p.toString()}`;
  })();

  if (terminal === "failed") {
    return <main className="mx-auto max-w-xl p-10"><h1 className="text-2xl">Investigation stopped</h1>
      <p className="my-4">The research run reached its retry or time limit. You can start a new investigation.</p>
      <Link href="/" className="underline">Return to upload</Link></main>;
  }

  return (
    <main className="min-h-screen bg-background">
      {showIntro && <SequenceDecodeAnimation ctx={seqCtx} onDone={onIntroDone} />}

      <header className="sticky top-0 z-10 flex items-center gap-3 border-b bg-card/80 px-4 py-2.5 backdrop-blur sm:px-6">
        <Link
          href="/"
          className="flex size-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Start over"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <span className="font-serif text-base font-semibold text-foreground">Your result</span>
        {displayGene && (
          <span className="font-mono text-xs text-muted-foreground">
            {displayGene} {displayVariant}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {complete ? (
            <>
              <Check className="size-3.5 text-confidence-high-ink" /> Done
            </>
          ) : (
            <>
              <Loader2 className="size-3.5 animate-spin" /> Working…
            </>
          )}
        </span>
      </header>

      <div className="mx-auto w-full max-w-2xl space-y-10 px-5 py-8 sm:py-12">
        {/* 1 — the DNA change */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-semibold text-foreground">The change we found in your DNA</h2>
          {seqCtx ? (
            <SequenceViewer ctx={seqCtx} />
          ) : !complete ? (
            <div className="flex items-center gap-3 rounded-xl border border-dashed bg-card/50 p-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Reading the DNA change in your file…
            </div>
          ) : (
            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
              This variant doesn&rsquo;t map to a single DNA letter change we can draw.
            </p>
          )}
        </section>

        {/* 2 — what the agent is thinking (live narration, spoken in the Grok voice) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-semibold text-foreground">What the agent is thinking</h2>
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceEnabled}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                voiceEnabled
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
              title="Hear the agent explain its thinking in the Grok voice"
            >
              {voiceEnabled ? (
                <AudioLines className={cn("size-3.5", voiceSpeaking && "animate-pulse")} />
              ) : (
                <VolumeX className="size-3.5" />
              )}
              {voiceEnabled ? (voiceSpeaking ? "Speaking…" : "Voice on") : "Hear it think"}
            </button>
          </div>

          {/* live thought trail — the agent's own plain-language commentary */}
          {narrations.length > 0 ? (
            <div
              ref={trailRef}
              className="max-h-52 space-y-2.5 overflow-y-auto rounded-xl border bg-card p-4"
              aria-live="polite"
            >
              {narrations.map((line, i) => {
                const isLatest = i === narrations.length - 1;
                const isSpeaking = voiceSpeaking && voiceSpeakingText === line;
                return (
                  <div key={i} className="group flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => voicePlayNow(line)}
                      aria-label="Play this thought aloud"
                      className={cn(
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border transition-all",
                        isSpeaking
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-transparent text-muted-foreground/50 hover:border-border hover:text-foreground group-hover:text-muted-foreground",
                      )}
                    >
                      {isSpeaking ? (
                        <AudioLines className="size-3.5 animate-pulse" />
                      ) : (
                        <Volume2 className="size-3.5" />
                      )}
                    </button>
                    <p
                      className={cn(
                        "text-pretty text-sm leading-relaxed transition-colors",
                        isLatest ? "text-foreground" : "text-foreground/55",
                      )}
                    >
                      {line}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : complete ? null : (
            <div className="flex items-center gap-3 rounded-xl border border-dashed bg-card/50 p-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Connecting to the live agent…
            </div>
          )}

          {/* high-level checklist of the steps it is running */}
          <ul className="rounded-xl border bg-card px-4 py-2 sm:px-5">
            {TRACE_STAGES.map((stage, i) => (
              <StageRow key={stage.id} stage={stage} status={statuses[i]} />
            ))}
          </ul>

          {fragments.length > 0 && (
            <details className="rounded-xl border bg-card p-4">
              <summary className="cursor-pointer text-sm font-medium">Evidence sources ({fragments.length})</summary>
              <ol className="mt-3 space-y-2 text-sm text-muted-foreground">
                {fragments.map(f => <li key={f.id}>{f.summary}</li>)}
              </ol>
            </details>
          )}
          <p className="px-1 text-[0.7rem] text-muted-foreground">
            The agent narrates each step in plain language; turn on the voice to hear it think aloud.
          </p>
        </section>

        {/* 3 — plain-language summary (written live by Grok) */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-semibold text-foreground">What this means</h2>
          {!complete ? (
            <div className="flex items-center gap-3 rounded-xl border border-dashed bg-card/50 p-5 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Gathering the evidence — your plain-language summary will appear here.
            </div>
          ) : summaryError ? (
            <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
              <p className="text-destructive">
                We couldn&rsquo;t generate your plain-language summary just now. The full evidence is
                still available in the detailed brief.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={writeSummary}
                  disabled={writing}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
                >
                  <RotateCw className={cn("size-3.5", writing && "animate-spin")} /> Try again
                </button>
                <Link href={briefHref} className="text-xs text-primary hover:underline">
                  Open the detailed brief
                </Link>
              </div>
            </div>
          ) : !summary || writing ? (
            <div className="flex items-center gap-3 rounded-xl border border-dashed bg-card/50 p-5 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Writing your summary in plain language…
            </div>
          ) : (
            <div className="seg-in space-y-4 rounded-xl border bg-card p-5">
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide",
                  CONF_CHIP[summary.confidence],
                )}
              >
                {summary.verdict}
              </span>

              <p className="text-pretty text-base font-medium leading-relaxed text-foreground">{summary.headline}</p>

              <div className="space-y-2">
                {summary.body.map((line, i) => (
                  <p key={i} className="text-pretty text-sm leading-relaxed text-foreground/80">
                    {line}
                  </p>
                ))}
                {summary.mouseLine && (
                  <p className="text-pretty text-sm leading-relaxed text-foreground/80">{summary.mouseLine}</p>
                )}
              </div>

              {/* the CRISPR / gene-therapy one-liner */}
              <div className="rounded-lg border-l-[3px] border-primary bg-primary/5 p-3.5">
                <p className="text-pretty text-sm leading-relaxed text-foreground/90">
                  <span className="font-medium">For your treatment plan: </span>
                  {summary.therapyNote}
                </p>
              </div>

              <div className="rounded-lg bg-muted/50 p-3.5">
                <p className="text-pretty text-sm leading-relaxed text-foreground/90">
                  <span className="font-medium">What to do next: </span>
                  {summary.nextStep}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={briefHref}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:opacity-90"
                >
                  See the detailed brief <ArrowRight className="size-4" />
                </Link>
                <Link
                  href="/watch"
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Eye className="size-3.5" /> We&rsquo;ll keep watching for new evidence
                </Link>
              </div>

              <p className="pt-1 font-mono text-[0.6rem] uppercase tracking-wider text-muted-foreground/70">
                Summary written by Grok, grounded in this run&rsquo;s evidence
              </p>
            </div>
          )}

          {/* real research papers this is grounded in (Europe PMC) */}
          {complete && summary && summary.references.length > 0 && (
            <div className="rounded-xl border bg-card/60 p-4">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground">
                <BookOpen className="size-4 text-muted-foreground" />
                Research this is based on
              </div>
              <ul className="space-y-2">
                {summary.references.map((r, i) => (
                  <li key={i} className="text-sm leading-snug">
                    {r.url ? (
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-foreground/90 underline-offset-2 hover:text-primary hover:underline"
                      >
                        {r.title}
                      </a>
                    ) : (
                      <span className="text-foreground/90">{r.title}</span>
                    )}
                    {(r.journal || r.year) && (
                      <span className="text-muted-foreground"> — {[r.journal, r.year].filter(Boolean).join(", ")}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
