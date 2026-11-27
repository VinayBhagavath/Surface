import { expect, it, vi } from "vitest";
import { submit } from "./submit";
import { inngest } from "@/inngest/client";
import { getJobState, transitionJob } from "./store";
vi.mock("@/inngest/client", () => ({ inngest: { send: vi.fn() } }));
it("resends the identical event after ambiguous acceptance and rejects mismatched payloads", async () => {
  const input = { runId: crypto.randomUUID(), variant: "synthetic", clinicalContext: "test" };
  const send = vi.mocked(inngest.send);
  send.mockRejectedValueOnce(new Error("ack lost")).mockResolvedValue({ ids: ["test"] });
  await expect(submit(input)).rejects.toThrow("ack lost");
  await submit(input);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  expect(await getJobState(input.runId)).toBe("pending");
  await transitionJob(input.runId, "active");
  await submit(input);
  await expect(submit({ ...input, variant: "different" })).rejects.toMatchObject({ status: 409 });
  expect(send).toHaveBeenCalledTimes(2);
});
