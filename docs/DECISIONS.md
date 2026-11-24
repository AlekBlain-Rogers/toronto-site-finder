# Design decisions: Toronto Site Finder

This document records the design decisions behind the project, what each one is and why it was made, in the order
the pipeline uses them. Dates are when a decision was fixed. Results quoted here are reproduced in
`notebooks/site_finder.ipynb`; the full numbers are in `reports/report_facts.md`.

## 1. Goal and deliverables
- **Prediction target:** whether a Toronto property receives a **rezoning (OZ) or site plan (SA)** application within the next ~4–5 years, judged only from what it looked like *before*.
- **Second lens:** a neighbourhood **Housing Demand Score** (jobs per home, with the development pipeline as supply coming). Together they answer "where can I build?" and "where are homes most needed?".
- **Deliverables:**
  1. `notebooks/site_finder.ipynb`: the full workflow, which runs top to bottom with outputs saved. Heavy preparation sits behind `RUN_PREP`; cached Parquet loads by default.
  2. Data plus instructions: `src/download.py`, `src/prepare.py`, `src/package_data.py`, `README.md`.
  3. Report (problem, data, approach, experiments, use, limitations, ethics). The facts are collected in `reports/report_facts.md`.

## 2. Snapshot design (time-based evaluation)
| Snapshot (31 Dec) | Features from | Label = OZ/SA submitted | Role |
|---|---|---|---|
| 2016 | 2016 massing; activity before the snapshot | 2017-01-01 … 2021-12-31 (5 yrs) | training + spatial cross-validation |
| 2021 | **2019** massing; activity before the snapshot | 2022-01-01 … 2025-12-31 (4 yrs) | test, evaluated **once** |
| 2025 | 2025 massing; activity to date | unknown | forecast / opportunity map |

- **No 2021 massing exists**, so the 2019 massing is used for the 2021 snapshot. It is 2 years stale: older data, not leakage.
- **The 2025 universe** follows the same rules (parcels with an OZ/SA in 2023–2025 are excluded) and has no labels. Development Pipeline parcels are flagged.

## 3. Data decisions (2026-11-22)
- **Coordinate systems:**
  - Read the CRS from each file, never from its name. The 2019 and 2025 massing files are EPSG:3857 despite "WGS84" in their names.
  - Development Applications X/Y are **EPSG:2019 (NAD27 / MTM 10)**. Evidence: the median distance to a Heritage Register point at the same address is 17 m under EPSG:2019 and 222 m under NAD83 (EPSG:2952).
  - Store geometry in WGS84 (EPSG:4326); compute all areas and distances in **EPSG:32617** (UTM 17N).
- **Building height:** `EleZ` (2016) and **`AVG_HEIGHT`** (2019, 2025). 2016 `EleZ` matches `AVG_HEIGHT` (correlation 0.92), not `MAX_HEIGHT` (0.37, +3.7 m). Heights are mostly 2015 LiDAR; how post-2015 buildings appear in the 2025 massing is checked in notebook 02.
- **Building permits:** official Open Data cleared-permit copies (2000–2016 and 2017+) plus active permits. They are de-duplicated on permit number + revision and located through `GEO_ID` = Address Points `ADDRESS_POINT_ID`.
- **Transit stations** (`data/interim/stations.csv`, built by `src/stations.py`):
  - **Sources:** TTC GTFS (subway and Line 5/6 LRT stops only) and GO Train stations, with opening years.
  - **Dates:** the Line 1 extension and Downsview Park GO opened 17 Dec 2017; Line 6 on 7 Dec 2025; Line 5 on 8 Feb 2026; the Scarborough RT closed in July 2023.
  - **Under construction:** Line 5 at the 2016 and 2021 snapshots; the Line 1 extension at 2016; Line 6 at 2021.
  - **2025 forecast:** uses all stations open today. Ontario Line and Scarborough Subway Extension stations count as under construction for the 2025 forecast only. They are excluded from 2016 and 2021, because a construction start before those snapshots is not confirmed.
- **Heritage:** a property counts only if its listing or designation date is on or before the snapshot date.
- **Jobs:** "jobs within 5 km" comes from the **2016 Employment Survey** for both the 2016 and 2021 snapshots. The 2025 forecast uses the 2025 survey. Job counts exist only for Secondary Plan Areas (plus Downtown in 2016), so suburban demand is understated.
- **Census vintage:** the 2016 and 2021 snapshots use the 2016 Neighbourhood Profiles (140 neighbourhoods); 2025 uses the 2021 Profiles (158 neighbourhoods).
  - **Deliberate exception (2016 snapshot):** the 2016 Census (collected May 2016) and the 2016 Employment Survey were *published* in 2017, after the 31 Dec 2016 snapshot. They are kept on purpose: they describe conditions *before* the snapshot, were published within months, and contain no information about later applications.
- **Committee of Adjustment:** downloaded (Development Applications has no CO/MW types), then dropped as a feature, because coverage starts in 2016.
- **Paths:** all code uses lowercase `data/` paths. `data/raw/` is never modified; outputs go to `data/interim/` and `data/processed/`.

## 4. Universe and labels
- **Universe:**
  - Start from Property Boundaries.
  - Exclude `CONDO` parcels and `RESERVE` strips.
  - Exclude open-space and utility / transportation zones (current zoning categories O and UT).
  - Drop slivers below **100 m²**. The threshold was chosen from the lot-area distribution (notebook 02).
  - Exclude parcels with an OZ/SA application in the 3 years up to the snapshot.
- **Labels:** OZ and SA applications.
  - An application point inside a parcel goes to that parcel; otherwise it snaps to the nearest parcel within **30 m**; otherwise it is dropped. Counts at 15, 30 and 50 m are reported.
  - **Assemblies:** every parcel of a multi-parcel application stays positive. `app_ids` are stored, so validation folds keep an application's parcels together and application-level metrics can be reported.
- **Current zoning in the universe rules:** The universe excludes open-space and utility land using current zoning; a parcel rezoned away from these zones after the snapshot would be handled differently. The effect is expected to be small.
- **Labels mean any OZ/SA application,** including institutional and non-residential projects (17–22% of positive applications). This was kept deliberately and quantified.

## 5. Leakage rules
1. **Dates first:** every feature uses only data dated **before** the snapshot. Permits, applications and heritage listings are filtered by date first.
2. **Zoning is today's map:** it is computed as `zoning_*` features and **quarantined**, used only in its own with/without experiment. A model with current zoning scores +19% PR-AUC in validation, partly because later rezonings leak in.
3. **MTSA is quarantined:** MTSA boundaries were approved in 2025, so `mtsa_*` features are quarantined. Primary transit = distance to stations open (or under construction) at the snapshot.
4. **Current parcels:** parcels are current, with assemblies already merged. No historical parcel fabric or parcel creation date exists in any Property Boundaries version, so this is a documented limitation.
5. **Training-only preprocessing:** scalers, imputers and transforms are fitted on training rows only.
6. **One look at the test:** the 2021 test set was loaded once, after the plan was committed ("Pre-registered 2021 test plan"), and never used for tuning.

**Never features:** `OBJECTID`, neighbourhood ids (used only for spatial blocks), `app_ids`, `label`, geometry, `info_*` columns.

## 6. Modelling
- **Feature groups (main model, 29 features):** lot, built_form, transit, location, constraints, activity, demand. `zoning_*` and `mtsa_*` are quarantined.
- **Preprocessing:** log1p for skewed features (areas, distances, counts, FAR, units) and a signed log for net units; median fill; standardisation. All fitted on training folds only.
- **Validation:**
  - 5 spatial folds on 2016 only, using `StratifiedGroupKFold` grouped by the 140 neighbourhoods.
  - Neighbourhood blocks are merged so all parcels of one application share a fold (141 → 128 blocks).
  - One random-vs-spatial comparison quantifies the difference (+31% with random folds).
- **Metrics:** **PR-AUC** (primary), ROC-AUC, precision@100 / @500, recall in the top 1%, application-level recall in the top 1%.
- **Baselines:** rule of thumb (+area −FAR −station distance +nearby OZ/SA), logistic regression, gradient boosting.
- **Decision rule for experiments:** a change is real only if it wins **≥ 4 of 5 folds AND** gains more than **0.0019 PR-AUC** (the measured seed noise).
- **Final configuration** (frozen in the commit "Pre-registered 2021 test plan"):
  - 29 features → MLP 128 → 64 (BatchNorm, LeakyReLU, dropout 0.3, Xavier initialisation)
  - Adam lr 1e-3, batch 1,024
  - `BCEWithLogitsLoss(pos_weight = √(neg/pos))`
  - early stopping on PR-AUC of 15% of the 2016 neighbourhood blocks (patience 5)
  - seed 42
  - Trained on all of 2016 and saved as `models/final_nn.pt` (weights + fitted preprocessing).
  - No experiment, including patience 15, beat this reference.
- **Results:**
  - 2016 spatial CV: PR-AUC 0.077 ± 0.002.
  - 2021 test: PR-AUC 0.061 [0.047, 0.082], recall in the top 1% 0.256 [0.212, 0.300].
  - The final NN ties gradient boosting and beats logistic regression and the rule of thumb.
  - The pre-declared rank-drift variant gives no benefit.
- **Known behaviour:**
  - Outputs are well-ordered scores but **not calibrated** (5–15× too high), so they are reported as tiers.
  - Blind spot: multi-lot assemblies of small residential lots.
  - The top 1% is over-concentrated in former Toronto.

## 7. Using the model (2025)
- **Tiers:** percentile tiers (Top 1%, 1–5%, 5–10%, 10–25%, rest), each labelled with its observed 2021 hit rate (8.7% / 3.0% / 1.0% / 0.34% / 0.04%). Isotonic recalibration on 2016 out-of-fold scores is a demonstration only; the 5- vs 4-year horizon leaves a +29% bias.
- **Already in progress:** parcels matched to an Active, Under Review or Built Development Pipeline project are excluded from every ranking but kept in the file.
- **Explanations:**
  - Permutation importance on the 2021 test.
  - Integrated Gradients (Captum; baseline = the average 2016 parcel) give three plain-language reasons per site.
- **Housing Demand Score** (158 neighbourhoods):
  - **Demand** = jobs within 5 km (2025 survey) ÷ homes now (2021 Census households + net units of permits issued since 1 July 2021).
  - **Supply coming** = Development Pipeline residential units (Active + Under Review) ÷ homes now.
  - **Quadrants** are split at the city medians (Undersupplied hotspot, Competitive, Quiet, Oversupplied).
  - A variant with homes on the same 5 km kernel is reported only as a robustness check (r = 0.83).
- **Land type** (current zoning, valid at forecast time):
  - `private_market`: residential, RA, CR, CRE, CL
  - `institutional`: I, IH, IE, IS, IPW, open space, utility
  - `zoning_unknown`: outside By-law 569-2013, labelled "zoning unknown, verify"
  - `residential_unknown_zone`: zoning unknown, and the parcel holds a registered rental apartment building
  - `employment`
- **Soft site:**
  - Headline rule: private market, **≥ 4 storeys (12 m)** of unused Height-Overlay height, and built FAR < 1.0.
  - `soft_site_3` (≥ 3 storeys) is secondary, because 75% of those parcels are house lots with a 10 m limit.
- **Buildable shortlist** (headline investor list): Top 5% opportunity AND soft site AND private market AND no displacement flag AND no recent construction AND not in the pipeline. It has 566 parcels (v1.1).
- **Displacement flag:** a Top 5% opportunity parcel that holds a registered rental apartment building. Buildings come from the Apartment Building Registration, located through the RentSafeTO evaluations (`RSN`). The flag is kept visible in every investor output.
- **Unknown zones stay "unknown"** rather than being guessed. Rental-building parcels stay in the lists, flagged.

**v1.1 change (2026-11-24): recent construction.**
- **Why:** the 3D Massing heights are mostly 2015 LiDAR. Sites built or under construction since then can therefore look like vacant soft sites; 1 Bloor St W, a supertall under construction, was on the v1.0 shortlist.
- **Rule:** `recent_construction` = building permits show new construction since 2016: a new-building permit (work "New Building" or type "New Building"/"New Houses") or a shoring / foundation / structural-framing / other partial permit; not an accessory structure (garage, shed, deck, pool, sign, …); not cancelled, refused or revoked; issued on or after 1 January 2016, or a new-building permit still in the active file. Permits are located by their Address Point (`GEO_ID`), falling back to the street address, then to the parcel containing the point or the nearest within 30 m.
- **Effect:**
  - 14,575 parcels are flagged (306 of the Top 1% opportunity parcels).
  - The flag removes 33 parcels from the shortlist (599 → 566): 26 with open permits, 7 closed (likely built).
  - It is shown on every site layer.
- **Information-only fields** (never removal rules):
  - `prior_ozsa_2016_2022`, with the year and status of the latest application: an OZ/SA application on the parcel itself, submitted 2016–2022. An application is not evidence of construction; e.g. 3850 Sheppard Ave E has closed 2017/2019 rezonings and is not redeveloped.
  - `new_footprint_since_2016`: the 2025 massing has a footprint ≥ 40 m² with no matching 2016 footprint. It was tested and **failed** the evidence check.
    - 0 of 10 examples looked newly built: all had 2015-LiDAR heights, so they are re-traced outlines of existing buildings.
    - It would have added only 1 shortlist parcel beyond the permit rule.
- **Not changed:** the model, the scores and every other field. The v1.0 numbers in this document are kept where they describe v1.0.

**History of earlier rules (superseded on 2026-11-24):**
- The first investor view used a 3-storey soft-site rule and a single `institutional_public` type that included non-569 land.
- Both were replaced by the rules above when the backend was frozen at `v1.0-backend`.

## 8. Front-end exports (frozen at `v1.1-backend`; first frozen at `v1.0-backend`)
- **Folder:** `outputs/app/`, documented field by field in `outputs/app/DATA_CONTRACT.md` (regenerate with `python src/data_contract.py`).
- **Files:**
  - `top_sites_2025.geojson`: top 5,000 private-market parcels plus every shortlist parcel
  - `institutional_sites_2025.geojson`
  - `zoning_unknown_sites_2025.geojson`
  - `neighbourhoods_2025.geojson`
  - `model_summary.json`
- **Format:** WGS84 (EPSG:4326), RFC 7946 GeoJSON. Coordinates are rounded to **5 decimals (about 1 m)**. Parcel outlines are simplified with a 2 m tolerance and neighbourhoods with 15 m. `web/public/data/` copies are written at 6 decimals, which does not change the 5-decimal values.

## 9. Conventions
- **Seeds:** 42 for Python, NumPy and PyTorch.
- **Environment:** `.venv` (Python 3.11), Jupyter kernel `site-finder`, pinned `requirements.txt`.
- **Git:** code, notebooks, figures and `outputs/app/` are committed. `data/`, `.venv/`, `*.pt` / `*.pth` and `site_finder_data.zip` are ignored.
- **Folders:** `data/raw` · `data/interim` · `data/processed` · `notebooks/` · `src/` · `models/` · `outputs/figures/` · `outputs/app/` · `reports/` · `docs/`.
