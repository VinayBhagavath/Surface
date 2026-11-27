import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { fixture } from "./full-responses.mjs";
const seen = new Set();
http
  .createServer(async (req, res) => {
    const path = new URL(req.url, "http://local").pathname;
    if (!path.startsWith("/vep/")) {
      try {
        await sleep(15);
        const body = await fixture(req, path);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      } catch {
        res.writeHead(400);
        res.end("{}");
      }
      return;
    }
    const id = path.split("/").at(-1);
    // Numeric suffix encodes failure percentage, seeded ordering, job ordinal.
    const rate = Number(id.slice(-8, -6));
    const seed = Number(id.slice(-6, -3));
    const ordinal = Number(id.slice(-3));
    const first = !seen.has(id);
    seen.add(id);
    if (rate === 99)
      await sleep(3000); // deterministic crash window
    else await sleep(15);
    if (rate === 98) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end("{}");
      return;
    }
    const fail = first && (ordinal * 37 + seed) % 100 < rate;
    res.writeHead(fail ? (ordinal % 2 ? 429 : 500) : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(fail ? {} : id.startsWith("rs8") ? await fixture(req, path) : []));
  })
  .listen(8081);
