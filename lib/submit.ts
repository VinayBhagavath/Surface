import { createHash } from "node:crypto";
import { inngest } from "@/inngest/client";
import { reserveJob } from "./store";
import { metric, trace } from "./telemetry";
import type { EvidenceRequestedData } from "./types";

export class SubmissionError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function submit(input: EvidenceRequestedData) {
  const { runId, variant, clinicalContext } = input;
  if (
    typeof runId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(runId) ||
    runId === "index" ||
    typeof variant !== "string" ||
    !variant.trim() ||
    variant.length > 500 ||
    typeof clinicalContext !== "string" ||
    !clinicalContext.trim() ||
    clinicalContext.length > 1000
  ) {
    throw new SubmissionError("Invalid run ID, variant or context.", 400);
  }
  return trace(runId, undefined, async () => {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([variant, clinicalContext]))
      .digest("hex");
    const state = await reserveJob(runId, fingerprint);
    if (state === "conflict") throw new SubmissionError("Run ID already bound to a different request.", 409);
    // A lost send acknowledgement must be safe to retry. Inngest deduplicates the stable event ID.
    if (state === "new" || state === "pending") {
      await inngest.send({
        id: `surface-${runId}`,
        name: "vus.evidence.requested",
        data: { runId, variant, clinicalContext },
      });
    }
    metric(state === "new" ? "Submitted" : "DuplicateSubmission");
    return { runId };
  });
}
