// Keyboard-only walk-through: tab order with visible focus, search -> card, Escape, About dialog focus trap.
//   npm run dev  (other terminal)   then   node scripts/keyboard-test.mjs [base-url]
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:5173/toronto-site-finder/";
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.addInitScript(() => localStorage.setItem("sf-tips-v1", "done"));
await p.goto(base);
await p.waitForFunction(() => window.__mapReady === true);
const checks = {};
const focused = () => p.evaluate(() => {
  const el = document.activeElement, cs = el ? getComputedStyle(el) : null;
  const label = el?.getAttribute("aria-label") || el?.textContent?.trim().slice(0, 40) || el?.tagName;
  return { label, role: el?.getAttribute("role") || el?.tagName.toLowerCase(),
           visible: !!cs && (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 || cs.boxShadow !== "none") };
});
// 1. tab through the first 14 stops; every stop must show a focus indicator
const stops = [];
for (let i = 0; i < 14; i++) { await p.keyboard.press("Tab"); stops.push(await focused()); }
checks["every tab stop shows a visible focus indicator"] = stops.every((s) => s.visible);
console.log("Tab order:", stops.map((s) => `${s.role}:${s.label}${s.visible ? "" : " (NO FOCUS STYLE)"}`).join("  ->  "));
// 2. search by keyboard and open a site
await p.getByRole("combobox", { name: "Search an address" }).focus();
await p.keyboard.type("241 Wellington", { delay: 40 });
await p.waitForSelector("#site-search-list [role=option]");
await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter");
await p.waitForTimeout(800);
const f1 = await focused();
checks["search + Enter opens the card and moves focus to its title"] = /241 Wellington/.test(f1.label ?? "");
// 3. Escape closes the card
await p.keyboard.press("Escape"); await p.waitForTimeout(300);
checks["Escape closes the card"] = (await p.locator("#site-title").count()) === 0;
// 4. About dialog traps focus and Escape returns focus to the About button
await p.getByRole("button", { name: "About this map" }).focus();
await p.keyboard.press("Enter"); await p.waitForTimeout(400);
for (let i = 0; i < 12; i++) await p.keyboard.press("Tab");
checks["focus stays inside the About dialog"] = await p.evaluate(() => !!document.activeElement?.closest("[role=dialog]"));
await p.keyboard.press("Escape"); await p.waitForTimeout(300);
checks["Escape closes About and returns focus to its button"] = (await focused()).label === "About this map";
await b.close();
for (const [k, v] of Object.entries(checks)) console.log(`${v ? "PASS" : "FAIL"}  ${k}`);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
