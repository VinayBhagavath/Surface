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
const captureAnimation = process.env.SURFACE_CAPTURE_ANIMATION === "1";

async function captureDecode(page) {
  const frames = path.join(dir, "animation-frames");
  await mkdir(frames, { recursive: true });
  await page.getByRole("heading", { name: /scanning your sequence|reading the change|sequence decoded/i })
    .waitFor({ timeout: 10000 });
  const until = Date.now() + 4600;
  for (let frame = 0; Date.now() < until; frame++) {
    const name = String(frame).padStart(3, "0");
    await page.screenshot({ path: path.join(frames, name + ".png"), scale: "css", timeout: 5000 });
    await page.waitForTimeout(80);
  }
}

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
    const chooseFile = page.waitForEvent("filechooser");
    await page.getByText("Drop a VCF file here, or click to browse").click();
    await (await chooseFile).setFiles(path.join(directory, "../public/samples/kcnq1_longqt_VUS.vcf"));
    await page.getByRole("combobox").click({ timeout: 90000 });
    await page.getByRole("option", { name: "Long-QT syndrome", exact: true }).click();
    await page.screenshot({ path: path.join(dir, "intake.png") });
    const start = Date.now();
    await page.getByRole("button", { name: "Investigate this variant" }).click();
    await page.waitForURL("**/session/**", { timeout: 90000 });
    if (captureAnimation) await captureDecode(page);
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
        await page.getByRole("row").filter({ hasText: "KCNQ1" })
          .filter({ hasText: "11:g.2570731C>T" }).first().waitFor();
        await page.screenshot({ path: path.join(dir, "watcher.png") });
        return;
      }
      await page.waitForTimeout(1200);
    }
    throw new Error("Capture timed out before completion.");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
