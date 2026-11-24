# Report facts: Toronto Site Finder

Facts, numbers, tables and figure paths, organised by report section. Every number comes from
`notebooks/site_finder.ipynb` (or from the working notebook named in brackets).

---

## 1. Problem
- **Target:** a parcel receives a rezoning (OZ) or site plan (SA) application within the label window. Features describe the parcel *before* the snapshot date (31 Dec).
- **Snapshots:**

| Snapshot | Features as of | Massing | Label window | Role | Parcels | Positives | Rate |
|---|---|---|---|---|---|---|---|
| 2016 | 31 Dec 2016 | 2016 | 2017–2021 (5 yrs) | train + spatial CV | 468,561 | 2,063 | 0.440% |
| 2021 | 31 Dec 2021 | 2019 (stale by 2 yrs) | 2022–2025 (4 yrs) | test, once | 468,393 | 1,589 | 0.339% |
| 2025 | 31 Dec 2025 | 2025 | unknown | forecast | 468,921 | — | — |

- **Second question:** where are homes most needed? Answered by the Housing Demand Score (jobs per home) and a demand vs supply-coming quadrant over 158 neighbourhoods.

## 2. Data
- **Raw data:** 36 datasets, 2.2 GB in `data/raw`. All are open; sources and licences are in README.md.
- **Coordinates:**
  - Development Applications X/Y are **NAD27 / MTM 10 (EPSG:2019)**, not NAD83 (EPSG:2952).
  - Evidence: 1,182 applications matched to a Heritage Register address. The median distance is **17.2 m** under EPSG:2019 vs **221.7 m** under EPSG:2952.
  - 82.1% vs 74.3% of OZ/SA applications fall inside a parcel.
  - The 2019 and 2025 massing files are EPSG:3857 despite "WGS84" in their names.
- **Universe funnel:**

| Step | Parcels | Removed |
|---|---|---|
| All parcels (after geometry repair) | 498,560 | — |
| Drop CONDO parcels | 494,781 | 3,779 |
| Drop RESERVE strips | 491,790 | 2,991 |
| Drop open-space zones | 486,823 | 4,967 |
| Drop utility / transportation zones | 486,239 | 584 |
| Drop lots < 100 m² | 470,252 | 15,987 |
| [2016] drop parcels with OZ/SA 2014–2016 | 468,561 | 1,691 |
| [2021] drop parcels with OZ/SA 2019–2021 | 468,393 | 1,859 |

- **Label matching:**
  - 21,229 usable OZ/SA address points; 748 rows have no X/Y and 35 fall outside Toronto.
  - 76.8% lie inside a parcel; 99.6% match within 15 m, **99.9% within 30 m (the rule)** and 100% within 50 m.
- **Assemblies:** 17 of the 1,427 positive applications in 2016 cross neighbourhood boundaries. Merging neighbourhood blocks by application gives 141 → 128 blocks.
- **Applications per year** (distinct OZ/SA):
  - 2016: 403; 2017: 278; 2018: 311; 2019: 337; 2020: 355
  - 2021: 546; 2022: 604 (peak)
  - 2023: 285; 2024: 280; 2025: 325
- **Positive rate by lot area (2016 / 2021):**
  - 100–300 m²: 0.31% / 0.20%
  - 300–500 m²: 0.18% / 0.15%
  - 500–1,000 m²: 0.20% / 0.23%
  - 1,000–2,000 m²: 1.64% / 1.12%
  - 2,000–5,000 m²: 4.46% / 2.82%
  - ≥ 5,000 m²: 6.00% / 4.82%
- **Positive rate by current zone (2016):**
  - residential (424,482 parcels): 0.11%
  - CR: 4.22%; RA: 4.92%; CRE: 11.9%
  - not in By-law 569-2013: 3.22%; institutional: 5.79%; employment: 2.15%
- **Rebuild check:** a full rebuild from raw (`src/prepare.py`, 974 s) reproduces all three feature files exactly.
- **Figures:**
  - `outputs/figures/final_applications_per_year.png`
  - `outputs/figures/final_positives_map.png`
  - `outputs/figures/02_lot_area_hist.png`

## 3. Approach
- **Features:** 29 in 7 groups.
  - **lot (4):** area, perimeter, compactness, frontage
  - **built_form (7):** building count, coverage, max and mean height, floors, FAR, no-building flag
  - **transit (2):** distance to a station open at the snapshot; distance to one open or under construction
  - **location (1):** distance to Union Station
  - **constraints (3):** heritage; TRCA flag and share
  - **activity (7):** OZ/SA within 250 / 500 m; demolition and new-building permits within 250 / 500 m; net units within 500 m (all over the 5 years before the snapshot)
  - **demand (5):** jobs within 5 km; neighbourhood population growth, dwelling growth, renter share, density
- **Univariate AUC (2016):** lot perimeter 0.701, frontage 0.701, area 0.698.
- **Leakage rules:**
  1. Date-filter every source.
  2. Zoning quarantined.
  3. MTSA quarantined.
  4. Current parcels documented as a limitation.
  5. Transforms fitted on training rows only.
  6. Test loaded once, after the plan commit "Pre-registered 2021 test plan" (`593095f`).
- **Preprocessing:** log1p of skewed features, signed log of net units, median fill, standardisation; all fitted on 2016 training rows.
- **Network:**
  - Linear(29→128) → BatchNorm1d → LeakyReLU(0.01) → Dropout(0.3) → Linear(128→64) → BatchNorm1d → LeakyReLU → Dropout(0.3) → Linear(64→1).
  - Xavier-uniform initialisation; **12,545 parameters**.
- **Training:**
  - `BCEWithLogitsLoss`, `pos_weight = √(neg/pos) ≈ 15`. Full balancing would be ≈ 225.
  - Adam, lr 1e-3, batch 1,024, ≤ 50 epochs.
  - Early stopping on inner-validation PR-AUC (15% of training neighbourhoods; patience 5). Best epochs per fold: 2, 3, 6, 11, 4.
  - Seed 42. CPU training is deterministic: the re-run CV matches the log exactly.
- **Validation:** 5 folds, `StratifiedGroupKFold` on 128 merged neighbourhood blocks.
  - Folds hold 92,708–95,058 parcels and 399–435 positives each.
- **Metrics:** PR-AUC (primary); ROC-AUC, P@100, P@500, recall in the top 1%, application-level recall in the top 1%.
- **Figures:**
  - `outputs/figures/final_model_architecture.png`
  - `outputs/figures/final_learning_curves.png`

## 4. Experiments and results
**Baselines (2016 spatial CV, mean of 5 folds):**

| Model | PR-AUC | ± SD | ROC-AUC | P@100 | Recall top 1% | App recall top 1% | Lift |
|---|---|---|---|---|---|---|---|
| Rule of thumb | 0.0440 | 0.0095 | 0.780 | 0.160 | 0.178 | 0.297 | 10.0 |
| Logistic regression | 0.0677 | 0.0185 | 0.867 | 0.170 | 0.233 | 0.367 | 15.4 |
| Gradient boosting | 0.0714 | 0.0194 | 0.877 | 0.166 | 0.243 | 0.393 | 16.2 |
| NN, no class weight | 0.0720 | 0.0140 | 0.875 | 0.166 | 0.237 | 0.399 | 16.3 |
| **NN, √ weight (reference)** | **0.0767** | 0.0160 | 0.883 | 0.160 | 0.256 | 0.424 | 17.4 |
| NN, full weight | 0.0769 | 0.0186 | 0.882 | 0.186 | 0.250 | 0.420 | 17.5 |

**Decision rule:** a change is real only if it wins ≥ 4/5 folds AND ΔPR-AUC > 0.0019 (the seed noise).

**Group A: noise.** Seeds 1–3 score 0.0783 / 0.0782 / 0.0785 against REF 0.0767; seed noise is 0.0019. Fold splits score 0.0742 / 0.0775 / 0.0779; fold noise is 0.0017.

**Group B: anti-overfitting** (ΔPR-AUC, folds won, verdict):

| Change | ΔPR-AUC | Folds won | Verdict |
|---|---|---|---|
| lr 3e-4 | −0.0039 | 0/5 | loss |
| lr 1e-4 | −0.0056 | 1/5 | loss |
| AdamW wd 1e-4 | −0.0011 | 1/5 | none |
| AdamW wd 1e-3 | −0.0008 | 2/5 | none |
| dropout 0 | −0.0038 | 1/5 | loss |
| dropout 0.5 | −0.0007 | 1/5 | none |
| 64→32 | −0.0019 | 1/5 | loss |
| 256→128 | −0.0037 | 1/5 | loss |
| 128→64→32 | −0.0019 | 1/5 | loss |
| batch 512 | −0.0056 | 1/5 | loss |
| batch 2048 | −0.0053 | 0/5 | loss |

**Group C: imbalance.**
- 1:20 undersampling: −0.0037, 1/5, loss.
- Assembly weights: +0.0005, 2/5, no clear effect; P@100 0.160 → 0.188, application recall 0.424 → 0.436.

**Group D: drop one group:**

| Without | ΔPR-AUC | Folds won | Verdict |
|---|---|---|---|
| lot | −0.0298 (−39%) | 0/5 | loss |
| activity | −0.0156 (−20%) | 0/5 | loss |
| built_form | −0.0053 | 0/5 | loss |
| transit | −0.0035 | 1/5 | loss |
| constraints | −0.0044 | 2/5 | none |
| location | −0.0014 | 2/5 | none |
| demand | +0.0003 | 3/5 | none |
| activity only | PR-AUC 0.0294 | — | — |

**Group E: leakage (added back):**

| Added | ΔPR-AUC | Folds won | Verdict |
|---|---|---|---|
| All zoning | **+0.0144 (+19%; 0.0767 → 0.0911)** | 5/5 | — |
| zoning_category | +0.0145 | 5/5 | — |
| allowed height | +0.0090 | 5/5 | — |
| height gap | +0.0098 | 4/5 | — |
| FAR gap | +0.0032 | 3/5 | — |
| FSI | +0.0001 | — | — |
| not_in_bylaw | −0.0005 | — | — |
| MTSA group | +0.0012 (+1.6%) | 3/5 | — |
| mtsa_in | +0.0027 | 4/5 | — |
| mtsa_dist | −0.0045 | — | — |

**Group F: random vs spatial folds.**
- PR-AUC 0.1001 vs 0.0767 (**+31%**); ROC-AUC 0.931 vs 0.882; P@100 0.222 vs 0.160 (+39%).
- 494 of 1,427 applications (35%) are split across random folds.

**Group G and patience checks.**
- Rank drift variant: +0.0004, 3/5, none.
- Patience 15 at lr 1e-3: +0.0021, 1/5, none.
- Patience 15 at lr 3e-4: −0.0046, 0/5, loss.

**Final configuration = the reference.** None of the 14 tuning changes in Groups B, C and G beat it.

**2021 test** (once; 95% CIs from 1,000 neighbourhood bootstraps):

| Model | PR-AUC [95% CI] | Recall top 1% [95% CI] | ROC-AUC | P@100 | P@500 | App recall | Lift |
|---|---|---|---|---|---|---|---|
| **NN_final** | **0.0608 [0.0465, 0.0815]** | **0.256 [0.212, 0.300]** | 0.914 | 0.16 | 0.152 | 0.422 | 17.9 |
| NN_rank | 0.0585 [0.0458, 0.0779] | 0.266 [0.218, 0.304] | 0.911 | 0.11 | 0.138 | 0.435 | 17.2 |
| NN_no_lot | 0.0391 [0.0283, 0.0538] | 0.187 [0.151, 0.224] | 0.880 | 0.12 | 0.084 | 0.297 | 11.5 |
| rule | 0.0330 [0.0274, 0.0405] | 0.174 [0.143, 0.210] | 0.828 | 0.10 | 0.086 | 0.283 | 9.7 |
| logreg | 0.0482 [0.0392, 0.0605] | 0.224 [0.180, 0.267] | 0.904 | 0.10 | 0.086 | 0.353 | 14.2 |
| hgb | 0.0602 [0.0474, 0.0745] | 0.252 [0.215, 0.289] | 0.913 | 0.16 | 0.144 | 0.401 | 17.7 |

- **Paired differences (NN_final minus):**

| Compared with | ΔPR-AUC [95% CI] | NN_final better in |
|---|---|---|
| hgb | +0.0012 [−0.0096, +0.0146] | 57% |
| logreg | +0.0130 [+0.0036, +0.0243] | 99.7% |
| rule | +0.0283 [+0.0133, +0.0480] | — |
| NN_rank | +0.0016 [−0.0033, +0.0074] | — |
| NN_no_lot | +0.0224 [+0.0139, +0.0329] | — |

- **CV vs test (NN_final):** PR-AUC 0.0767 → 0.0608; positive rate 0.0044 → 0.0034; **lift 17.4 → 17.9**; recall top 1% 0.256 → 0.256; application recall 0.424 → 0.422.
- **Confusion matrix (top 1% = 4,684 parcels):** TP 406, FN 1,183, FP 4,278, TN 462,526. Precision 8.7% (26× the base rate); recall 25.6%.
- **Calibration (deciles):** the actual rate rises from 0 to 2.55%; predicted / actual ratio is 2–15 (top deciles 13.5–15.1).
- **By former municipality:**

| Municipality | Share of sites | Share of top-1% flags | Recall |
|---|---|---|---|
| former Toronto | 41% | 60% | 0.386 |
| North York | 25% | 16% | 0.142 |
| Etobicoke | 12.5% | 8% | 0.167 |
| Scarborough | 11.6% | 12% | 0.239 |
| York | 8.7% | 2.8% | 0.094 |
| East York | 1.6% | 1.9% | 0.360 |

- **By application size (application recall in top 1%):** 1 parcel 0.462 (732 applications); 2–4 parcels 0.372 (293); 5–9 parcels 0.283 (92); 10+ parcels 0.286 (14).
- **Examples:**
  - Best hits: 104 Bond St (U of T, 25 parcels), 1800 Yonge St, 15 Richmond St E (71 storeys), 630 Sheppard Ave E / 2901 Bayview.
  - Misses: 286 Lawrence Ave (2 parcels), 3925 Bloor St W (2), 26–34 Nipigon Ave (5), 4690 Dundas St W (2).
- **Figures:**
  - `outputs/figures/final_experiments_overview.png`
  - `outputs/figures/05_group_importance.png`
  - `outputs/figures/final_hits_misses.png`
  - `outputs/figures/06_calibration.png`

## 5. Using the model
- **Tiers (2021 hit rates):**

| Tier | Parcels | Sites | Hit rate | Lift | Share of all sites |
|---|---|---|---|---|---|
| Top 1% | 4,684 | 406 | 8.67% | 25.6× | 25.6% |
| 1–5% | 18,736 | 557 | 2.97% | 8.8× | 35.1% |
| 5–10% | 23,420 | 233 | 0.99% | 2.9× | 14.7% |
| 10–25% | 70,259 | 238 | 0.34% | 1.0× | 15.0% |
| Rest | 351,294 | 155 | 0.04% | 0.13× | 9.8% |

- **Isotonic demo** (fitted on 2016 out-of-fold scores, checked on 2021):
  - Mean predicted: raw 0.0439, isotonic 0.0044, actual 0.0034.
  - Brier: raw 0.01644, isotonic 0.00330, predicting the base rate 0.00338.
- **2025 forecast:**
  - 468,921 parcels scored; 3,289 already in the pipeline (1,497 Active, 581 Under Review, 1,211 Built).
  - Top 1% opportunity parcels: **3,938** = 1,940 private market + 1,683 institutional / public / non-569 + 315 employment.
- **Permutation importance (2021 test; base PR-AUC 0.0608):**
  - Groups: lot −0.0471 (77%), activity −0.0281 (46%), built_form −0.0094 (15%), demand −0.0043 (7%), location −0.0021 (3%), constraints 0.0000, transit −0.0001.
  - Top single features: lot_perimeter −0.0122, act_ozsa_250m −0.0113, lot_frontage −0.0074, lot_area −0.0074, bf_far −0.0057.
- **Integrated Gradients** (top 5,000 opportunity parcels): completeness error median 0.015 logit (0.17% relative). Share with each reason among their 3 reasons:

| Reason | Share |
|---|---|
| lot size | 82.9% |
| applications within 500 m | 70.4% |
| net homes nearby | 39.3% |
| existing density | 36.1% |
| height | 19.2% |
| buildings | 15.2% |
| lot shape | 13.6% |
| neighbourhood density | 11.4% |
| transit | 4.7% |

- **Investor view.** Land type comes from current zoning: private_market = residential / RA / CR / CRE / CL; institutional_public = institutional zones + parcels outside By-law 569-2013.

| | Parcels | Soft sites (≥3 storeys, FAR < 1) | Soft sites (≥4 storeys) | Displacement flag |
|---|---|---|---|---|
| Main list (private market) | 441,011 | 6,961 | 1,541 | 2,029 |
| In Top 1% | 1,940 | 180 | 126 | 446 |
| In Top 5% | 13,101 | 1,325 | 606 | 2,029 |

  - Soft-site threshold check: 75% of rule-passing parcels are low-rise house lots (10 m limit). With ≥ 4 storeys that share is 32%.
  - Height limit is mapped for 94.6% of private-market parcels; 80% of RA parcels are missing it.
  - Partnership list: 19,063 parcels, 1,683 in the Top 1%, of which 1,649 are non-569 land and 34 are institutional zones.
- **Top 10 private-market sites (2025):**

| # | Address | Neighbourhood | Lot m² | Built FAR | Unused height (m) | Flags |
|---|---|---|---|---|---|---|
| 1 | 275 Shuter St | Moss Park | 40,854 | 1.96 | −39 | displacement |
| 2 | 20 Charles St E | Church-Wellesley | 3,508 | 3.56 | 15 | |
| 3 | 120 Davisville Ave | South Eglinton-Davisville | 15,283 | 1.30 | −4 | |
| 4 | 28 Wood St | Church-Wellesley | 16,554 | 5.01 | 1 | |
| 5 | 15 Dundonald St | Church-Wellesley | 4,203 | 5.77 | −37 | displacement |
| 6 | 241 Wellington St W | Wellington Place | 5,099 | 0.20 | 19 | soft site |
| 7 | 43 Wellesley St E | Church-Wellesley | 3,153 | 9.21 | −2 | |
| 8 | 524 Church St | Church-Wellesley | 3,320 | 6.48 | −5 | |
| 9 | 60 Simcoe St | Wellington Place | 9,287 | 9.81 | 49 | |
| 10 | 381 Richmond St E | Moss Park | 4,095 | 1.07 | 84 | |

  Typical reasons: "large lot (top 1–2%)", "30–49 development applications within 500 m", "+2,000–3,500 net new homes permitted within 500 m".
- **Housing Demand Score:**
  - Demand = jobs within 5 km (2025 survey) / homes now (2021 households + net units of permits issued since 1 Jul 2021).
  - Supply coming = pipeline Active + Under Review residential units / homes now.
  - 2,310 of 2,391 pipeline projects are located. Robustness: r = 0.83 with the 5 km-kernel homes variant, and 91% of neighbourhoods fall in the same demand half.

| Quadrant | Neighbourhoods | Top 1% (all) | Top 1% (private market) | Median demand | Median supply |
|---|---|---|---|---|---|
| Undersupplied hotspot | 35 | 387 | 149 | 6.38 | 0.12 |
| Competitive | 44 | 2,214 | 1,456 | 4.74 | 0.77 |
| Quiet | 44 | 425 | 123 | 0.51 | 0.10 |
| Oversupplied | 35 | 910 | 212 | 0.54 | 0.68 |

  - **Highest-demand hotspots:** University (69.9 jobs per home), Cabbagetown-South St. James Town (36.7), Playter Estates-Danforth (28.0), Trinity-Bellwoods (26.1), Palmerston-Little Italy (25.2), North Riverdale (25.2), Blake-Jones (23.0), Casa Loma (22.5).
  - **Top private-market hotspot sites:** 2290 and 2280 Dundas St W (Roncesvalles, ~17,800 m² each), 3080 Yonge St (Lawrence Park North), 140 Carlton St (displacement), 20 West Lodge Ave (displacement), 73 Oakvale Ave (Blake-Jones, 26,370 m², FAR 0.06).
- **Exports (`outputs/app/`):** top_sites_2025.geojson 4.5 MB (≈ 0.6 MB gzipped); institutional_sites_2025.geojson 1.0 MB; neighbourhoods_2025.geojson 0.18 MB; model_summary.json.
- **Figures:**
  - `outputs/figures/final_calibration.png`
  - `outputs/figures/final_forecast_2025.png`
  - `outputs/figures/final_permutation_importance.png`
  - `outputs/figures/final_demand_quadrant.png`
  - `outputs/figures/07_investor_view.png`

## 6. Limitations
1. **Current parcels:** no historical parcel fabric or creation date; checked in every Property Boundaries version, whose fields are OBJECTID, F_TYPE, PARCELID, FEATURE_TYPE and STATEDAREA. Lot features carry the most weight (−39% CV, −36% test, 77% permutation).
2. **Labels are any OZ/SA application.**
   - Non-residential share of positive applications: 21.6% (2016) and 17.4% (2021); unknown 3.1% and 4.6%.
   - Parcel level: 14.7% and 15.0%.
   - Classification source: pipeline 57–61%, description keywords 34–40%.
   - Application recall in the top 1%: residential 0.43, non-residential 0.37.
3. **Current zoning:** in the model it would leak (+19%), so it is used only in the investor view. Non-569 land includes private towers (e.g. 136 Isabella St).
4. **Jobs data** cover only Secondary Plan Areas (2016: Downtown 511,200 jobs + 32 SPAs; 2025: 51 SPAs), so suburban demand is understated.
5. **Outputs are uncalibrated:** 5–15× too high, so they are reported as tiers.
6. **2021 snapshot uses 2019 massing.** The 2016 Census and Employment Survey were published in 2017; this is a documented exception.
7. **Blind spot:** small-lot assemblies; inner suburbs (York recall 0.09, North York 0.14).
8. **Height limit missing** for 80% of RA parcels, so soft sites are understated there.

## 7. Ethics
- **Displacement:**
  - 3,611 registered rental buildings; 3,503 located via RentSafeTO evaluations (RSN); 3,185 on universe parcels.
  - Share of opportunity parcels holding one: Top 1% 13.1% (517 parcels, 91,005 units); 1–5% 9.8% (1,731 parcels, 154,065 units); 5–10% 1.75%; 10–25% 0.38%; rest 0.01%.
  - **Flag: 2,248 Top 5% parcels, 245,070 rental units** (446 Top 1% parcels in the private-market list).
- **Equity (2021 test, income quintiles of 158 neighbourhoods; median household income 2020):**

| Quintile | Median income | Share of parcels | Share of sites | Share of top-1% flags | Recall | False-alarm rate |
|---|---|---|---|---|---|---|
| Q1 | $68,500 | 12.5% | 26.6% | 33.0% | 0.400 | 2.37% |
| Q2 | $78,000 | 19.6% | 24.7% | 17.1% | 0.161 | 0.81% |
| Q3 | $85,000 | 20.6% | 16.9% | 20.5% | 0.280 | 0.92% |
| Q4 | $92,500 | 20.1% | 14.5% | 18.9% | 0.265 | 0.88% |
| Q5 | $108,500 | 27.2% | 17.4% | 10.5% | 0.138 | 0.36% |

  - Recall gap Q1 − Q5: +0.262 (95% CI +0.115 to +0.402, 500 bootstraps).
- **Figures:** `outputs/figures/final_displacement.png`.
- **Process safeguards:**
  - Pre-registered test plan committed before the test was loaded.
  - Leakage quarantine with measured inflation.
  - Displacement flag kept in every investor export.
  - Tiers instead of overconfident probabilities.
