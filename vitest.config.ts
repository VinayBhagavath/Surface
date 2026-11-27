import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": root } },
  test: {
    // Unit tests never inherit an account database. Integration runs can only
    // address the disposable Compose fixture on its fixed loopback port.
    env: {
      KV_REST_API_URL: process.env.SURFACE_TEST_REDIS === "1" ? "http://127.0.0.1:18078" : "",
      KV_REST_API_TOKEN: process.env.SURFACE_TEST_REDIS === "1" ? "local-test-only" : "",
      UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "",
      SURFACE_REQUIRE_KV: "",
    },
    include: ["lib/**/*.test.ts"],
    environment: "node",
  },
});
