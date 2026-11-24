// End-to-end test of shareable links:
//   preset "Near transit" -> search "15 Wellesley" -> pick -> 3D -> Share (clipboard)
//   -> open the copied link in a NEW tab -> check card, preset, mode and camera are restored.
//   npm run dev  (other terminal)   then   node scripts/share-test.mjs
import { chromium } from "playwright-core";
import { resolve } from "node:path";

const base = process.argv[2] ?? "http://localhost:5173/toronto-site-finder/";
const out = resolve("..", "outputs", "figures", "ui");
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(base).origin });
await ctx.addInitScript(() => { try { localStorage.setItem("sf-tips-v1", "done"); } catch {} });   // first-visit tips off
const errors = [];
const watch = (p, tag) => {
  p.on("console", (m) => m.type() === "error" && errors.push(`${tag}: ${m.text()}`));
  p.on("pageerror", (e) => errors.push(`${tag}: ${e.message}`));
};
const ready = (p) => p.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });

// ---- tab 1: build a view
const a = await ctx.newPage(); watch(a, "tab1");
await a.goto(base); await ready(a);
await a.getByRole("radio", { name: /Near transit/ }).click();
await a.getByRole("combobox", { name: "Search an address" }).fill("15 Wellesley");
await a.waitForSelector("#site-search-list [role=option]");
await a.keyboard.press("Enter");
await a.waitForTimeout(2500);
await a.getByRole("radio", { name: "3D" }).click();
await a.waitForTimeout(2500);
await a.getByRole("button", { name: "Share" }).click();
await a.waitForTimeout(400);
const toast = await a.getByText("Link copied to clipboard").isVisible();
const link = await a.evaluate(() => navigator.clipboard.readText());
const before = await a.evaluate(() => ({
  title: document.querySelector("#site-title")?.textContent,
  preset: document.querySelector('[role=radiogroup][aria-label=Presets] [aria-checked=true]')?.textContent,
  mode: document.querySelector('[role=radiogroup][aria-label="Map view"] [aria-checked=true]')?.textContent,
}));
await a.screenshot({ path: resolve(out, "phase2_share_original.png") });

// ---- tab 2: open the copied link
const b = await ctx.newPage(); watch(b, "tab2");
await b.goto(link); await ready(b);
await b.waitForTimeout(2500);
const after = await b.evaluate(() => ({
  title: document.querySelector("#site-title")?.textContent,
  preset: document.querySelector('[role=radiogroup][aria-label=Presets] [aria-checked=true]')?.textContent,
  mode: document.querySelector('[role=radiogroup][aria-label="Map view"] [aria-checked=true]')?.textContent,
}));
await b.screenshot({ path: resolve(out, "phase2_share_restored.png") });
const cam = (u) => new URLSearchParams(new URL(u).hash.slice(1)).get("v");
const restoredUrl = await b.evaluate(() => location.href);
await browser.close();

const checks = {
  "toast shown": toast,
  "link has the site (sel=)": /sel=\d+/.test(link),
  "same site card": before.title === after.title && !!after.title,
  "same preset": before.preset === after.preset,
  "3D restored": after.mode === "3D",
  "same camera (v=)": cam(link) === cam(restoredUrl),
  "no console errors": errors.length === 0,
};
console.log("Copied link:", link);
console.log("Tab 1:", before);
console.log("Tab 2:", after);
console.log("Camera:", cam(link), "->", cam(restoredUrl));
for (const [k, v] of Object.entries(checks)) console.log(`${v ? "PASS" : "FAIL"}  ${k}`);
if (errors.length) console.log(errors.join("\n"));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
