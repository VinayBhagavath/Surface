import { z } from "zod";
import { afterEach, expect, it, vi } from "vitest";
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create } };
  },
}));
import { callGrokJSON } from "./client";
afterEach(() => {
  create.mockReset();
  vi.unstubAllEnvs();
});
const response = (content: string) => ({ choices: [{ message: { content } }] });
it("repairs one malformed answer, then validates the value", async () => {
  vi.stubEnv("XAI_API_KEY", "test");
  create.mockResolvedValueOnce(response("malformed")).mockResolvedValueOnce(response('{"gate":0.5}'));
  await expect(callGrokJSON("test", "test", z.object({ gate: z.number() }))).resolves.toEqual({ gate: 0.5 });
  expect(create).toHaveBeenCalledTimes(2);
});
it("fails explicitly after two invalid responses", async () => {
  vi.stubEnv("XAI_API_KEY", "test");
  create.mockResolvedValue(response('{"gate":"private-string"}'));
  await expect(callGrokJSON("test", "test", z.object({ gate: z.number() }))).rejects.toThrow(
    /^Grok JSON \(json\) did not validate after retry$/,
  );
  expect(create).toHaveBeenCalledTimes(2);
});
