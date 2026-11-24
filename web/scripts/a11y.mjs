// Accessibility check with axe-core (WCAG 2.1 A/AA + best practices) on laptop and phone, several app states.
//   npm run dev  (other terminal)   then   node scripts/a11y.mjs [base-url]
import { chromium } from "playwright-core";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const AXE = require.resolve("axe-core/axe.min.js");
const base = process.argv[2] ?? "http://localhost:5173/toronto-site-finder/";
const devices = [
  { name: "laptop", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];
const states = [
  { name: "default", hash: "" },
  { name: "list", hash: "#p=shortlist&m=2d", act: (p) => p.getByRole("tab", { name: /^List/ }).first().click() },
  { name: "site card", hash: "#p=displacement&sel=5448361&m=2d" },
  { name: "chart", hash: "#p=shortlist&m=2d", act: async (p, d) => {
      if (d.name === "laptop") await p.getByRole("tab", { name: /^Neighbourhoods/ }).click();
      else { await p.getByRole("tab", { name: /^List/ }).first().click(); await p.getByRole("button", { name: /Neighbourhood chart/ }).click(); }
    } },
  { name: "about", hash: "", act: (p) => p.getByRole("button", { name: "About this map" }).click() },
  { name: "tips", hash: "", tips: true },
];

const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const report = [];
let bad = 0;
for (const d of devices) {
  const ctx = await browser.newContext({ viewport: d.viewport, isMobile: d.isMobile, hasTouch: d.hasTouch });
  for (const st of states) {
    const page = await ctx.newPage();
    await page.addInitScript((tips) => { try { tips ? localStorage.removeItem("sf-tips-v1") : localStorage.setItem("sf-tips-v1", "done"); } catch {} }, !!st.tips);
    await page.goto(base + st.hash);
    await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });
    await page.waitForTimeout(1500);
    if (st.act) { await st.act(page, d); await page.waitForTimeout(800); }
    await page.addScriptTag({ path: AXE });
    const res = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
                                        targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
    });
    const serious = res.filter((v) => v.impact === "serious" || v.impact === "critical");
    bad += serious.length;
    report.push({ device: d.name, state: st.name, violations: res });
    console.log(`${d.name.padEnd(6)} ${st.name.padEnd(10)} serious/critical: ${serious.length}  (all: ${res.length})`);
    for (const v of res) console.log(`   [${v.impact}] ${v.id}: ${v.help} (${v.nodes}) ${v.targets.join(" | ")}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(resolve("..", "outputs", "figures", "ui", "a11y_report.json"), JSON.stringify(report, null, 1));
console.log(bad ? `FAIL: ${bad} serious/critical violation(s)` : "PASS: no serious or critical violations");
process.exit(bad ? 1 : 0);
