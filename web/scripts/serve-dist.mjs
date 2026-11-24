// Serves web/dist the way GitHub Pages does: under /toronto-site-finder/ with gzip for text files.
// Used for realistic Lighthouse runs (vite preview does not compress).   node scripts/serve-dist.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const port = Number(process.argv[2] ?? 4174);
const root = resolve("dist");
const BASE = "/toronto-site-finder/";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".geojson": "application/geo+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".md": "text/markdown", ".map": "application/json" };
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".geojson", ".svg", ".md", ".map"]);
const cache = new Map();

createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (!url.startsWith(BASE)) { res.writeHead(404); return res.end("not found"); }   // like GitHub Pages for a project site
  let file = normalize(join(root, url.slice(BASE.length)));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try { if ((await stat(file)).isDirectory()) file = join(file, "index.html"); } catch { file = join(root, "index.html"); }
  try {
    const ext = extname(file);
    let body = await readFile(file);
    const headers = { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "max-age=600" };
    if (COMPRESS.has(ext) && /gzip/.test(req.headers["accept-encoding"] ?? "")) {
      if (!cache.has(file)) cache.set(file, gzipSync(body, { level: 6 }));
      body = cache.get(file); headers["content-encoding"] = "gzip"; headers.vary = "accept-encoding";
    }
    res.writeHead(200, headers); res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
}).listen(port, () => console.log(`dist served (gzip) at http://localhost:${port}${BASE}`));
