# Toronto Site Finder

Predicting which Toronto properties will receive a **rezoning (OZ) or site plan (SA) application** in the next
~4–5 years, from what they looked like *before*, and pairing the ranking with a neighbourhood **Housing Demand Score**.

MGSC 673 (Deep Learning), individual project. The submission notebook is **[`notebooks/site_finder.ipynb`](notebooks/site_finder.ipynb)**.

## Results
- **Model:** a PyTorch MLP (29 → 128 → 64 → 1; BatchNorm, LeakyReLU, dropout 0.3; `BCEWithLogitsLoss` with `pos_weight = √(neg/pos)`), trained on the 2016 snapshot.
  - Training data: features as of 31 Dec 2016; label = OZ/SA submitted 2017–2021; 468,561 parcels, 0.44% positive.
- **2016 spatial cross-validation:** PR-AUC 0.077 ± 0.002, 17× the base rate.
- **2021 test** (pre-registered and evaluated once; label = OZ/SA submitted 2022–2025):

| Model | PR-AUC [95% CI] | Recall in top 1% [95% CI] |
|---|---|---|
| **Final NN** | **0.061** [0.047, 0.082] | **0.256** [0.212, 0.300] |
| Gradient boosting | 0.060 [0.047, 0.075] | 0.252 |
| Logistic regression | 0.048 [0.039, 0.061] | 0.224 |
| Rule of thumb | 0.033 [0.027, 0.041] | 0.174 |

- **Test performance in context:**
  - 18× the base rate. ROC-AUC is 0.914.
  - 42% of applications have a parcel in the top 1%.
  - The final NN ties gradient boosting and beats logistic regression (paired bootstrap).
- **Validation design matters:** current zoning would inflate validation PR-AUC by 19% and random folds by 31%; both are avoided.
- **Tiers:** Top 1% of parcels has a 2021 hit rate of 8.7% (26× the base rate); 1–5% has 3.0%.
- **2025 forecast:** 3,938 Top 1% opportunity parcels, of which 1,940 are private-market land.
- **Buildable shortlist** (Top 5%, private market, ≥ 4 storeys of unused height, FAR < 1, no rental building, no construction since 2016 in building permits, not in the pipeline): **566 parcels** (backend v1.1), 54 of them in the 35 "Undersupplied hotspot" neighbourhoods.
- **Displacement flag:** 2,248 Top 5% parcels hold rental apartment buildings (about 245,000 units).

## Opportunity Map (web front end)
An interactive map of the 2025 forecast for investors, planners and residents, in [`web/`](web/).

| Laptop: site list linked to the map | Phone: list tab | Tablet: displacement layer |
|---|---|---|
| ![Laptop list](outputs/figures/ui/phase3_laptop_list.png) | ![Phone list](outputs/figures/ui/phase3_phone_list.png) | ![Tablet displacement](outputs/figures/ui/phase3_tablet_displacement.png) |

- **Map:** 2D points or 3D towers coloured by rank among Toronto properties; presets (buildable shortlist, near transit, undersupplied neighbourhoods, planner view) and custom filters.
- **Site list** (sortable) and **neighbourhood chart** (housing demand vs supply coming, four quadrants), both linked with the map.
- **Site card:** tier with its observed 2021 hit rate, the three main reasons, key numbers and warnings (displacement risk, recent construction, prior application, zoning to verify).
- **Displacement layer** marking top-ranked parcels that hold rental apartment buildings.
- **About panel** with the test results and limitations; every view is a shareable link. Works on phone, tablet and laptop; axe-core finds no accessibility violations.

**Run locally** (Node.js 20+):
```
cd web
npm install
npm run dev      # open http://localhost:5173/toronto-site-finder/
```
More commands and checks are in [`web/README.md`](web/README.md).

## Deploying the Opportunity Map
The site is ready to publish but not deployed: the repository is private, and GitHub Pages on a free account only serves public repositories. The workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs `npm ci && npm run build` in `web/` (base path `/toronto-site-finder/`, set in `web/vite.config.ts`) and publishes `web/dist`. It only runs when started by hand.

**Step 1: choose one option.**
- **A. Make the repository public.** Settings → General → Danger Zone → *Change repository visibility* → *Make public*. The code, notebooks and full git history become visible; data stay on Google Drive. Check the course rules on sharing project code first.
- **B. Keep it private with GitHub Pro**, free through the GitHub Student Developer Pack (https://education.github.com/pack). Once Pro is active on the account, Pages can publish from a private repository. The published *site* is still public; only the repository stays private.

**Step 2: turn on Pages.**
1. Settings → Pages → *Build and deployment* → Source: **GitHub Actions**.
2. Actions → **Deploy front end to Pages** → *Run workflow* → branch `main` → *Run workflow*.
3. Wait for the `build` and `deploy` jobs to turn green (about 2 minutes). The `deploy` job prints the site URL.

**Step 3: check the live site** at **https://alekblain-rogers.github.io/toronto-site-finder/**
- The map loads and the Filters panel says **566 of 5,285 sites match**.
- https://alekblain-rogers.github.io/toronto-site-finder/data/model_summary.json returns JSON.
- About opens, a site card opens, and *Share* copies a link that reopens the same view.
- The browser console (F12) shows no errors, on a laptop and on a phone.
- The link preview (title, description, image) shows when the URL is pasted into a chat app or an Open Graph checker.

**Optional, later:**
- To redeploy automatically on every push, add `push: { branches: [main], paths: ["web/**"] }` under `on:` in the workflow.
- The base path and the preview URLs assume the repository name `toronto-site-finder`. If you rename it, update `base` in `web/vite.config.ts` and the `og:` / `twitter:` / canonical URLs in `web/index.html`.

## Reproduce
1. **Environment.** Python 3.11 on Windows/macOS/Linux, CPU only.
   ```
   py -3.11 -m venv .venv                              # macOS/Linux: python3.11 -m venv .venv
   .venv\Scripts\python -m pip install -r requirements.txt
   .venv\Scripts\python -m ipykernel install --user --name site-finder
   ```
2. **Data.** Choose one:
   - **Quick, recommended for grading.** Get `site_finder_data.zip` (0.45 GB) from Google Drive: **DATA_LINK: https://drive.google.com/file/d/1qSL5J6IQi7x9HsgXtmAp4QppN09Crzje/view?usp=sharing**
     - *Scripted:* `python src/get_data.py` downloads it with gdown, checks its SHA-256 and unzips it into the project root.
     - *By hand:* download the zip from the link, then unzip it **into the project root**, so that `data/` and `models/` appear next to `src/`.
     - It restores `data/processed`, the files of `data/interim` and `data/raw` that the notebook reads, and `models/final_nn.pt`.
     - Then run the notebook with `RUN_PREP = False` (the default).
   - **From the official sources.** `python src/download.py` downloads every raw dataset (City of Toronto CKAN API, City and TRCA ArcGIS services, Ontario GO stations) into `data/raw/` (about 3 GB).
     - It then prints the two Employment Survey tables that must be downloaded by hand from toronto.ca.
     - Then set `RUN_PREP = True`.
3. **Run** `notebooks/site_finder.ipynb` top to bottom (kernel *site-finder*).

| Mode | Runtime (laptop CPU) |
|---|---|
| `RUN_PREP = False`, `RUN_TRAINING = False` (default: cached features, logged experiments, saved model) | ~6 min |
| `RUN_TRAINING = True` (re-runs CV, retrains the six test models, recomputes bootstraps; compares with saved results) | ~20 min |
| `RUN_PREP = True` (rebuilds stations, universe, labels and features from `data/raw`) | + ~16 min |

**Working notebooks**, in run order (the step-by-step development the submission notebook was assembled from):

| Notebook | Content |
|---|---|
| `01_data_inventory` | every dataset: CRS, coverage, the NAD27 finding |
| `02_universe_and_labels` | parcel universe, label matching, snapping distances |
| `03_features` | the 29 features plus quarantined zoning and MTSA |
| `04_modeling` | spatial folds, baselines, NN v1 |
| `05_experiments` | Groups A–G |
| `06_final_test` | pre-registered 2021 test |
| `07_using_the_model` | 2025 forecast, explanations, quadrant, ethics, exports |

`python src/prepare.py` rebuilds all derived data. A full rebuild from raw reproduces the committed feature files exactly.

Design decisions and the leakage rules are documented in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Folder structure
```
data/raw/          downloaded source data (never modified; not in git)
data/interim/      parcels_base, matched OZ/SA points, universes, stations.csv
data/processed/    features_{2016,2021,2025}.parquet, scores_{2021,2025}.parquet, oof / bootstrap caches, prep_report.json
models/            final_nn.pt (weights + fitted preprocessing; not in git, in the data zip)
notebooks/         site_finder.ipynb (submission) + working notebooks 01-07
src/               download, stations, universe, features, build_features, prepare, model, use, figures, package_data, data_contract
outputs/figures/   static figures (final_* = submission notebook; ui/ = front-end screenshots and test reports)
outputs/app/       web-map exports (frozen v1.1-backend; see outputs/app/DATA_CONTRACT.md)
outputs/runs/      learning curves of every logged NN run
reports/           DATA_INVENTORY.md, FEATURES.md, experiments.csv, experiments_folds.csv, report_facts.md
web/               Opportunity Map front end (Vite + React + MapLibre)
docs/              DECISIONS.md: every design decision (data, universe, labels, leakage rules, model, outputs)
```

## Data sources and licences
| Source | Datasets | Licence |
|---|---|---|
| City of Toronto Open Data (open.toronto.ca) | Property Boundaries, Development Applications, Development Pipeline, 3D Massing 2016/2019/2025, Building Permits (cleared + active), Address Points, Zoning By-law 569-2013 (zone areas, height overlay), Heritage Register, Neighbourhoods (140, 158), Neighbourhood Profiles 2011/2016/2021, Secondary Plans, TTC GTFS + subway shapefile, Apartment Building Registration + Evaluations (RentSafeTO), Committee of Adjustment (downloaded, not used), Major Transit Station Areas | [Open Government Licence – Toronto](https://open.toronto.ca/open-data-license/) |
| City of Toronto, City Planning | Toronto Employment Survey 2016 and 2025 summary tables | Open Government Licence – Toronto |
| Ontario Data Catalogue | GO Train stations | [Open Government Licence – Ontario](https://www.ontario.ca/page/open-government-licence-ontario) |
| Toronto and Region Conservation Authority | Regulation Limit (2025) | TRCA Open Data Licence v1.0 |

*Contains information licensed under the Open Government Licence – Toronto.*
*Contains information licensed under the TRCA Open Data Licence v1.0 (Toronto and Region Conservation Authority).*
*Contains information licensed under the Open Government Licence – Ontario.*

Live datasets (applications, pipeline, permits, apartment registry) are updated by the City. The copies used here
were downloaded in November 2026, and a new download can differ slightly.
