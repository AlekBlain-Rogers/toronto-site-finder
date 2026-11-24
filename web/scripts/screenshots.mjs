// Playwright screenshots at phone / tablet / laptop sizes, plus a console-error check.
//   npm run dev   (in another terminal)      then   npm run screenshots -- <phase> [base-url]
// Each scenario opens a fresh page at a URL (state comes from the shareable hash) and can run UI actions.
// Uses the locally installed Google Chrome (playwright-core; no browser download).
import { chromium } from "playwright-core";
import { mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const phase = process.argv[2] ?? "phase3";
const base = process.argv[3] ?? "http://localhost:5173/toronto-site-finder/";
const only = process.env.ONLY?.split(",");
const out = resolve("..", "outputs", "figures", "ui");
mkdirSync(out, { recursive: true });
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);

const devices = [
  { name: "phone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "tablet", viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "laptop", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];
const wide = (d) => d.name === "laptop";
const tab = async (page, d, name) => {                      // open a panel tab (side panel on laptop, sheet on phone/tablet)
  const label = { filters: /^Filters/, list: /^List/, site: /^Site/, nbhd: /^Neighbourhoods/ }[name];
  await page.getByRole("tab", { name: label }).first().click();
};
const SCENARIOS = {
  phase2: [
    { name: "default", hash: "" },
    { name: "selected_2d", hash: "#p=shortlist&sel=5480706&m=2d" },
    { name: "selected_3d", hash: "#p=shortlist&sel=5480706&m=3d" },
  ],
  phase3: [
    { name: "default", hash: "" },
    { name: "tips", hash: "", tips: true },
    { name: "list", hash: "#p=shortlist&m=2d", act: async (p, d) => { await tab(p, d, "list"); } },
    { name: "chart", hash: "#p=shortlist&m=2d", act: async (p, d) => {
        if (wide(d)) await tab(p, d, "nbhd");
        else { await tab(p, d, "list"); await p.getByRole("button", { name: /Neighbourhood chart/ }).click(); }
        const chart = p.getByRole("group", { name: /Neighbourhood chart/ });
        await chart.focus(); await p.keyboard.press("ArrowRight"); await p.keyboard.press("Enter");
      } },
    { name: "about", hash: "", act: async (p) => { await p.getByRole("button", { name: "About this map" }).click(); } },
    { name: "displacement", hash: "#p=displacement&m=2d&v=-79.3800,43.6700,12.60,0,0" },
    { name: "empty", hash: "#p=custom&t=1&ss=1&lot=20000&st=400&q=2&m=2d" },
    { name: "site", hash: "#p=shortlist&sel=5480706&m=2d" },
    { name: "site_3d", hash: "#p=shortlist&sel=5480706&m=3d" },
    { name: "tab_filters", hash: "#p=shortlist&m=2d", phoneOnly: true, act: async (p, d) => { await tab(p, d, "filters"); } },
    { name: "sheet_full", hash: "#p=shortlist&m=2d", phoneOnly: true, act: async (p) => {
        const h = p.getByRole("button", { name: /Resize panel/ });
        await h.click(); await p.waitForTimeout(350); await h.click();      // peek -> half -> full
      } },
  ],
}[phase] ?? [{ name: "default", hash: "" }];

const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const problems = [];
for (const d of devices) {
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch });
  for (const sc of SCENARIOS) {
    if (sc.phoneOnly && d.name !== "phone") continue;
    if (only && !only.includes(sc.name)) continue;
    const page = await ctx.newPage();
    if (!sc.tips) await page.addInitScript(() => { try { localStorage.setItem("sf-tips-v1", "done"); } catch {} });
    else await page.addInitScript(() => { try { localStorage.removeItem("sf-tips-v1"); } catch {} });
    page.on("console", (m) => { if (m.type() === "error") problems.push(`${d.name}/${sc.name}: console.error: ${m.text()}`); });
    page.on("pageerror", (e) => problems.push(`${d.name}/${sc.name}: page error: ${e.message}`));
    const t0 = Date.now();
    await page.goto(base + sc.hash, { waitUntil: "load" });
    await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });
    const readyMs = Date.now() - t0;
    await page.waitForTimeout(sc.hash.includes("sel=") ? 3000 : 1200);
    if (sc.act) { await sc.act(page, d); await page.waitForTimeout(2200); }
    const file = resolve(out, `${phase}_${d.name}_${sc.name}.png`);
    await page.screenshot({ path: file });
    console.log(`${d.name.padEnd(6)} ${sc.name.padEnd(14)} ready ${readyMs} ms -> ${file}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(problems.length ? `PROBLEMS:\n${problems.join("\n")}` : "No console errors.");
