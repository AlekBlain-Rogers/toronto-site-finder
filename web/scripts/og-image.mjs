// Creates the link-preview assets in public/:
//   og-image.png (1200x630, the 3D view with a title card), favicon.svg, apple-touch-icon.png (180x180).
//   npm run dev  (other terminal)   then   node scripts/og-image.mjs [base-url]
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://localhost:5173/toronto-site-finder/";
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#05070d"/>` +
  `<rect x="7" y="14" width="5" height="12" rx="1" fill="#2ec4c9"/><rect x="14" y="8" width="5" height="18" rx="1" fill="#8f7cff"/>` +
  `<rect x="21" y="4" width="5" height="22" rx="1" fill="#ff5fc8"/></svg>`;
writeFileSync("public/favicon.svg", FAVICON);

const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
// 3D view over Downtown / Midtown, framed for a wide card
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await p.goto(`${base}?capture=og#p=all&m=3d&v=-79.4310,43.6620,12.35,62,-22`);
await p.waitForFunction(() => window.__mapReady === true, null, { timeout: 90_000 });
await p.waitForTimeout(3500);
await p.screenshot({ path: "public/og-image.png" });
const icon = await b.newPage({ viewport: { width: 180, height: 180 } });
await icon.setContent(`<html><body style="margin:0;background:#05070d">${FAVICON.replace("<svg ", '<svg width="180" height="180" ')}</body></html>`);
await icon.screenshot({ path: "public/apple-touch-icon.png" });
await b.close();
console.log("wrote public/og-image.png, public/favicon.svg, public/apple-touch-icon.png");
