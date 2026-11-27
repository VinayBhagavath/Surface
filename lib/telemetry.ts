import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

const context = new AsyncLocalStorage<{ job: string; stage?: string }>();
export function trace<T>(id: string, stage: string | undefined, fn: () => T) {
  return context.run({ job: createHash("sha256").update(id).digest("hex").slice(0, 24), stage }, fn);
}
type Metric =
  | "Submitted"
  | "DuplicateSubmission"
  | "Committed"
  | "DuplicateCommit"
  | "Failed"
  | "StageMs"
  | "EndToEndMs"
  | "QueueMs"
  | "ApiFailure"
  | "ApiRetry"
  | "ApiTimeout"
  | "Pending"
  | "Active"
  | "Expired";
export function metric(name: Metric, value = 1) {
  const scope = context.getStore();
  const stage = name === "StageMs" ? scope?.stage : undefined;
  console.log(
    JSON.stringify({
      _aws: {
        Timestamp: Date.now(),
        CloudWatchMetrics: [
          {
            Namespace: "Surface",
            Dimensions: [stage ? ["Stage"] : []],
            Metrics: [{ Name: name, Unit: name.endsWith("Ms") ? "Milliseconds" : "Count" }],
          },
        ],
      },
      job: scope?.job,
      Stage: stage,
      [name]: value,
    }),
  );
}
