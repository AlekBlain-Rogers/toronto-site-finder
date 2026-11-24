# Front-end data contract: `outputs/app/` (v1.1-backend, frozen)

All files are produced by `notebooks/07_using_the_model.ipynb` from the frozen model `models/final_nn.pt`.
Nothing in this folder changes unless the backend is re-versioned.

## Common conventions
- **Coordinate system:** WGS84 longitude/latitude (EPSG:4326). GeoJSON is written per RFC 7946 (no `crs` member; counter-clockwise outer rings).
- **Precision:** coordinates have 5 decimals (about 1 m). Parcel outlines are simplified with a 2 m tolerance and neighbourhoods with 15 m (topology preserved).
- **Geometry:** `Polygon` or `MultiPolygon`.
- **Encoding:** UTF-8.
- **Missing values:** `null`.
- **Booleans:** JSON `true` / `false`.
- **Scores are not probabilities.** Display `tier` and `tier_hit_rate_2021` (the observed 4-year hit rate of that tier on the 2021 test). Do not show raw model output.
- **Snapshot:** features as of 31 Dec 2025. Parcels already in the Development Pipeline (Active, Under Review or Built) are excluded from every list.
- **Licence line to show in the app:** "Contains information licensed under the Open Government Licence – Toronto, the Open Government Licence – Ontario and the TRCA Open Data Licence v1.0."

## Files

| File | Records | Size | Gzipped (approx.) |
|---|---|---|---|
| `top_sites_2025.geojson` | 5,285 | 6.26 MB | 0.58 MB |
| `institutional_sites_2025.geojson` | 303 | 0.36 MB | 0.03 MB |
| `zoning_unknown_sites_2025.geojson` | 1,000 | 1.30 MB | 0.14 MB |
| `neighbourhoods_2025.geojson` | 158 | 0.19 MB | 0.04 MB |
| `model_summary.json` | 1 | 0.01 MB | 0.00 MB |

## `top_sites_2025.geojson`

**Main investor layer.** The top 5,000 private-market opportunity parcels by investor rank, plus every buildable-shortlist parcel. Filter `shortlist = true` for the headline list. `recent_construction` parcels stay in this layer (flagged) but are never on the shortlist.

- **Records:** 5,285. **Geometry:** ['MultiPolygon', 'Polygon'].
- **Values present:** `land_type` = ['private_market']; `tier` = ['1-5%', 'Top 1%']; `shortlist = true` on 566 records; `displacement_flag = true` on 1,264.
- **Sorted by:** `rank` (ascending).
- **Null counts:** `address` 121, `shortlist_rank` 4,719, `unused_height_m` 1,004, `recent_construction_year` 5,095, `recent_construction_status` 5,078, `prior_ozsa_year` 5,191, `prior_ozsa_status` 5,191.

| Field | Type | Units | Meaning / allowed values |
|---|---|---|---|
| `id` | integer | — | Parcel `OBJECTID` from City of Toronto Property Boundaries. Unique within a file; joins to `data/processed/scores_2025.parquet`. |
| `address` | string \| null | — | Address of an Address Point inside the parcel (or within 30 m). Null when none exists. |
| `neighbourhood` | string \| null | — | Name of the 158-model City neighbourhood (`name` in neighbourhoods_2025). |
| `rank` | integer | 1 = best | Rank within this file's list: investor rank (top_sites), partnership rank (institutional), verify rank (zoning_unknown). Ordered by model percentile. |
| `percentile` | number | % | Model score percentile among all 468,921 parcels of the 2025 universe; 0.01 = the best 0.01%. Lower is better. |
| `tier` | string | — | Percentile tier. Allowed: `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`. |
| `tier_hit_rate_2021` | number | share 0–1 | Observed share of parcels in this tier on the 2021 test that received an OZ/SA application within 4 years (2022–2025). Show this instead of a probability. |
| `reason_1, reason_2, reason_3` | string \| null | — | Plain-language reasons from Integrated Gradients: the 3 largest positive contributions, most important first. Null if fewer than 3 positive concepts. |
| `land_type` | string | — | From current zoning. Allowed: `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`, `employment` (employment parcels are not exported). |
| `land_type_label` | string | — | Display label for `land_type` (e.g. "zoning unknown, verify (outside By-law 569-2013)"). |
| `shortlist` | boolean | — | **Buildable shortlist** (headline list): Top 5% AND soft_site AND private_market AND no displacement flag AND no recent_construction (v1.1) AND not in the Development Pipeline. |
| `shortlist_rank` | integer \| null | 1 = best | Rank within the shortlist; null when `shortlist` is false. |
| `soft_site` | boolean | — | Headline soft site: private_market AND unused_height_m ≥ 12 m (4 storeys) AND built_far < 1.0. |
| `soft_site_3` | boolean | — | Secondary, looser soft site: unused_height_m ≥ 9 m (3 storeys). Mostly house lots. |
| `unused_height_m` | number \| null | m | Height Overlay limit minus the tallest existing building. Negative = existing building above today's limit. Null where no height limit is mapped (most RA zones, all zoning_unknown). |
| `built_far` | number | ratio | Current built floor-area ratio from the 2025 3D Massing: Σ footprint × max(1, height / 3 m) / lot area. |
| `displacement_flag` | boolean | — | Top 5% opportunity parcel holding a registered rental apartment building (RentSafeTO). Always show it. |
| `rental_units` | integer | units | Confirmed units of registered rental apartment buildings on the parcel (0 if none). |
| `recent_construction` | boolean | — | v1.1. Building permits show new construction since 2016: a new-building permit (work "New Building" or type "New Building"/"New Houses"), or a shoring / foundation / structural-framing / other partial permit; not an accessory structure; not cancelled/refused/revoked; issued on or after 2016-01-01, or an active new-building permit. Massing heights are mostly 2015 LiDAR, so such parcels can look vacant. Removes the parcel from the shortlist. Show it as "recently built / under construction". |
| `recent_construction_year` | integer \| null | year | Issue year of the latest qualifying permit; null if none (or if the only qualifying permit is not yet issued). |
| `recent_construction_status` | string \| null | — | Allowed: `open permit (under construction or pending)`, `permits closed (likely built)`, null when `recent_construction` is false. |
| `prior_ozsa_2016_2022` | boolean | — | v1.1, information only: an OZ/SA application on this parcel was submitted 2016-01-01 … 2022-12-31. An application is not evidence of construction. |
| `prior_ozsa_year` | integer \| null | year | Submission year of the most recent such application. |
| `prior_ozsa_status` | string \| null | — | City status of that application as published (e.g. `Closed`, `Under Review`, `NOAC Issued`, `OMB Approved`, `OMB Appeal`). |
| `new_footprint_since_2016` | boolean | — | v1.1, information only: the 2025 massing has a footprint ≥ 40 m² on this parcel with no matching 2016 footprint. Failed an evidence check (most are re-traced outlines of pre-2016 buildings), so it is not a removal rule; treat as a weak hint. |
| `lot_area_m2` | integer | m² | Parcel area. |
| `dist_station_m` | integer | m | Distance to the nearest rapid-transit station (subway, LRT, GO), open or under construction / planned. |
| `station_status` | string | — | Status of that nearest station. Allowed: `open`, `under construction / planned`. |

Example records (geometry abbreviated):
```json
[
 {
  "type": "Feature",
  "properties": {
   "id": 5448361,
   "address": "275 Shuter St",
   "neighbourhood": "Moss Park",
   "rank": 1,
   "percentile": 0.00043,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (40,854 m², top 1%)",
   "reason_2": "33 development applications within 500 m (last 5 years)",
   "reason_3": "+2,840 net new homes permitted within 500 m (last 5 years)",
   "land_type": "private_market",
   "land_type_label": "private market (residential / mixed-use / commercial zone)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": -39.3,
   "built_far": 1.96,
   "displacement_flag": true,
   "rental_units": 899,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 40854,
   "dist_station_m": 59,
   "station_status": "under construction / planned"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[16 vertices, first [-79.36482, 43.65589]]"
  }
 },
 {
  "type": "Feature",
  "properties": {
   "id": 5399014,
   "address": "20 Charles St E",
   "neighbourhood": "Church-Wellesley",
   "rank": 2,
   "percentile": 0.00149,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (3,508 m², top 2%)",
   "reason_2": "45 development applications within 500 m (last 5 years)",
   "reason_3": "existing building FAR 3.6 (top 1%)",
   "land_type": "private_market",
   "land_type_label": "private market (residential / mixed-use / commercial zone)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": 14.7,
   "built_far": 3.56,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 3508,
   "dist_station_m": 162,
   "station_status": "open"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[5 vertices, first [-79.38547, 43.66886]]"
  }
 },
 {
  "type": "Feature",
  "properties": {
   "id": 5480706,
   "address": "241 Wellington St W",
   "neighbourhood": "Wellington Place",
   "rank": 6,
   "percentile": 0.0049,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (5,099 m², top 2%)",
   "reason_2": "32 development applications within 500 m (last 5 years)",
   "reason_3": "+2,137 net new homes permitted within 500 m (last 5 years)",
   "land_type": "private_market",
   "land_type_label": "private market (residential / mixed-use / commercial zone)",
   "shortlist": true,
   "shortlist_rank": 1,
   "soft_site": true,
   "soft_site_3": true,
   "unused_height_m": 19.3,
   "built_far": 0.2,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 5099,
   "dist_station_m": 506,
   "station_status": "open"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[7 vertices, first [-79.3893, 43.64517]]"
  }
 }
]
```

## `institutional_sites_2025.geojson`

Every institutional opportunity parcel (I, IH, IE, IS, IPW zones): partnership opportunities, not purchasable on the open market.

- **Records:** 303. **Geometry:** ['MultiPolygon', 'Polygon'].
- **Values present:** `land_type` = ['institutional']; `tier` = ['1-5%', '10-25%', '5-10%', 'Rest', 'Top 1%']; `shortlist = true` on 0 records; `displacement_flag = true` on 18.
- **Sorted by:** `rank` (ascending).
- **Null counts:** `address` 44, `shortlist_rank` 303, `unused_height_m` 283, `recent_construction_year` 296, `recent_construction_status` 294, `prior_ozsa_year` 298, `prior_ozsa_status` 298.

| Field | Type | Units | Meaning / allowed values |
|---|---|---|---|
| `id` | integer | — | Parcel `OBJECTID` from City of Toronto Property Boundaries. Unique within a file; joins to `data/processed/scores_2025.parquet`. |
| `address` | string \| null | — | Address of an Address Point inside the parcel (or within 30 m). Null when none exists. |
| `neighbourhood` | string \| null | — | Name of the 158-model City neighbourhood (`name` in neighbourhoods_2025). |
| `rank` | integer | 1 = best | Rank within this file's list: investor rank (top_sites), partnership rank (institutional), verify rank (zoning_unknown). Ordered by model percentile. |
| `percentile` | number | % | Model score percentile among all 468,921 parcels of the 2025 universe; 0.01 = the best 0.01%. Lower is better. |
| `tier` | string | — | Percentile tier. Allowed: `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`. |
| `tier_hit_rate_2021` | number | share 0–1 | Observed share of parcels in this tier on the 2021 test that received an OZ/SA application within 4 years (2022–2025). Show this instead of a probability. |
| `reason_1, reason_2, reason_3` | string \| null | — | Plain-language reasons from Integrated Gradients: the 3 largest positive contributions, most important first. Null if fewer than 3 positive concepts. |
| `land_type` | string | — | From current zoning. Allowed: `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`, `employment` (employment parcels are not exported). |
| `land_type_label` | string | — | Display label for `land_type` (e.g. "zoning unknown, verify (outside By-law 569-2013)"). |
| `shortlist` | boolean | — | **Buildable shortlist** (headline list): Top 5% AND soft_site AND private_market AND no displacement flag AND no recent_construction (v1.1) AND not in the Development Pipeline. |
| `shortlist_rank` | integer \| null | 1 = best | Rank within the shortlist; null when `shortlist` is false. |
| `soft_site` | boolean | — | Headline soft site: private_market AND unused_height_m ≥ 12 m (4 storeys) AND built_far < 1.0. |
| `soft_site_3` | boolean | — | Secondary, looser soft site: unused_height_m ≥ 9 m (3 storeys). Mostly house lots. |
| `unused_height_m` | number \| null | m | Height Overlay limit minus the tallest existing building. Negative = existing building above today's limit. Null where no height limit is mapped (most RA zones, all zoning_unknown). |
| `built_far` | number | ratio | Current built floor-area ratio from the 2025 3D Massing: Σ footprint × max(1, height / 3 m) / lot area. |
| `displacement_flag` | boolean | — | Top 5% opportunity parcel holding a registered rental apartment building (RentSafeTO). Always show it. |
| `rental_units` | integer | units | Confirmed units of registered rental apartment buildings on the parcel (0 if none). |
| `recent_construction` | boolean | — | v1.1. Building permits show new construction since 2016: a new-building permit (work "New Building" or type "New Building"/"New Houses"), or a shoring / foundation / structural-framing / other partial permit; not an accessory structure; not cancelled/refused/revoked; issued on or after 2016-01-01, or an active new-building permit. Massing heights are mostly 2015 LiDAR, so such parcels can look vacant. Removes the parcel from the shortlist. Show it as "recently built / under construction". |
| `recent_construction_year` | integer \| null | year | Issue year of the latest qualifying permit; null if none (or if the only qualifying permit is not yet issued). |
| `recent_construction_status` | string \| null | — | Allowed: `open permit (under construction or pending)`, `permits closed (likely built)`, null when `recent_construction` is false. |
| `prior_ozsa_2016_2022` | boolean | — | v1.1, information only: an OZ/SA application on this parcel was submitted 2016-01-01 … 2022-12-31. An application is not evidence of construction. |
| `prior_ozsa_year` | integer \| null | year | Submission year of the most recent such application. |
| `prior_ozsa_status` | string \| null | — | City status of that application as published (e.g. `Closed`, `Under Review`, `NOAC Issued`, `OMB Approved`, `OMB Appeal`). |
| `new_footprint_since_2016` | boolean | — | v1.1, information only: the 2025 massing has a footprint ≥ 40 m² on this parcel with no matching 2016 footprint. Failed an evidence check (most are re-traced outlines of pre-2016 buildings), so it is not a removal rule; treat as a weak hint. |
| `lot_area_m2` | integer | m² | Parcel area. |
| `dist_station_m` | integer | m | Distance to the nearest rapid-transit station (subway, LRT, GO), open or under construction / planned. |
| `station_status` | string | — | Status of that nearest station. Allowed: `open`, `under construction / planned`. |

Example records (geometry abbreviated):
```json
[
 {
  "type": "Feature",
  "properties": {
   "id": 5448810,
   "address": "101 Elm St",
   "neighbourhood": "Yonge-Bay Corridor",
   "rank": 1,
   "percentile": 0.00512,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (5,911 m², top 1%)",
   "reason_2": "existing building FAR 14.7 (top 1%)",
   "reason_3": "25 development applications within 500 m (last 5 years)",
   "land_type": "institutional",
   "land_type_label": "institutional / public (I, IH, IE, IS, IPW, open space, utility)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": 19.7,
   "built_far": 14.71,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 5911,
   "dist_station_m": 201,
   "station_status": "open"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[6 vertices, first [-79.38674, 43.65667]]"
  }
 },
 {
  "type": "Feature",
  "properties": {
   "id": 5447642,
   "address": "550 University Ave",
   "neighbourhood": "Kensington-Chinatown",
   "rank": 2,
   "percentile": 0.01706,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (6,302 m², top 1%)",
   "reason_2": "existing building FAR 9.2 (top 1%)",
   "reason_3": "22 development applications within 500 m (last 5 years)",
   "land_type": "institutional",
   "land_type_label": "institutional / public (I, IH, IE, IS, IPW, open space, utility)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": 30.1,
   "built_far": 9.22,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 6302,
   "dist_station_m": 273,
   "station_status": "open"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[6 vertices, first [-79.38961, 43.65708]]"
  }
 }
]
```

## `zoning_unknown_sites_2025.geojson`

The top 1,000 opportunity parcels outside By-law 569-2013 (`zoning_unknown`, plus `residential_unknown_zone` where a registered rental building exists). Label: "zoning unknown, verify". Zoning and ownership must be checked before use.

- **Records:** 1,000. **Geometry:** ['MultiPolygon', 'Polygon'].
- **Values present:** `land_type` = ['residential_unknown_zone', 'zoning_unknown']; `tier` = ['Top 1%']; `shortlist = true` on 0 records; `displacement_flag = true` on 36.
- **Sorted by:** `rank` (ascending).
- **Null counts:** `address` 67, `neighbourhood` 1, `shortlist_rank` 1,000, `unused_height_m` 1,000, `recent_construction_year` 883, `recent_construction_status` 882, `prior_ozsa_year` 938, `prior_ozsa_status` 938.

| Field | Type | Units | Meaning / allowed values |
|---|---|---|---|
| `id` | integer | — | Parcel `OBJECTID` from City of Toronto Property Boundaries. Unique within a file; joins to `data/processed/scores_2025.parquet`. |
| `address` | string \| null | — | Address of an Address Point inside the parcel (or within 30 m). Null when none exists. |
| `neighbourhood` | string \| null | — | Name of the 158-model City neighbourhood (`name` in neighbourhoods_2025). |
| `rank` | integer | 1 = best | Rank within this file's list: investor rank (top_sites), partnership rank (institutional), verify rank (zoning_unknown). Ordered by model percentile. |
| `percentile` | number | % | Model score percentile among all 468,921 parcels of the 2025 universe; 0.01 = the best 0.01%. Lower is better. |
| `tier` | string | — | Percentile tier. Allowed: `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`. |
| `tier_hit_rate_2021` | number | share 0–1 | Observed share of parcels in this tier on the 2021 test that received an OZ/SA application within 4 years (2022–2025). Show this instead of a probability. |
| `reason_1, reason_2, reason_3` | string \| null | — | Plain-language reasons from Integrated Gradients: the 3 largest positive contributions, most important first. Null if fewer than 3 positive concepts. |
| `land_type` | string | — | From current zoning. Allowed: `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`, `employment` (employment parcels are not exported). |
| `land_type_label` | string | — | Display label for `land_type` (e.g. "zoning unknown, verify (outside By-law 569-2013)"). |
| `shortlist` | boolean | — | **Buildable shortlist** (headline list): Top 5% AND soft_site AND private_market AND no displacement flag AND no recent_construction (v1.1) AND not in the Development Pipeline. |
| `shortlist_rank` | integer \| null | 1 = best | Rank within the shortlist; null when `shortlist` is false. |
| `soft_site` | boolean | — | Headline soft site: private_market AND unused_height_m ≥ 12 m (4 storeys) AND built_far < 1.0. |
| `soft_site_3` | boolean | — | Secondary, looser soft site: unused_height_m ≥ 9 m (3 storeys). Mostly house lots. |
| `unused_height_m` | number \| null | m | Height Overlay limit minus the tallest existing building. Negative = existing building above today's limit. Null where no height limit is mapped (most RA zones, all zoning_unknown). |
| `built_far` | number | ratio | Current built floor-area ratio from the 2025 3D Massing: Σ footprint × max(1, height / 3 m) / lot area. |
| `displacement_flag` | boolean | — | Top 5% opportunity parcel holding a registered rental apartment building (RentSafeTO). Always show it. |
| `rental_units` | integer | units | Confirmed units of registered rental apartment buildings on the parcel (0 if none). |
| `recent_construction` | boolean | — | v1.1. Building permits show new construction since 2016: a new-building permit (work "New Building" or type "New Building"/"New Houses"), or a shoring / foundation / structural-framing / other partial permit; not an accessory structure; not cancelled/refused/revoked; issued on or after 2016-01-01, or an active new-building permit. Massing heights are mostly 2015 LiDAR, so such parcels can look vacant. Removes the parcel from the shortlist. Show it as "recently built / under construction". |
| `recent_construction_year` | integer \| null | year | Issue year of the latest qualifying permit; null if none (or if the only qualifying permit is not yet issued). |
| `recent_construction_status` | string \| null | — | Allowed: `open permit (under construction or pending)`, `permits closed (likely built)`, null when `recent_construction` is false. |
| `prior_ozsa_2016_2022` | boolean | — | v1.1, information only: an OZ/SA application on this parcel was submitted 2016-01-01 … 2022-12-31. An application is not evidence of construction. |
| `prior_ozsa_year` | integer \| null | year | Submission year of the most recent such application. |
| `prior_ozsa_status` | string \| null | — | City status of that application as published (e.g. `Closed`, `Under Review`, `NOAC Issued`, `OMB Approved`, `OMB Appeal`). |
| `new_footprint_since_2016` | boolean | — | v1.1, information only: the 2025 massing has a footprint ≥ 40 m² on this parcel with no matching 2016 footprint. Failed an evidence check (most are re-traced outlines of pre-2016 buildings), so it is not a removal rule; treat as a weak hint. |
| `lot_area_m2` | integer | m² | Parcel area. |
| `dist_station_m` | integer | m | Distance to the nearest rapid-transit station (subway, LRT, GO), open or under construction / planned. |
| `station_status` | string | — | Status of that nearest station. Allowed: `open`, `under construction / planned`. |

Example records (geometry abbreviated):
```json
[
 {
  "type": "Feature",
  "properties": {
   "id": 5438235,
   "address": "31 Gerrard St E",
   "neighbourhood": "Downtown Yonge East",
   "rank": 1,
   "percentile": 0.00021,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (28,801 m², top 1%)",
   "reason_2": "29 development applications within 500 m (last 5 years)",
   "reason_3": "+1,779 net new homes permitted within 500 m (last 5 years)",
   "land_type": "zoning_unknown",
   "land_type_label": "zoning unknown, verify (outside By-law 569-2013)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": null,
   "built_far": 1.98,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": true,
   "prior_ozsa_year": 2022,
   "prior_ozsa_status": "Closed",
   "new_footprint_since_2016": true,
   "lot_area_m2": 28801,
   "dist_station_m": 281,
   "station_status": "open"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[5 vertices, first [-79.37859, 43.65971]]"
  }
 },
 {
  "type": "Feature",
  "properties": {
   "id": 5452199,
   "address": "130 Queen St E",
   "neighbourhood": "Moss Park",
   "rank": 2,
   "percentile": 0.00107,
   "tier": "Top 1%",
   "tier_hit_rate_2021": 0.0867,
   "reason_1": "large lot (16,243 m², top 1%)",
   "reason_2": "35 development applications within 500 m (last 5 years)",
   "reason_3": "+3,489 net new homes permitted within 500 m (last 5 years)",
   "land_type": "zoning_unknown",
   "land_type_label": "zoning unknown, verify (outside By-law 569-2013)",
   "shortlist": false,
   "shortlist_rank": null,
   "soft_site": false,
   "soft_site_3": false,
   "unused_height_m": null,
   "built_far": 2.37,
   "displacement_flag": false,
   "rental_units": 0,
   "recent_construction": false,
   "recent_construction_year": null,
   "recent_construction_status": null,
   "prior_ozsa_2016_2022": false,
   "prior_ozsa_year": null,
   "prior_ozsa_status": null,
   "new_footprint_since_2016": false,
   "lot_area_m2": 16243,
   "dist_station_m": 481,
   "station_status": "under construction / planned"
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[5 vertices, first [-79.37369, 43.65531]]"
  }
 }
]
```

## `neighbourhoods_2025.geojson`

The 158 City neighbourhoods with the Housing Demand Score, supply coming, quadrant and model aggregates. Use it for the choropleth and the quadrant chart.

- **Records:** 158. **Geometry:** ['Polygon'].
- **Null counts:** none.

| Field | Type | Units | Meaning / allowed values |
|---|---|---|---|
| `id` | integer | — | City neighbourhood number (158 model, `AREA_SHORT_CODE`). |
| `name` | string | — | Neighbourhood name. |
| `homes_now` | integer | homes | 2021 Census households + net units of building permits issued since 1 Jul 2021. |
| `jobs_5km` | integer | jobs (decay-weighted) | Mean over the neighbourhood's parcels of Σ jobs × exp(−d / 2 km) within 5 km (2025 Employment Survey; Secondary Plan Areas only). |
| `demand` | number | jobs per home | Housing Demand Score = jobs_5km / homes_now. Higher = more jobs within reach per existing home. |
| `pipeline_units` | integer | units | Proposed residential units of Development Pipeline projects that are Active or Under Review. |
| `supply_coming` | number | units per home | pipeline_units / homes_now. |
| `quadrant` | string | — | Split at the city medians of demand and supply_coming. Allowed: `Undersupplied hotspot` (high demand, low supply), `Competitive` (high, high), `Quiet` (low, low), `Oversupplied` (low demand, high supply). |
| `top1_opportunity` | integer | parcels | Top 1% opportunity parcels (any land type, not in the pipeline). |
| `top1_private_market` | integer | parcels | Top 1% opportunity parcels on private-market land. |
| `shortlist_count` | integer | parcels | Buildable-shortlist parcels in the neighbourhood. |
| `mean_percentile` | number | % | Mean model percentile of opportunity parcels (lower = more development pressure). |
| `renter_share` | number | share 0–1 | Renter households / all households (2021 Census). |
| `median_hh_income_2020` | integer | CAD | Median total household income in 2020 (2021 Census). |

Example records (geometry abbreviated):
```json
[
 {
  "type": "Feature",
  "properties": {
   "id": 174,
   "name": "South Eglinton-Davisville",
   "homes_now": 14174,
   "jobs_5km": 57447,
   "demand": 4.053,
   "pipeline_units": 13528,
   "supply_coming": 0.954,
   "quadrant": "Competitive",
   "top1_opportunity": 90,
   "top1_private_market": 83,
   "shortlist_count": 50,
   "mean_percentile": 4.174,
   "renter_share": 0.695,
   "median_hh_income_2020": 80000
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[7 vertices, first [-79.38623, 43.6975]]"
  }
 },
 {
  "type": "Feature",
  "properties": {
   "id": 173,
   "name": "North Toronto",
   "homes_now": 12070,
   "jobs_5km": 37806,
   "demand": 3.132,
   "pipeline_units": 11161,
   "supply_coming": 0.925,
   "quadrant": "Competitive",
   "top1_opportunity": 89,
   "top1_private_market": 79,
   "shortlist_count": 6,
   "mean_percentile": 1.074,
   "renter_share": 0.814,
   "median_hh_income_2020": 70000
  },
  "geometry": {
   "type": "Polygon",
   "coordinates": "[5 vertices, first [-79.39837, 43.70673]]"
  }
 }
]
```

## `model_summary.json`

A single JSON object with the headline numbers for an "About the model" panel. Top-level keys:

- `version`: backend version string
- `model`: file, architecture, parameter count, training settings, the 29 input features
- `cv_2016_spatial`: 2016 spatial cross-validation (mean of 5 folds): PR-AUC, SD, positive rate, recall in top 1%
- `test_2021`: one-time 2021 test metrics (PR-AUC, ROC-AUC, P@100, P@500, recalls, positive rate), 95% CIs, baseline PR-AUCs
- `tiers`: per tier: 2021 hit rate, lift, share of 2021 sites, number of 2025 opportunity parcels
- `group_importance_2021`: permutation importance per feature group (drop in PR-AUC)
- `leakage_findings`: text: zoning +19%, random folds +31%, MTSA +2-4%
- `calibration`: text: why tiers are shown instead of probabilities
- `label_composition`: text: non-residential share of positive applications
- `investor_view`: land-type labels and counts (opportunity / Top 5% / Top 1%), soft-site and shortlist rules and counts
- `neighbourhood_demand`: demand definition, robustness check, quadrant counts

Example (excerpt):
```json
{
 "version": "v1.1-backend",
 "tiers": {
  "Top 1%": {
   "hit_rate_2021": 0.0867,
   "lift": 25.55,
   "share_of_2021_sites": 0.256,
   "parcels_2025_opportunity": 3938
  },
  "1-5%": {
   "hit_rate_2021": 0.0297,
   "lift": 8.76,
   "share_of_2021_sites": 0.351,
   "parcels_2025_opportunity": 17690
  },
  "5-10%": {
   "hit_rate_2021": 0.0099,
   "lift": 2.93,
   "share_of_2021_sites": 0.147,
   "parcels_2025_opportunity": 23027
  },
  "10-25%": {
   "hit_rate_2021": 0.0034,
   "lift": 1.0,
   "share_of_2021_sites": 0.15,
   "parcels_2025_opportunity": 69748
  },
  "Rest": {
   "hit_rate_2021": 0.0004,
   "lift": 0.13,
   "share_of_2021_sites": 0.098,
   "parcels_2025_opportunity": 351229
  }
 }
}
{
 "investor_view": {
  "shortlist_rule": "Top 5% opportunity AND soft_site AND private_market AND no displacement flag AND no recent construction AND not in the pipeline",
  "shortlist_parcels": 566,
  "land_type_counts": {
   "private_market": {
    "opportunity": 441011,
    "top5pct": 13101,
    "top1pct": 1940
   },
   "institutional": {
    "opportunity": 303,
    "top5pct": 192,
    "top1pct": 34
   },
   "zoning_unknown": {
    "opportunity": 18474,
    "top5pct": 5691,
    "top1pct": 1580
   },
   "residential_unknown_zone": {
    "opportunity": 286,
    "top5pct": 201,
    "top1pct": 69
   },
   "employment": {
    "opportunity": 5558,
    "top5pct": 2442,
    "top1pct": 315
   }
  }
 }
}
```

## How to regenerate
1. Data: `python src/download.py` (raw sources), then `python src/prepare.py` (universe, labels, features), or unzip `site_finder_data.zip`.
2. Run `notebooks/07_using_the_model.ipynb` top to bottom. It writes every file in `outputs/app/` and `data/processed/scores_2025.parquet`.
3. Run `python src/data_contract.py` to refresh this document's counts, sizes and examples.

The full per-parcel table for all 468,921 parcels (every flag and rank, no geometry) is `data/processed/scores_2025.parquet` (in the data zip; join on `OBJECTID` = `id`).


---

# Web copies (`web/public/data/`, built by `python src/export_web.py`)
`src/export_web.py` copies the files above into `web/public/data/` and never edits `outputs/app/`.
- **Checks:** every coordinate is WGS84 lon/lat inside Toronto, and every geometry is a non-empty, valid Polygon or MultiPolygon.
- **Format:** coordinates are written at 6 decimals. This does not change the 5-decimal values. JSON is compact (no whitespace).
- **Derived files:** two small lookup files are added, below.

## `search_index.json`
One record per exported site, from all three site files (6,588 records), sorted by `percentile` (best first). Use it for address search and fly-to.

| Field | Type | Meaning |
|---|---|---|
| `id` | integer | Parcel `OBJECTID` (= `id` in the site GeoJSON). |
| `address` | string \| null | Address, or null when the parcel has no address point (search by `id` or neighbourhood instead). |
| `neighbourhood` | string \| null | 158-model neighbourhood name. |
| `lat`, `lon` | number | Representative point inside the parcel (WGS84, 6 decimals). |
| `tier` | string | `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`. |
| `percentile` | number | Model percentile (lower = better). |
| `shortlist` | boolean | In the buildable shortlist. |
| `recent_construction` | boolean | Recently built / under construction (v1.1); never on the shortlist. |
| `land_type` | string | `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`. |
| `file` | string | Which layer holds the full record: `top_sites_2025`, `institutional_sites_2025` or `zoning_unknown_sites_2025`. |

```json
[
 {
  "id": 5438235,
  "address": "31 Gerrard St E",
  "neighbourhood": "Downtown Yonge East",
  "lat": 43.65876,
  "lon": -79.37929,
  "tier": "Top 1%",
  "percentile": 0.00021,
  "shortlist": false,
  "recent_construction": false,
  "land_type": "zoning_unknown",
  "file": "zoning_unknown_sites_2025"
 },
 {
  "id": 5448361,
  "address": "275 Shuter St",
  "neighbourhood": "Moss Park",
  "lat": 43.655905,
  "lon": -79.367179,
  "tier": "Top 1%",
  "percentile": 0.00043,
  "shortlist": false,
  "recent_construction": false,
  "land_type": "private_market",
  "file": "top_sites_2025"
 }
]
```

## `neighbourhood_centroids.json`
One record per neighbourhood (158 records), sorted by `id`. Use it for labels and zoom-to.

| Field | Type | Meaning |
|---|---|---|
| `id` | integer | Neighbourhood number (= `id` in neighbourhoods_2025). |
| `name` | string | Neighbourhood name. |
| `lat`, `lon` | number | Representative point inside the neighbourhood (WGS84). |
| `quadrant` | string | `Undersupplied hotspot`, `Competitive`, `Quiet`, `Oversupplied`. |

```json
[
 {
  "id": 174,
  "name": "South Eglinton-Davisville",
  "lat": 43.70362,
  "lon": -79.393006,
  "quadrant": "Competitive"
 },
 {
  "id": 173,
  "name": "North Toronto",
  "lat": 43.71035,
  "lon": -79.395033,
  "quadrant": "Competitive"
 }
]
```
