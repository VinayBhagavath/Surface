import { NonRetriableError, RetryAfterError } from "inngest";
import { inngest } from "./client";
import { vusRunChannel } from "./channels";
import { runEvidencePipeline, type StepRunner } from "@/lib/pipeline/run-evidence-pipeline";
import { sweepJobs, transitionJob } from "@/lib/store";
import { metric, trace } from "@/lib/telemetry";
import { HttpError } from "@/lib/http";

const concurrency = Number(process.env.SURFACE_CONCURRENCY ?? 5);
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error("Invalid SURFACE_CONCURRENCY");

export const evidencePipeline = inngest.createFunction(
  { id: "evidence-pipeline", name: "VUS Evidence Pipeline", retries: 3, concurrency,
    idempotency: "event.data.runId", timeouts: { finish: "90m" },
    onFailure: async ({ event }) => {
      const id = event.data.event.data.runId;
      await trace(id, undefined, async () => {
        if (await transitionJob(id, "failed") === "failed") metric("Failed");
      });
    },
  },
  { event: "vus.evidence.requested" },
  async ({ event, step, publish }) => {
    const { runId } = event.data;
    const state = await step.run("activate", () => trace(runId, undefined, async () => {
      const state = await transitionJob(runId, "active");
      if (state === "active" && event.ts) metric("QueueMs", Date.now() - event.ts);
      return state;
    }));
    if (state !== "active") return { runId, state };
    const runStep = ((name: string, fn: () => Promise<unknown>) => step.run(name,
      () => trace(runId, name, async () => {
        const start = Date.now();
        try { return await fn(); }
        catch (err) {
          if (err instanceof HttpError && [429, 503].includes(err.status) && err.retryAfterMs > 0) {
            throw new RetryAfterError("Upstream requested a delay", new Date(Date.now() + err.retryAfterMs));
          }
          if (err instanceof HttpError && err.status < 500 && ![408, 429].includes(err.status)) {
            throw new NonRetriableError(`Upstream HTTP ${err.status}`);
          }
          throw err;
        } finally { metric("StageMs", Date.now() - start); }
      }))) as StepRunner;
    await runEvidencePipeline(event.data, { runStep, publish: async (key, ev) => {
      await step.run(`publish:${key}`, async () => {
        await publish(vusRunChannel(runId).events(ev));
        return null;
      });
    } });
    await step.run("completion-metrics", () => trace(runId, undefined, () => {
      if (event.ts) metric("EndToEndMs", Date.now() - event.ts);
      return null;
    }));
    return { runId, state: "completed" };
  },
);

export const jobSweep = inngest.createFunction({ id: "job-deadlines", concurrency: 1 },
  { cron: "*/5 * * * *" }, async () => {
    const [expired, pending, active] = await sweepJobs();
    metric("Pending", pending);
    metric("Active", active);
    if (expired) metric("Expired", expired);
  });
