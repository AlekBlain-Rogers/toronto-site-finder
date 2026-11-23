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
| Transit stations (TTC GTFS, GO) | ❌ **missing** | — |
| Building permits (3 files) | ❌ **missing** | — |
| Address Points | ❌ **missing** | — |
| Committee of Adjustment | ❌ **missing** | — |
| Heritage Register | ✅ present | `Heritage Register Data/HRAPQ32026_OpenData.shp` |
| TRCA Regulation Limit 2025 | ✅ downloaded | `trca_regulation_limit_2025.geojson` (6,307 polygons) |
| Neighbourhood Profiles 2016, 2021 | ✅ present (+ 2011 bonus) | `neighbourhood-profiles-{2011,2016}-140-model.csv`, `…-2021-158-model.xlsx` |
| Neighbourhood boundaries (158) | ❌ **missing** | — |
| Employment Survey tables | ⚠ present, but geographies differ from outline | 2016 & 2020 (zipped), 2024, 2025 `.xlsx` + 2025 Bulletin PDF |
| Secondary Plan / Employment Area boundaries | ❌ **missing** | — |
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

## 4. Questions to answer before building features
1. **2021 snapshot:**
   - (a) Use 2019 massing as "built form at 2021", accepting 2 years of staleness. That is not leakage, just older data.
   - (b) Look for a 2021/2022 massing release on Toronto Open Data.
   - (c) Move the test snapshot to 2019. That shortens the training label window (2017–2019), because otherwise it overlaps the test window.
   - *Suggested: (b), then (a).*
2. **Missing datasets: download or drop?**
   - Transit stations and neighbourhood boundaries are essential.
   - Permits + Address Points and Committee of Adjustment feed the "nearby activity" group. That group could be built from Development Applications alone if needed.
   - Station opening dates are needed, e.g. the Line 1 extension to Vaughan opened Dec 2017, which is after the 2016 snapshot.
3. **Employment / Housing Demand Score:**
   - Accept SPA + Centres coverage (32 SPAs in 2016, 51 in 2024/25).
   - For 2021, either reuse 2016 SPA shares scaled to the city-wide 2021 total, or use the 2024 table.
   - Needs SPA boundaries (Official Plan Secondary Plans layer).
4. **Neighbourhood model:** use 158 everywhere. That means re-allocating 2016 profiles from 140 to 158 (or using a crosswalk), or using 140 for 2016 only.
5. **Label join:**
   - Which tolerance for the 18% of points outside a parcel (e.g. nearest parcel within 25 m)?
   - Should all addresses of a multi-address application become positives?
6. **Universe filters:**
   - Drop `RESERVE` parcels.
   - Drop parcels in open-space or utility zones.
   - Set a minimum lot area: the 1st percentile is 24 m² and the 5th is 124 m². Pick after a plot.
   - How to treat `CONDO` parcels (3,779; they are rarely redeveloped)?
7. **Heritage flag:** time-filter by `LISTED`/`DESIGNATED` date (recommended, since it avoids leakage) or use the current register?
