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
- `outputs/figures/smoke_test.png`: screenshot of the smoke test.
- `docs/DECISIONS.md`: how every list and flag is defined.

## How to regenerate the web data
```
python src/export_web.py        # outputs/app/ -> web/public/data/ (validates, rounds, builds the 2 lookup files)
python src/make_spotcheck.py    # outputs/shortlist_spotcheck.csv
```
- `outputs/app/` itself is produced by `notebooks/07_using_the_model.ipynb`.
- Do not regenerate it unless the backend is re-versioned, because it is frozen at `v1.0-backend`.
- `python src/data_contract.py` refreshes `outputs/app/DATA_CONTRACT.md`.

## How to run the smoke test
```
cd web
python -m http.server 8000
```
- Open http://localhost:8000/_smoke/.
- The panel should say **OK: 158 neighbourhoods, 566 shortlist parcels (= model_summary), 8 files loaded, v1.1-backend**, with "Errors: none".
- `web/_smoke/` is a throwaway page that uses Leaflet from a CDN and OpenStreetMap tiles. Delete it once the real front end exists.

## Hosting notes
- **The GitHub repo is private:** https://github.com/AlekBlain-Rogers/toronto-site-finder
- **GitHub Pages limit:** on a free account, Pages only serves public repositories. Until the repo is made public (or the account has Pro / Education), develop locally (`python -m http.server`, or the framework's dev server).
- **Static site is enough:** all data are static files under `web/public/data/` (≈ 1 MB gzipped), so no backend server or database is needed.
  - GitHub Pages, Netlify or Vercel can all serve it once the repo or the build is public.
- **Base map tiles:** the smoke test uses OpenStreetMap's public tiles, which are fine for development. A public deployment should use a tile provider whose usage policy allows it (e.g. a keyed provider, or self-hosted vector tiles).

## Tooling status
- **Python:** `.venv` (3.11) with `requirements.txt` (now includes `gdown` for `src/get_data.py`).
- **Node.js / npm:** **not installed.** To install the current LTS on Windows:
  - `winget install OpenJS.NodeJS.LTS` (winget is available on this machine), or
  - the LTS installer from https://nodejs.org.
  - Then open a new terminal and check `node --version` and `npm --version`.
- **No framework has been scaffolded.**

## Open decisions (yours)
1. **UI/UX design:** pages and panels, what the shortlist view shows, filters (tier, land type, soft site, displacement, neighbourhood quadrant), mobile vs desktop.
2. **Framework:** e.g. plain HTML + Leaflet / MapLibre, or React / Svelte / Vue with Vite. Choose after the design.
3. **Map library and tiles:** Leaflet (raster) or MapLibre GL (vector), and which tile provider.
4. **Hosting and visibility:** keep the repo private and develop locally, or make it public (or get Pro / Education) for GitHub Pages.
5. **Spot-check results:** fill in `outputs/shortlist_spotcheck.csv`. If many top shortlist parcels are already under construction or unbuildable, the front end should say so (or the shortlist rule could be revisited in a v1.1 backend).
