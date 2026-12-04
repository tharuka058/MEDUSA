import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const browser = await chromium.launch({ channel: process.env.MEDUSA_E2E_BROWSER || "msedge" });

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await devtools.send("Network.enable");
  await devtools.send("Network.emulateNetworkConditions", {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750, connectionType: "cellular3g",
  });
  async function load(reload = false) {
    const started = performance.now();
    if (reload) await page.reload({ waitUntil: "domcontentloaded" });
    else await page.goto(`${origin}/offline`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Offline workspace" }).waitFor();
    return Math.round(performance.now() - started);
  }
  const cold = await load();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 60_000 });
  const warm = await load(true);
  await context.setOffline(true);
  const offline = await load(true);
  await context.setOffline(false);
  const audits = {};
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    audits[theme] = result.violations.map((row) => ({ rule: row.id, elements: row.nodes.length }));
  }
  const dir = new URL("../dist/", import.meta.url);
  const html = await readFile(new URL("index.html", dir), "utf8");
  const entry = html.match(/<script[^>]*src="\/(assets\/[^"]+\.js)"/)?.[1];
  const bytes = await readFile(new URL(entry, dir));
  const worker = await stat(new URL("sw.js", dir));
  console.log(JSON.stringify({
    browser: browser.version(), viewport: "390x844 touch emulation", throttle: "4x CPU; 150 ms latency; 1.6 Mbps download",
    entry_javascript_bytes: bytes.length, entry_javascript_gzip_bytes: gzipSync(bytes).length, worker_bytes: worker.size,
    cold_heading_ms: cold, warm_heading_ms: warm, disconnected_heading_ms: offline,
    axe_violations: audits,
  }, null, 2));
} finally {
  await browser.close();
}
