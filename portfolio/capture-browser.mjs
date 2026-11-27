// Optional live capture. Run against a dedicated local Next + Inngest stack.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const directory = path.dirname(fileURLToPath(import.meta.url));
const base = new URL(process.env.SURFACE_CAPTURE_URL || "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("Use a dedicated localhost app.");
const dir = process.argv[2] || path.join(directory, "../tmp/browser-case");

async function main() {
  await mkdir(dir, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1152, height: 820 }, deviceScaleFactor: 1.5 });
    const events = [];
    page.on("websocket", ws => ws.on("framereceived", ({ payload }) => {
      try {
        const message = JSON.parse(payload);
        if (message.data?.type) events.push(message.data);
      } catch { /* Control frames may be binary. */ }
    }));
    await page.goto(base.href);
    await page.locator("input[type=file]").setInputFiles(path.join(directory, "../public/samples/kcnq1_longqt_VUS.vcf"));
    await page.getByRole("combobox").click({ timeout: 90000 });
    await page.getByRole("option", { name: "Long-QT syndrome", exact: true }).click();
    await page.screenshot({ path: path.join(dir, "intake.png") });
    const start = Date.now();
    await page.getByRole("button", { name: "Investigate this variant" }).click();
    await page.waitForURL("**/session/**");
    const runId = new URL(page.url()).pathname.split("/").at(-1);
    while (Date.now() - start < 600000) {
      const { state } = await page.request.get(new URL("/api/jobs/" + runId, base).href).then(r => r.json());
      if (state === "failed") throw new Error("Run reached terminal failure.");
      if (state === "completed") {
        const durationMs = Date.now() - start;
        const output = await page.request.get(new URL("/api/brief/" + runId, base).href).then(r => r.json());
        await page.getByText(/^Evidence sources \(/).click();
        await page.locator("main details").screenshot({ path: path.join(dir, "trajectory.png") });
        await writeFile(path.join(dir, "browser-run.json"), JSON.stringify({ runId, durationMs, output, events }, null, 2));
        await page.goto(new URL("/brief/" + runId, base).href);
        await page.locator("article").waitFor();
        await page.screenshot({ path: path.join(dir, "brief.png"), fullPage: true });
        await page.goto(new URL("/watch", base).href);
        await page.locator(`a[href*="${runId}"]`).first().waitFor();
        return;
      }
      await page.waitForTimeout(1200);
    }
    throw new Error("Capture timed out before completion.");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
