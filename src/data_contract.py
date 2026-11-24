"""Write outputs/app/DATA_CONTRACT.md: the frozen front-end data contract for the files in outputs/app/.

    python src/data_contract.py

Field meanings are written here by hand; record counts, file sizes, allowed values, null counts and example
records are read from the exported files, so the contract always matches what is on disk.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "outputs" / "app"

SITE_FIELDS = [
    ("id", "integer", "—", "Parcel `OBJECTID` from City of Toronto Property Boundaries. Unique within a file; joins to `data/processed/scores_2025.parquet`."),
    ("address", "string \\| null", "—", "Address of an Address Point inside the parcel (or within 30 m). Null when none exists."),
    ("neighbourhood", "string \\| null", "—", "Name of the 158-model City neighbourhood (`name` in neighbourhoods_2025)."),
    ("rank", "integer", "1 = best", "Rank within this file's list: investor rank (top_sites), partnership rank (institutional), verify rank (zoning_unknown). Ordered by model percentile."),
    ("percentile", "number", "%", "Model score percentile among all 468,921 parcels of the 2025 universe; 0.01 = the best 0.01%. Lower is better."),
    ("tier", "string", "—", "Percentile tier. Allowed: `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`."),
    ("tier_hit_rate_2021", "number", "share 0–1", "Observed share of parcels in this tier on the 2021 test that received an OZ/SA application within 4 years (2022–2025). Show this instead of a probability."),
    ("reason_1, reason_2, reason_3", "string \\| null", "—", "Plain-language reasons from Integrated Gradients: the 3 largest positive contributions, most important first. Null if fewer than 3 positive concepts."),
    ("land_type", "string", "—", "From current zoning. Allowed: `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`, `employment` (employment parcels are not exported)."),
    ("land_type_label", "string", "—", "Display label for `land_type` (e.g. \"zoning unknown, verify (outside By-law 569-2013)\")."),
    ("shortlist", "boolean", "—", "**Buildable shortlist** (headline list): Top 5% AND soft_site AND private_market AND no displacement flag AND no recent_construction (v1.1) AND not in the Development Pipeline."),
    ("shortlist_rank", "integer \\| null", "1 = best", "Rank within the shortlist; null when `shortlist` is false."),
    ("soft_site", "boolean", "—", "Headline soft site: private_market AND unused_height_m ≥ 12 m (4 storeys) AND built_far < 1.0."),
    ("soft_site_3", "boolean", "—", "Secondary, looser soft site: unused_height_m ≥ 9 m (3 storeys). Mostly house lots."),
    ("unused_height_m", "number \\| null", "m", "Height Overlay limit minus the tallest existing building. Negative = existing building above today's limit. Null where no height limit is mapped (most RA zones, all zoning_unknown)."),
    ("built_far", "number", "ratio", "Current built floor-area ratio from the 2025 3D Massing: Σ footprint × max(1, height / 3 m) / lot area."),
    ("displacement_flag", "boolean", "—", "Top 5% opportunity parcel holding a registered rental apartment building (RentSafeTO). Always show it."),
    ("rental_units", "integer", "units", "Confirmed units of registered rental apartment buildings on the parcel (0 if none)."),
    ("recent_construction", "boolean", "—", "v1.1. Building permits show new construction since 2016: a new-building permit (work \"New Building\" or type \"New Building\"/\"New Houses\"), or a shoring / foundation / structural-framing / other partial permit; not an accessory structure; not cancelled/refused/revoked; issued on or after 2016-01-01, or an active new-building permit. Massing heights are mostly 2015 LiDAR, so such parcels can look vacant. Removes the parcel from the shortlist. Show it as \"recently built / under construction\"."),
    ("recent_construction_year", "integer \| null", "year", "Issue year of the latest qualifying permit; null if none (or if the only qualifying permit is not yet issued)."),
    ("recent_construction_status", "string \| null", "—", "Allowed: `open permit (under construction or pending)`, `permits closed (likely built)`, null when `recent_construction` is false."),
    ("prior_ozsa_2016_2022", "boolean", "—", "v1.1, information only: an OZ/SA application on this parcel was submitted 2016-01-01 … 2022-12-31. An application is not evidence of construction."),
    ("prior_ozsa_year", "integer \| null", "year", "Submission year of the most recent such application."),
    ("prior_ozsa_status", "string \| null", "—", "City status of that application as published (e.g. `Closed`, `Under Review`, `NOAC Issued`, `OMB Approved`, `OMB Appeal`)."),
    ("new_footprint_since_2016", "boolean", "—", "v1.1, information only: the 2025 massing has a footprint ≥ 40 m² on this parcel with no matching 2016 footprint. Failed an evidence check (most are re-traced outlines of pre-2016 buildings), so it is not a removal rule; treat as a weak hint."),
    ("lot_area_m2", "integer", "m²", "Parcel area."),
    ("dist_station_m", "integer", "m", "Distance to the nearest rapid-transit station (subway, LRT, GO), open or under construction / planned."),
    ("station_status", "string", "—", "Status of that nearest station. Allowed: `open`, `under construction / planned`."),
]
NB_FIELDS = [
    ("id", "integer", "—", "City neighbourhood number (158 model, `AREA_SHORT_CODE`)."),
    ("name", "string", "—", "Neighbourhood name."),
    ("homes_now", "integer", "homes", "2021 Census households + net units of building permits issued since 1 Jul 2021."),
    ("jobs_5km", "integer", "jobs (decay-weighted)", "Mean over the neighbourhood's parcels of Σ jobs × exp(−d / 2 km) within 5 km (2025 Employment Survey; Secondary Plan Areas only)."),
    ("demand", "number", "jobs per home", "Housing Demand Score = jobs_5km / homes_now. Higher = more jobs within reach per existing home."),
    ("pipeline_units", "integer", "units", "Proposed residential units of Development Pipeline projects that are Active or Under Review."),
    ("supply_coming", "number", "units per home", "pipeline_units / homes_now."),
    ("quadrant", "string", "—", "Split at the city medians of demand and supply_coming. Allowed: `Undersupplied hotspot` (high demand, low supply), `Competitive` (high, high), `Quiet` (low, low), `Oversupplied` (low demand, high supply)."),
    ("top1_opportunity", "integer", "parcels", "Top 1% opportunity parcels (any land type, not in the pipeline)."),
    ("top1_private_market", "integer", "parcels", "Top 1% opportunity parcels on private-market land."),
    ("shortlist_count", "integer", "parcels", "Buildable-shortlist parcels in the neighbourhood."),
    ("mean_percentile", "number", "%", "Mean model percentile of opportunity parcels (lower = more development pressure)."),
    ("renter_share", "number", "share 0–1", "Renter households / all households (2021 Census)."),
    ("median_hh_income_2020", "integer", "CAD", "Median total household income in 2020 (2021 Census)."),
]
FILES = {
    "top_sites_2025.geojson": ("**Main investor layer.** The top 5,000 private-market opportunity parcels by investor rank, plus every "
                               "buildable-shortlist parcel. Filter `shortlist = true` for the headline list. `recent_construction` parcels stay in this "
                               "layer (flagged) but are never on the shortlist.", SITE_FIELDS),
    "institutional_sites_2025.geojson": ("Every institutional opportunity parcel (I, IH, IE, IS, IPW zones): partnership opportunities, "
                                         "not purchasable on the open market.", SITE_FIELDS),
    "zoning_unknown_sites_2025.geojson": ("The top 1,000 opportunity parcels outside By-law 569-2013 (`zoning_unknown`, plus "
                                          "`residential_unknown_zone` where a registered rental building exists). Label: "
                                          "\"zoning unknown, verify\". Zoning and ownership must be checked before use.", SITE_FIELDS),
    "neighbourhoods_2025.geojson": ("The 158 City neighbourhoods with the Housing Demand Score, supply coming, quadrant and model "
                                    "aggregates. Use it for the choropleth and the quadrant chart.", NB_FIELDS),
}


def _examples(features, n=2):
    out = []
    for f in features[:n]:
        g = f["geometry"]
        ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
        out.append({"type": "Feature", "properties": f["properties"],
                    "geometry": {"type": g["type"], "coordinates": f"[{len(ring)} vertices, first {ring[0]}]"}})
    return out


def build():
    L = ["# Front-end data contract: `outputs/app/` (v1.1-backend, frozen)", "",
         "All files are produced by `notebooks/07_using_the_model.ipynb` from the frozen model `models/final_nn.pt`.",
         "Nothing in this folder changes unless the backend is re-versioned.", "",
         "## Common conventions",
         "- **Coordinate system:** WGS84 longitude/latitude (EPSG:4326). GeoJSON is written per RFC 7946 (no `crs` member; counter-clockwise outer rings).",
         "- **Precision:** coordinates have 5 decimals (about 1 m). Parcel outlines are simplified with a 2 m tolerance and neighbourhoods with 15 m (topology preserved).",
         "- **Geometry:** `Polygon` or `MultiPolygon`.",
         "- **Encoding:** UTF-8.",
         "- **Missing values:** `null`.",
         "- **Booleans:** JSON `true` / `false`.",
         "- **Scores are not probabilities.** Display `tier` and `tier_hit_rate_2021` (the observed 4-year hit rate of that tier on the 2021 test). Do not show raw model output.",
         "- **Snapshot:** features as of 31 Dec 2025. Parcels already in the Development Pipeline (Active, Under Review or Built) are excluded from every list.",
         "- **Licence line to show in the app:** \"Contains information licensed under the Open Government Licence – Toronto, the Open Government Licence – Ontario and the TRCA Open Data Licence v1.0.\"",
         "", "## Files", "", "| File | Records | Size | Gzipped (approx.) |", "|---|---|---|---|"]
    import gzip
    meta = {}
    for name in list(FILES) + ["model_summary.json"]:
        p = APP / name
        raw = p.read_bytes()
        n = len(json.loads(raw)["features"]) if name.endswith(".geojson") else 1
        meta[name] = n
        L.append(f"| `{name}` | {n:,} | {len(raw) / 1e6:.2f} MB | {len(gzip.compress(raw)) / 1e6:.2f} MB |")
    for name, (purpose, fields) in FILES.items():
        j = json.loads((APP / name).read_text(encoding="utf-8"))
        feats = j["features"]
        props = [f["properties"] for f in feats]
        L += ["", f"## `{name}`", "", purpose, "",
              f"- **Records:** {len(feats):,}. **Geometry:** {sorted({f['geometry']['type'] for f in feats})}.",
              ]
        if "tier" in props[0]:
            vals = lambda k: sorted({str(p[k]) for p in props})
            L.append(f"- **Values present:** `land_type` = {vals('land_type')}; `tier` = {vals('tier')}; "
                     f"`shortlist = true` on {sum(p['shortlist'] for p in props):,} records; "
                     f"`displacement_flag = true` on {sum(p['displacement_flag'] for p in props):,}.")
            L.append("- **Sorted by:** `rank` (ascending).")
        nulls = {k: sum(p[k] is None for p in props) for k in props[0]}
        L.append("- **Null counts:** " + (", ".join(f"`{k}` {v:,}" for k, v in nulls.items() if v) or "none") + ".")
        L += ["", "| Field | Type | Units | Meaning / allowed values |", "|---|---|---|---|"]
        L += [f"| `{f}` | {t} | {u} | {m} |" for f, t, u, m in fields]
        ex = _examples(feats)
        if "shortlist" in props[0] and any(p["shortlist"] for p in props):      # add one headline-list record
            ex += _examples([next(f for f in feats if f["properties"]["shortlist"])], 1)
        L += ["", "Example records (geometry abbreviated):", "```json",
              json.dumps(ex, indent=1, ensure_ascii=False), "```"]
    s = json.loads((APP / "model_summary.json").read_text(encoding="utf-8"))
    L += ["", "## `model_summary.json`", "",
          "A single JSON object with the headline numbers for an \"About the model\" panel. Top-level keys:", ""]
    desc = {"version": "backend version string", "model": "file, architecture, parameter count, training settings, the 29 input features",
            "cv_2016_spatial": "2016 spatial cross-validation (mean of 5 folds): PR-AUC, SD, positive rate, recall in top 1%",
            "test_2021": "one-time 2021 test metrics (PR-AUC, ROC-AUC, P@100, P@500, recalls, positive rate), 95% CIs, baseline PR-AUCs",
            "tiers": "per tier: 2021 hit rate, lift, share of 2021 sites, number of 2025 opportunity parcels",
            "group_importance_2021": "permutation importance per feature group (drop in PR-AUC)",
            "leakage_findings": "text: zoning +19%, random folds +31%, MTSA +2-4%",
            "calibration": "text: why tiers are shown instead of probabilities",
            "label_composition": "text: non-residential share of positive applications",
            "investor_view": "land-type labels and counts (opportunity / Top 5% / Top 1%), soft-site and shortlist rules and counts",
            "neighbourhood_demand": "demand definition, robustness check, quadrant counts"}
    L += [f"- `{k}`: {desc.get(k, '')}" for k in s]
    L += ["", "Example (excerpt):", "```json",
          json.dumps({k: s[k] for k in ["version", "tiers"]}, indent=1, ensure_ascii=False),
          json.dumps({"investor_view": {k: s["investor_view"][k] for k in ["shortlist_rule", "shortlist_parcels", "land_type_counts"]}},
                     indent=1, ensure_ascii=False)[:1500], "```",
          "", "## How to regenerate",
          "1. Data: `python src/download.py` (raw sources), then `python src/prepare.py` (universe, labels, features), or unzip `site_finder_data.zip`.",
          "2. Run `notebooks/07_using_the_model.ipynb` top to bottom. It writes every file in `outputs/app/` and `data/processed/scores_2025.parquet`.",
          "3. Run `python src/data_contract.py` to refresh this document's counts, sizes and examples.",
          "", "The full per-parcel table for all 468,921 parcels (every flag and rank, no geometry) is "
          "`data/processed/scores_2025.parquet` (in the data zip; join on `OBJECTID` = `id`)."]
    (APP / "DATA_CONTRACT.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    print("wrote", APP / "DATA_CONTRACT.md", meta)


if __name__ == "__main__":
    build()
