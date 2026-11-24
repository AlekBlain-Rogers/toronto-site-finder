// Lighthouse (mobile + desktop) against the production build.
//   npm run build && npx vite preview --port 4173   (other terminal)   then   node scripts/lighthouse.mjs [url]
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const url = process.argv[2] ?? "http://localhost:4173/toronto-site-finder/";
const out = resolve("..", "outputs", "figures", "ui", "lighthouse");
mkdirSync(out, { recursive: true });
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
// LH_GPU=1 uses the real GPU (D3D11); otherwise SwiftShader draws WebGL on the CPU, which inflates main-thread time
const flags = process.env.LH_GPU ? "--headless=new --enable-gpu --use-angle=d3d11 --ignore-gpu-blocklist --no-first-run"
                                 : "--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --no-first-run";
const tag = process.env.LH_GPU ? "_gpu" : "";
const results = {};
for (const form of ["mobile", "desktop"]) {
  const file = resolve(out, `lighthouse_${form}${tag}.json`);
  const args = [createRequire(import.meta.url).resolve("lighthouse/cli/index.js"), url, "--quiet", "--output=json", "--output=html", `--output-path=${file.replace(".json", "")}`,
                `--chrome-flags=${flags}`, "--only-categories=performance,accessibility,best-practices,seo"];
  if (form === "desktop") args.push("--preset=desktop");
  // run the CLI with this Node (no shell, so paths with spaces stay intact)
  execFileSync(process.execPath, args, { stdio: "ignore", env: { ...process.env, CHROME_PATH: CHROME } });
  const r = JSON.parse(readFileSync(file.replace(".json", ".report.json"), "utf8"));
  const c = r.categories, a = r.audits;
  results[form] = {
    performance: Math.round(c.performance.score * 100), accessibility: Math.round(c.accessibility.score * 100),
    "best-practices": Math.round(c["best-practices"].score * 100), seo: Math.round(c.seo.score * 100),
    FCP: a["first-contentful-paint"].displayValue, LCP: a["largest-contentful-paint"].displayValue,
    TBT: a["total-blocking-time"].displayValue, CLS: a["cumulative-layout-shift"].displayValue,
    failing: Object.values(a).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode === "binary").map((x) => x.id),
  };
}
console.log(JSON.stringify(results, null, 1));
