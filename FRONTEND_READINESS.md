# Front-end readiness

The backend is frozen at tag **`v1.1-backend`** (v1.1 added the recent-construction flag; `v1.0-backend` is kept). Its model, scores and `outputs/app/` exports will not change. This
page lists what a front end can build on, how to regenerate it, and the decisions still open.

## What is ready
### Web data: `web/public/data/` (built by `python src/export_web.py`)
| File | Records | Raw | Gzipped | Use |
|---|---|---|---|---|
| `top_sites_2025.geojson` | 5,285 parcels | 5.71 MB | 0.58 MB | main investor layer; `shortlist = true` on the 566 headline parcels |
| `institutional_sites_2025.geojson` | 303 parcels | 0.33 MB | 0.03 MB | institutional partnership layer |
| `zoning_unknown_sites_2025.geojson` | 1,000 parcels | 1.17 MB | 0.14 MB | "zoning unknown, verify" layer |
| `neighbourhoods_2025.geojson` | 158 polygons | 0.16 MB | 0.04 MB | choropleth: demand, supply coming, quadrant, counts, renter share, income |
| `search_index.json` | 6,588 records | 1.63 MB | 0.20 MB | address search / fly-to (id, address, neighbourhood, lat/lon, tier, percentile, shortlist, recent_construction, land_type) |
| `neighbourhood_centroids.json` | 158 records | 0.02 MB | <0.01 MB | labels / zoom-to (id, name, lat/lon, quadrant) |
| `model_summary.json` | 1 object | 0.01 MB | <0.01 MB | "About the model" panel: metrics, tier hit rates, rules, counts |
| `DATA_CONTRACT.md` | — | 0.03 MB | 0.01 MB | field-by-field documentation of every file above |

**Format and checks:**
- All of it is about 1.0 MB gzipped, and every file is well under 2 MB gzipped.
- All geometries are valid, WGS84 (EPSG:4326) and inside Toronto.
- Coordinates are written at 6 decimals; the source precision is 5 decimals, about 1 m.

### Key fields (full list in `web/public/data/DATA_CONTRACT.md`)
- **Sites:**
  - `id`, `address`, `neighbourhood`, `rank`
  - `percentile`, `tier`, `tier_hit_rate_2021`
  - `reason_1..3`
  - `land_type` (+ `land_type_label`)
  - `shortlist` (+ `shortlist_rank`), `soft_site`, `soft_site_3`
  - `unused_height_m`, `built_far`
  - `displacement_flag`, `rental_units`
  - v1.1: `recent_construction` (+ `_year`, `_status`), `prior_ozsa_2016_2022` (+ `prior_ozsa_year`, `prior_ozsa_status`), `new_footprint_since_2016`
  - `lot_area_m2`, `dist_station_m`, `station_status`
- **Neighbourhoods:**
  - `id`, `name`
  - `homes_now`, `jobs_5km`, `demand`
  - `pipeline_units`, `supply_coming`, `quadrant`
  - `top1_opportunity`, `top1_private_market`, `shortlist_count`
  - `mean_percentile`, `renter_share`, `median_hh_income_2020`

**Display rules from the backend:**
- Show `tier` and `tier_hit_rate_2021`, never a raw probability.
- Always show the displacement flag.
- Label `zoning_unknown` parcels "verify".
- Show the licence line from the data contract.

### Other inputs
- `outputs/shortlist_spotcheck.csv`: the top 20 shortlist parcels, with Google Maps and Street View links and columns to fill in (`looks_buildable`, `notes`).
- `outputs/figures/smoke_test.png`: screenshot of the (now deleted) pre-front-end smoke test.
- `docs/DECISIONS.md`: how every list and flag is defined.

## How to regenerate the web data
```
python src/export_web.py        # outputs/app/ -> web/public/data/ (validates, rounds, builds the 2 lookup files)
python src/make_spotcheck.py    # outputs/shortlist_spotcheck.csv
```
- `outputs/app/` itself is produced by `notebooks/07_using_the_model.ipynb`.
- Do not regenerate it unless the backend is re-versioned, because it is frozen at `v1.0-backend`.
- `python src/data_contract.py` refreshes `outputs/app/DATA_CONTRACT.md`.

## Opportunity Map status: complete (`v1.0-app`, merged into `main`)
**The app is complete.** Phases 1–3 were reviewed on laptop and phone and accepted; it is merged into `main` and tagged `v1.0-app`. It is ready to deploy (see README, "Deploying the Opportunity Map") but not yet published, because the repository is private.

The front end in `web/` is built (Vite + React + TypeScript, MapLibre GL, CARTO Dark Matter basemap). See [`web/README.md`](web/README.md) for commands.

- **Map:** 2D points / 3D towers on the colour-blind-safe teal → violet → magenta ramp; faint non-matching sites (hide toggle); neighbourhood boundaries; selection and list-hover rings; displacement layer (amber) with a "why this matters" note.
- **Panels:** Filters (presets + custom filters) · List (virtualized, sortable by rank, lot area, distance to station, neighbourhood) · Neighbourhoods (demand vs supply-coming chart with labelled quadrants). Laptop: side panel + site card. Phone / tablet: bottom sheet with Filters · List · Site tabs and peek / half / full snap points.
- **Site card:** tier and 2021 hit rate (never a raw probability), three reasons, key numbers, warnings (displacement, recent construction, prior application, zoning unknown), Google Maps / Street View links, Share.
- **Linked everywhere:** list ↔ map hover and selection, chart ↔ map neighbourhood highlight, all state in a shareable URL hash.
- **About dialog:** score meaning, tier table, 2021 test results from `model_summary.json`, limitations, data date, credits.
- **Other:** first-visit tips (3 steps, stored in `localStorage`), empty state with "Reset filters", loading and error states, link previews (Open Graph / Twitter tags, 1200×630 `og-image.png` from the 3D view), `prefers-reduced-motion` respected.
- **No backend data changed:** the app reads `web/public/data/` exactly as exported from `v1.1-backend`.

### Checks (Phase 3)
| Check | Result |
|---|---|
| axe-core 4.10 (`scripts/a11y.mjs`), laptop + phone, 6 states each | 0 violations of any impact |
| Keyboard (`scripts/keyboard-test.mjs`) | 5/5 pass: visible focus on every stop, search → card, Escape, About focus trap |
| Share link (`scripts/share-test.mjs`) | 7/7 pass: same site, preset, 3D mode and camera; no console errors |
| Screenshots (`scripts/screenshots.mjs phase3`) | 31 images in `outputs/figures/ui/phase3_*`; no console errors |
| Lighthouse 12.2 (real GPU) | desktop 100 / 100 / 100 / 100; mobile 69 / 100 / 100 / 100 (Performance / Accessibility / Best Practices / SEO); details in `outputs/figures/ui/lighthouse/SUMMARY.md` |

**Known limitation (accepted):** mobile Lighthouse Performance is 69 (63 with software graphics). Lighthouse simulates a slow phone; the WebGL map, MapLibre (218 KB gzipped) and about 1 MB of gzipped data keep it below 90. Desktop scores 100. Credits on phones and tablets start folded into the (i) button (also listed in About).

Colour contrast over the translucent panels (axe reports it as "incomplete") was checked by hand: every text colour is at least 6.4:1.

## Hosting notes
- **The GitHub repo is private:** https://github.com/AlekBlain-Rogers/toronto-site-finder
- **GitHub Pages:** `.github/workflows/pages.yml` is included but disabled (manual trigger only). Free accounts serve Pages only from public repositories, so it needs the repo to be public (or Pro / Education).
- **Static site is enough:** everything is static files (≈ 1 MB gzipped data + ≈ 300 KB gzipped JavaScript), so no backend server or database is needed.
- **Base map:** CARTO Dark Matter vector tiles with OpenStreetMap / CARTO attribution. A high-traffic public deployment should check CARTO's usage terms.

## Tooling status
- **Python:** `.venv` (3.11) with `requirements.txt` (includes `gdown` for `src/get_data.py`).
- **Node.js** v26.13.1 + npm 11.20.0; dependencies pinned in `web/package.json` and `web/package-lock.json`. Tests use the installed Google Chrome through `playwright-core` (no browser download).

## Open decisions (yours)
1. **Publishing:** make the repo public or use GitHub Pro (Student Developer Pack), then follow the README steps.
2. **Spot-check results:** fill in `outputs/shortlist_spotcheck.csv`. If many top shortlist parcels turn out unbuildable, the site card could say so, or the shortlist rule could be revisited in a later backend version.
