// Playwright screenshots at phone / tablet / laptop sizes, plus a console-error check.
//   npm run dev   (in another terminal)      then   npm run screenshots -- [phase] [url]
// Uses the locally installed Google Chrome (playwright-core; no browser download).
import { chromium } from "playwright-core";
import { mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const phase = process.argv[2] ?? "phase1";
const url = process.argv[3] ?? "http://localhost:5173/toronto-site-finder/";
const out = resolve("..", "outputs", "figures", "ui");
mkdirSync(out, { recursive: true });

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);

const devices = [
  { name: "phone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "tablet", viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "laptop", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];
const steps = (process.env.SHOT_STEPS ?? "default,2d,3d").split(",");

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const problems = [];
for (const d of devices) {
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor,
                                         isMobile: d.isMobile, hasTouch: d.hasTouch });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${d.name}: console.error: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`${d.name}: page error: ${e.message}`));
  const t0 = Date.now();
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });
  const readyMs = Date.now() - t0;
  for (const step of steps) {
    if (step !== "default") {
      await page.getByRole("radio", { name: step.toUpperCase() }).click();
      await page.waitForTimeout(1800);           // ease animation + tile/extrusion render
    } else {
      await page.waitForTimeout(1500);
    }
    const file = resolve(out, `${phase}_${d.name}_${step}.png`);
    await page.screenshot({ path: file });
    console.log(`${d.name.padEnd(6)} ${step.padEnd(7)} ready in ${readyMs} ms -> ${file}`);
  }
  await ctx.close();
}
await browser.close();
console.log(problems.length ? `PROBLEMS:\n${problems.join("\n")}` : "No console errors.");
