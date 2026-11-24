# Lighthouse results (Phase 3, 2026-11-24)

Production build served the way GitHub Pages serves it (gzip, under `/toronto-site-finder/`):
`npm run build && node scripts/serve-dist.mjs 4174`, then `node scripts/lighthouse.mjs http://localhost:4174/toronto-site-finder/`
(`LH_GPU=1` for the real-GPU runs). Lighthouse 12.2.1, Chrome headless, default throttling
(mobile = Moto G Power, slow 4G, 4× CPU slowdown).

| Run | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| Desktop, real GPU | **100** | 100 | 100 | 100 | 0.7 s | 0.7 s | 10 ms | 0.005 |
| Mobile, real GPU | **69** | 100 | 100 | 100 | 3.4 s | 3.6 s | 540 ms | 0.019 |
| Desktop, SwiftShader (CPU WebGL) | 73 | 100 | 100 | 100 | 0.9 s | 1.0 s | 600 ms | 0.005 |
| Mobile, SwiftShader (CPU WebGL) | 63 | 100 | 100 | 100 | 3.9 s | 4.1 s | 580 ms | 0.019 |

Scores vary by about ±5 between runs; the TBT varies the most.

## What was fixed in Phase 3
| Problem | Fix | Effect (mobile) |
|---|---|---|
| Data files served uncompressed by `vite preview` | test with a gzip server that matches GitHub Pages | top_sites 5.7 MB → 0.58 MB |
| `robots.txt` missing | `public/robots.txt`; test server returns 404 outside the base path | SEO 92 → 100 |
| Map controls overlapped the bottom sheet (MapLibre CSS won over ours) | `!important` offset, 38 px buttons | Accessibility 97 → 100 |
| Tips card appeared after the data loaded and became the LCP | tips shown at start-up | LCP 7.3 s → 3.3 s |
| MapLibre (218 KB gz) in the critical path | map lazy-loaded; Rollup helper kept out of the maplibre chunk | Performance 58 → 69 |
| Long tasks from duplicate work | shared match cache, one layout rendered, chunked feature-state, no redundant `setData` | TBT 4,430 → 540 ms |

## Why mobile Performance stays below 90
- Lighthouse simulates a slow phone: the app's own JavaScript (React render, about 1.7 s of throttled CPU) runs before the first paint, even though the observed first paint is 0.28 s on this laptop.
- A WebGL map with 5,000+ parcels must download and parse about 1 MB of gzipped data and MapLibre itself.
- Going further would need server-side pre-rendering of the panels or pre-built vector tiles. Both are out of scope for a static GitHub Pages site.
