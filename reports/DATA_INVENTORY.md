# Data inventory — what we have vs. the outline

*Toronto Site Finder · produced 2026-11-22 from `notebooks/01_data_inventory.ipynb` (all numbers come from that notebook).*

## 1. Summary

| Outline dataset | Status | File(s) in `data/raw/` |
|---|---|---|
| Development Applications | ✅ present | `Development Applications (1).csv` |
| Property Boundaries | ✅ present | `Property Boundaries (wgs84) - geojson/PROPERTY_BOUNDARIES_WGS84_geojson.json` |
| 3D Massing 2016 / **2021** / 2025 | ⚠ **2016, 2019, 2025** — no 2021 | `3DMassingShapefile_{2016,2019,2025}_WGS84/` |
| School of Cities FAR | ✅ present | `toronto_far.csv` |
| Zoning Area + Height Overlay | ✅ present | `Zoning Area - 4326.geojson`, `Zoning Height Overlay - 4326.geojson` |
| Zoning Lot Coverage (optional) | ❌ missing | — |
| Major Transit Station Areas | ✅ downloaded | `mtsa_2025.geojson` (120 areas, as expected) |
| Transit stations (TTC GTFS, GO) | ✅ downloaded → `data/interim/stations.csv` | `ttc_gtfs/`, `go_train_stations/`, `ttc_subway_shapefile/` |
| Building permits (3 files) | ⚠ active downloaded; 2 cleared files to be added by student | `building_permits_active.csv` |
| Address Points | ✅ downloaded | `address_points.csv` (525,035 rows) |
| Committee of Adjustment | ✅ downloaded (not in Dev Apps: no CO/MW types there) | `committee_of_adjustment.csv` |
| Heritage Register | ✅ present | `Heritage Register Data/HRAPQ32026_OpenData.shp` |
| TRCA Regulation Limit 2025 | ✅ downloaded | `trca_regulation_limit_2025.geojson` (6,307 polygons) |
| Neighbourhood Profiles 2016, 2021 | ✅ present (+ 2011 bonus) | `neighbourhood-profiles-{2011,2016}-140-model.csv`, `…-2021-158-model.xlsx` |
| Neighbourhood boundaries (158 + historical 140) | ✅ downloaded | `neighbourhoods_158.geojson`, `neighbourhoods_140.geojson` |
| Employment Survey tables | ⚠ present, but geographies differ from outline | 2016 & 2020 (zipped), 2024, 2025 `.xlsx` + 2025 Bulletin PDF |
| Secondary Plan boundaries (current + 2017) | ✅ downloaded | `secondary_plans_current.geojson`, `secondary_plans_2017.geojson` |
| Employment Area boundaries | ❌ not needed (jobs feature uses 2016 SPAs + Centres only) | — |
| Development Pipeline | ✅ present (no coordinates) | `Development Pipeline.csv` |

The outline `.docx` itself is not in the project folder (a PDF copy was provided in chat).

## 2. Dataset by dataset

### Development Applications (labels)
- 26,713 rows but only **8,639 unique applications**: one row per address. Median 1 row per application, max 184.
- Types (rows): OZ 11,767 · SA 10,330 · CD 2,703 · SB 1,239 · PL 674.
- Dates are complete, spanning **2008-01-04 → 2026-11-05**. OZ+SA applications per year run from about 280 to 600.
- Positives per label window (unique OZ/SA applications, before the parcel join):
  - **2017–2021: 1,830** (train/val window)
  - **2022–2025: 1,498** (test window)
  - Exclusion windows (3 years before each snapshot): 2013–15 has 1,025; 2018–20 has 1,006.
- **CRS surprise:** X/Y are **NAD27 / MTM zone 10 (EPSG:2019)**, not lat/lon.
  - Check used: 1,182 applications share an address with a Heritage Register point. Under EPSG:2019 they sit a median 17 m from that point, versus 222 m under NAD83 (EPSG:2952).
  - Using the wrong CRS would shift every label about 220 m.
- 96.8% of rows have usable X/Y. Of the rest, 845 are null or zero, and **44 have garbage values** outside Toronto (e.g. Y ≈ 318,000).
- Only **82% of OZ/SA applications fall strictly inside a parcel** polygon. The rest probably sit on road allowances or gaps between parcels.
- Many SA rows reference an earlier OZ application (`PARENT_FOLDER_NUMBER`): one project often produces an OZ and then an SA.
- 3,228 of 7,070 OZ/SA applications list several addresses, each with its own X/Y. An assembled site therefore maps to several parcels.
- `STATUS` has whitespace variants (`'Under Review '` vs `'Under Review'`).
- The contact columns (name, phone, email) are 72% empty and are not needed.

### Property Boundaries (unit of analysis)
- **498,560 parcels**, EPSG:4326, Polygon/MultiPolygon. 12 geometries are invalid (fixable with `make_valid`).
- The only attributes are `OBJECTID` and `F_TYPE`:
  - **COMMON** 491,790
  - **CONDO** 3,779
  - **RESERVE** 2,991 (tiny strips, median 14 m²)
- **No land-use column.** Parks, cemeteries and hydro corridors are not flagged here. Roads don't seem to be parcels at all, since there is no road type.
- Area of COMMON parcels in m² (UTM 17N):
  - percentiles: 1% = 24 · 5% = 124 · median 390 · 95% = 1,373
  - maximum: 2.0 km²

### School of Cities FAR
- 498,930 rows, keyed by `OBJECTID`, which **matches Property Boundaries**. 99.4% of parcels have a value.
- FAR distribution: median 0.58, 99th percentile 3.2, maximum 85.9. The maximum is an outlier to cap.

### 3D Massing
| | 2016 | 2019 | 2025 |
|---|---|---|---|
| Buildings | 398,634 | 421,565 | 428,184 |
| CRS | EPSG:4326 | **EPSG:3857** | **EPSG:3857** |
| Height column | `EleZ` (single height) | `MAX_HEIGHT`, `AVG_HEIGHT`, `MIN_HEIGHT` | same as 2019 |
| Median / max height | 4.8 m / 443 m | max 9.2 m / avg 5.5 m (median) | similar |

- `Elevation` and `HEIGHT_MSL` are heights above sea level. `Z` and `SURF_ELEV` are ground elevation. Don't use these as building height.
- File names say "WGS84", but 2019 and 2025 are in **Web Mercator**. Reproject explicitly.
- **About 97% of 2019 and 2025 heights are "Lidar-Derived", from 2015 LiDAR** (per the metadata). Only buildings added from site plans or developer 3D models carry newer heights. Footprints are updated between releases; heights mostly are not.
- 2025 has about 3,000 rows with `HEIGHT_MSL = 0`. 2019 and 2025 have 11k and 18k rows with `MAX_HEIGHT = 0`.

### Zoning Area + Height Overlay
- 11,719 zoning polygons.
- **Broad zone category:** `GEN_ZONE` has 9 codes; `ZN_ZONE` has 26 labels.
  - Residential: RD, R, RM, RS, RT, RA, RAC
  - Commercial-residential: CR, CL, CRE
  - Open space: O, OR, ON, OC, OG, OM
  - Utility: UT
  - Employment: E, EH, EL, EO
  - Institutional: I, IPW, IH, IE, IS
- **Density:** `FSI_TOTAL` is the permitted FAR, but it is −1 or NaN on about 75% of polygons. It is only populated in mixed-use and apartment zones (median 2.0, max 30). `DENSITY` and `UNITS` cover low-rise zones.
- **Exceptions:** `ZN_EXCPTN` is "Y" on **75%** of polygons (8,852). Details are in `EXCPTN_NO` and `ZBL_EXCPTN`. Per the outline, drop the details.
- `COVERAGE` is 100% empty. `-1` means "not applicable" in most numeric columns.
- **Parks and utility land can be excluded through zoning:** open-space zones (`GEN_ZONE` 1) and utility zones (`GEN_ZONE` 2).
- **Height Overlay:** 2,528 polygons. `HT_LABEL` is the allowed height in metres (4–137, median 11). `HT_STORIES` is 55% missing.

### Heritage Register
- 12,332 **points** with statuses Part V 7,280 · Listed 3,484 · Part IV 1,568.
- **Has `LISTED` / `DESIGNATED` dates**, so the flag can be time-filtered. 8,657 properties were on the register before 2016 and 10,415 before 2021.
- The `X_COORDINA`/`Y_COORDINA` columns don't match the geometry (≈3 km off as EPSG:2952). Use the point geometry.

### MTSA and TRCA (downloaded by `src/download.py`)
- **MTSA:** 120 polygons, 2 types in `MTSA_TYPE`, includes `STATION_NAME`. Its X/Y columns are NAD83 MTM 10 (EPSG:2952), accurate to within 1 m. This differs from Development Applications.
- **TRCA:** 6,307 polygons. They extend beyond Toronto (lon −80.0 → −79.0), so clip to the city. `criteria_layers_contribution` describes the hazard type.

### Neighbourhood Profiles
- **2016 = 140-neighbourhood model**, 2,383 characteristics. **2021 = 158-neighbourhood model**, 2,603 characteristics plus a metadata sheet. 2011 (140 model) is also present.
- Wide format: one row per characteristic, one column per neighbourhood. Numbers in 2016 are strings with commas.
- Rows needed for the Housing Demand Score exist:
  - Total private dwellings
  - Owner and Renter households, from tenure
  - shelter cost rows
- 2016 and 2021 use **different neighbourhood boundaries**, and neither boundary file is present.

### Toronto Employment Survey
| Year | Secondary Plan Areas | Employment Areas |
|---|---|---|
| 2016 | **32** SPAs (Table 5) | only 4 districts × Core/General (Table 6) |
| 2020 | **none** | 11 PSEZ zones (Table 5) |
| 2024 | **51** SPAs (Table 7) | city-wide NAICS only |
| 2025 | **51** SPAs (Table 7) | city-wide NAICS only |

- Every year also covers Downtown and the 4 Centres. The 2025 Table 4 gives **city-wide 2021** totals by category.
- The outline's **"23 Areas of Employment" exist in no table.**
- **2020 has no Secondary Plan Area table**, although the outline planned to use 2020 jobs for the 2021 snapshot.
- 2016 covers only 32 SPAs; 2024/25 cover 51.

### Development Pipeline
- 2,391 projects: Active 1,089 · Under Review 655 · Built 647.
- 927,532 proposed residential units in total; 124k of them are "Built".
- Dates received run from 1995 to 2026-05.
- **No coordinates or neighbourhood**, only address and ward. However, **96.8%** of `Application Number`s match Development Applications, which do have X/Y. We can locate pipeline projects through that match without Address Points.

## 3. Surprises (contradictions with the outline)
1. **No 2021 massing.** The files are 2016, 2019 and 2025.
2. **Seven datasets missing:**
   - transit stations
   - building permits
   - Address Points
   - Committee of Adjustment
   - neighbourhood boundaries
   - SPA / Employment Area boundaries
   - lot coverage (optional)
3. **Employment geographies differ.** There are no 23 Areas of Employment, no SPA table in 2020, and only 32 SPAs in 2016.
4. **Neighbourhood model changes between snapshots:** 140 in 2016, 158 in 2021.
5. **CRS traps:**
   - Development Applications use NAD27 MTM10 (EPSG:2019).
   - Massing 2019/2025 use EPSG:3857.
   - MTSA X/Y use NAD83 MTM10.
   - Heritage X/Y are unreliable.
6. **Massing heights are mostly 2015 LiDAR** in every release, so change in height between snapshots is understated.
7. **Property Boundaries have no land-use field.** Parks and utilities must come from current zoning.

## 4. Update 2026-11-22 — downloads, stations, universe, labels

Decisions are recorded in `docs/DECISIONS.md`. Downloads come from `src/download.py`, stations from `src/stations.py`, and the universe and labels from `notebooks/02_universe_and_labels.ipynb`.

### New downloads
- **Committee of Adjustment:** 34,342 rows (MV 31,551 · CO 2,791). These have **addresses only**, so geocoding through Address Points will be needed.
  - ⚠ Coverage effectively **starts in 2016**: only 345 records fall before 2016, and about 1,500–4,600 per year from 2016 on.
  - So "CoA activity in the 5 years before 2016" is close to empty, while the same feature for 2021 is fully populated. The two snapshots would not be comparable.
- **Active permits:** 195,848 rows. `GEO_ID` matches Address Points `ADDRESS_POINT_ID` for **90.9%** of them. Application dates go back to the 1980s, but this file holds only permits that are still active.
- **GO Train stations:** the file dates from **2014** (63 stations). Downsview Park GO (opened 2017) was added by hand at the location of the Downsview Park subway station.
- **TTC:** the current GTFS includes Lines 1, 2 and 4 (subway) and Lines 5 and 6 (LRT).
  - **Line 3 Scarborough RT** closed in 2023, so it is absent from the GTFS. Its stations were recovered from GTFS bus stops at the former stations; **Ellesmere** was entered by hand.
  - All 5 lie within 20 m of the Line 3 track in the TTC subway shapefile.

### `data/interim/stations.csv` (186 rows)
- Columns: name, mode (subway / lrt / srt / go), line, lat, lon, opening_year, closing_year.
- `opening_year` is blank for stations open before 2016.
- Dated stations: see the table in section 5, question 1.

### Massing: post-2015 buildings in the 2025 file
- **8,889 footprints** in the 2025 file are new since 2016. Of these, 36% have a LiDAR height source; 53% come from site plans or developer 3D models, and 11% from photogrammetry.
- **`MAX_HEIGHT = 0` for 69% of new buildings, but `AVG_HEIGHT` is populated** (median ≈ 14 m). So the heights are *estimated*, not missing.
  - Rule for features: height = `max(MAX_HEIGHT, AVG_HEIGHT)`.
- Only **11%** of 2016-snapshot positives with a 2017–18 application show a new footprint in 2025. The massing lags construction by years.

### Universe funnel (snapshot date = 31 Dec of the snapshot year)
| Step | Parcels | Removed |
|---|---|---|
| All parcels (12 invalid geometries repaired) | 498,560 | |
| drop CONDO | 494,781 | 3,779 |
| drop RESERVE strips | 491,790 | 2,991 |
| drop open-space zones | 486,823 | 4,967 |
| drop utility & transportation (UT) zones | 486,239 | 584 |
| drop lots < **100 m²** | 470,252 | 15,987 |
| **2016:** drop OZ/SA in 2014–2016 | **468,561** | 1,691 |
| **2021:** drop OZ/SA in 2019–2021 | **468,393** | 1,859 |

- 25,749 parcels (5%) are **not covered by Zoning By-law 569-2013** (`not_in_bylaw`). They are kept, with an unknown zone.

### Labels
| | 2016 snapshot | 2021 snapshot |
|---|---|---|
| Label window | 2017–2021 | 2022–2025 |
| Positive parcels | **2,063** | **1,589** |
| Positive rate | **0.44%** | **0.34%** |
| OZ/SA applications in window | 1,827 | 1,494 |
| … reaching a universe parcel | 1,427 | 1,131 |
| … lost: parcel had OZ/SA in the 3 years before | 266 | 311 |
| … lost: condo / open-space / UT / sliver | 131 | 50 |
| … lost: no parcel within 30 m | 3 | 2 |
| Positives with >1 application (mostly OZ + SA) | 737 | 578 |
| Applications touching >1 parcel (assemblies) | 558 (39%) | 399 (35%) |
| Share of positive parcels coming from an assembly | 70% | 69% |
| Largest assembly | 104 parcels (`21 180550 ESC 20 OZ`) | 25 parcels |

**Point matching (all 21,229 usable OZ/SA address points, all years):**
| Points within … of a parcel | Count | Share |
|---|---|---|
| inside a parcel | 16,314 | 76.8% |
| ≤ 15 m | 21,152 | 99.6% |
| ≤ 30 m (rule) | 21,207 | 99.9% |
| ≤ 50 m | 21,222 | 100% |

- Only 22 points (18 applications) are unmatched. They lie 33–110 m from any parcel.
- Before matching, 748 rows had no X/Y and 35 had X/Y outside Toronto.

### New leakage findings
- **`not_in_bylaw` parcels: positive rate ≈ 3.2% (2016) and 2.2% (2021), versus 0.11–0.12% for `residential` parcels.**
  - Lands left out of By-law 569-2013 often carry site-specific zoning or pending applications, so the category partly encodes development activity.
  - It must be part of the with/without-zoning experiment.
- **Small lots of 100–150 m²** had a raised rate in 2016 (0.52% vs 0.25% for 200–300 m²) but not in 2021.
  - This is partly the current-boundaries problem: townhouse projects subdivide a site into small new lots that carry the application's addresses (spot check: 26 Case Ootes Dr).

## 5. Open questions (as of 2026-11-22)
*Questions 1–7 from the first inventory were all settled by the student's decisions; see `docs/DECISIONS.md`.*

1. **Station opening years: please confirm.**

   | Stations | `opening_year` |
   |---|---|
   | Line 1 extension: Downsview Park, Finch West, York University, Pioneer Village, Highway 407, Vaughan Metropolitan Centre | 2017 |
   | Downsview Park GO | 2017 |
   | Line 6 Finch West (18 stops) | 2025 |
   | Line 5 Eglinton (25 stops) | **2026, uncertain** |

   - Line 5 is in the current GTFS, but the exact opening date wasn't verified. Every one of these years is after 2021, so they only matter for the 2025 forecast.
   - Line 3 Scarborough RT: 5 stations with `closing_year` 2023.
2. **Should the 2025 forecast count stations open today (Line 5, Line 6) or only those open at the end of 2025?**
3. **Committee of Adjustment starts in 2016.** Options for the CoA feature:
   - drop it
   - use it for the 2021 snapshot only and exclude it from the model
   - shorten the look-back window to the 1 year before 2016, which is still sparse
4. **`not_in_bylaw` zone category (strong leakage suspect).** Options:
   - keep it as its own category
   - merge it into "unknown"
   - drop zoning entirely in the main model and test it only in the zoning experiment
5. **Assemblies:** 70% of positive parcels come from multi-parcel applications, including one 104-parcel application. Should an experiment weight positives by 1 / (parcels in the application)?
6. **Building permits:** the two cleared-permit CSVs (2000–2016 and 2017+) are still to be added to `data/raw`.
