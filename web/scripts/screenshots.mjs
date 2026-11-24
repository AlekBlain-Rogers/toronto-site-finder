// Playwright screenshots at phone / tablet / laptop sizes, plus a console-error check.
//   npm run dev   (in another terminal)      then   npm run screenshots -- <phase> [base-url]
// Each scenario opens a fresh page at a URL (state comes from the shareable hash).
// Uses the locally installed Google Chrome (playwright-core; no browser download).
import { chromium } from "playwright-core";
import { mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const phase = process.argv[2] ?? "phase2";
const base = process.argv[3] ?? "http://localhost:5173/toronto-site-finder/";
const out = resolve("..", "outputs", "figures", "ui");
mkdirSync(out, { recursive: true });
export const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);

const devices = [
  { name: "phone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "tablet", viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "laptop", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];
// shortlist #1 (241 Wellington St W) and a displacement-flagged site for the planner view
const SCENARIOS = {
  phase1: [{ name: "default", hash: "" }],
  phase2: [
    { name: "default", hash: "" },
    { name: "selected_2d", hash: "#p=shortlist&sel=5480706&m=2d" },
    { name: "selected_3d", hash: "#p=shortlist&sel=5480706&m=3d" },
    { name: "planner_displacement", hash: "#p=displacement&sel=5448361&m=2d" },
  ],
}[phase] ?? [{ name: "default", hash: "" }];

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const problems = [];
for (const d of devices) {
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch });
  for (const sc of SCENARIOS) {
    const page = await ctx.newPage();
    page.on("console", (m) => { if (m.type() === "error") problems.push(`${d.name}/${sc.name}: console.error: ${m.text()}`); });
    page.on("pageerror", (e) => problems.push(`${d.name}/${sc.name}: page error: ${e.message}`));
    const t0 = Date.now();
    await page.goto(base + sc.hash, { waitUntil: "load" });
    await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });
    const readyMs = Date.now() - t0;
    await page.waitForTimeout(sc.hash.includes("sel=") ? 3200 : 1500);   // fly-to animation + tiles
    const file = resolve(out, `${phase}_${d.name}_${sc.name}.png`);
    await page.screenshot({ path: file });
    console.log(`${d.name.padEnd(6)} ${sc.name.padEnd(22)} ready ${readyMs} ms -> ${file}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(problems.length ? `PROBLEMS:\n${problems.join("\n")}` : "No console errors.");
