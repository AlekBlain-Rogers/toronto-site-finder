"""Build web-ready data for the front end: outputs/app/ (frozen backend exports) -> web/public/data/.

    python src/export_web.py

Never edits outputs/app/. For every GeoJSON it checks that coordinates are WGS84 lon/lat inside Toronto (EPSG:4326),
validates every geometry (non-empty, Polygon/MultiPolygon, valid), rounds coordinates to 6 decimals and writes compact
JSON. It also derives two small lookup files:
    search_index.json            one record per exported site (address search)
    neighbourhood_centroids.json one record per neighbourhood (labels / zoom-to)
and copies model_summary.json and DATA_CONTRACT.md (with a section on the two derived files appended).
"""
import gzip
import json
import shutil
from pathlib import Path

import shapely
from shapely.geometry import mapping, shape

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "outputs" / "app"
OUT = ROOT / "web" / "public" / "data"
SITE_FILES = ["top_sites_2025.geojson", "institutional_sites_2025.geojson", "zoning_unknown_sites_2025.geojson"]
NB_FILE = "neighbourhoods_2025.geojson"
TORONTO_BOUNDS = (-79.70, 43.55, -79.05, 43.90)       # lon_min, lat_min, lon_max, lat_max (generous box)
DECIMALS = 6
GZIP_LIMIT_MB = 2.0


def _round(coords):
    if isinstance(coords, (float, int)):
        return round(float(coords), DECIMALS)
    return [_round(c) for c in coords]


def check_and_round(fc, name):
    """Validate CRS/bounds/geometry for a FeatureCollection; return a rounded copy and a report."""
    assert fc.get("type") == "FeatureCollection", name
    crs = fc.get("crs", {}).get("properties", {}).get("name", "")
    assert crs in ("", "urn:ogc:def:crs:OGC:1.3:CRS84", "EPSG:4326"), f"{name}: unexpected CRS {crs}"
    bad, types = [], {}
    xmin = ymin = 999; xmax = ymax = -999
    for i, f in enumerate(fc["features"]):
        g = shape(f["geometry"])
        types[g.geom_type] = types.get(g.geom_type, 0) + 1
        if g.is_empty or g.geom_type not in ("Polygon", "MultiPolygon") or not g.is_valid:
            bad.append((i, f["properties"].get("id"), shapely.is_valid_reason(g)))
        b = g.bounds
        xmin, ymin, xmax, ymax = min(xmin, b[0]), min(ymin, b[1]), max(xmax, b[2]), max(ymax, b[3])
    lo = TORONTO_BOUNDS
    in_toronto = lo[0] <= xmin and xmax <= lo[2] and lo[1] <= ymin and ymax <= lo[3]
    assert in_toronto, f"{name}: bounds {xmin, ymin, xmax, ymax} are not lon/lat in Toronto (not EPSG:4326?)"
    out = {"type": "FeatureCollection", "features": []}
    for f in fc["features"]:
        geom = dict(f["geometry"]); geom["coordinates"] = _round(geom["coordinates"])
        out["features"].append({"type": "Feature", "properties": f["properties"], "geometry": geom})
    # rounding can make a ring self-touch: re-validate after rounding
    bad_after = [f["properties"].get("id") for f in out["features"] if not shape(f["geometry"]).is_valid]
    rep = {"features": len(fc["features"]), "geometry types": types, "invalid before rounding": len(bad),
           "invalid after rounding": len(bad_after), "bounds": [round(v, 4) for v in (xmin, ymin, xmax, ymax)]}
    return out, rep, bad + [("after rounding", b, "") for b in bad_after]


def rep_point(geom):
    p = shape(geom).representative_point()          # always inside the polygon (unlike a centroid)
    return round(p.y, DECIMALS), round(p.x, DECIMALS)


def write_json(obj, path):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def build():
    OUT.mkdir(parents=True, exist_ok=True)
    reports, problems = {}, {}
    sites = {}
    for name in SITE_FILES + [NB_FILE]:
        fc = json.loads((SRC / name).read_text(encoding="utf-8"))
        rounded, rep, bad = check_and_round(fc, name)
        write_json(rounded, OUT / name)
        reports[name] = rep
        if bad:
            problems[name] = bad
        if name in SITE_FILES:
            sites[name] = rounded

    # search_index.json: every exported site, for address search
    idx = []
    for name, fc in sites.items():
        for f in fc["features"]:
            p = f["properties"]; lat, lon = rep_point(f["geometry"])
            idx.append({"id": p["id"], "address": p["address"], "neighbourhood": p["neighbourhood"], "lat": lat, "lon": lon,
                        "tier": p["tier"], "percentile": p["percentile"], "shortlist": bool(p["shortlist"]),
                        "recent_construction": bool(p["recent_construction"]),
                        "land_type": p["land_type"], "file": name.replace(".geojson", "")})
    idx.sort(key=lambda r: r["percentile"])
    assert len({r["id"] for r in idx}) == len(idx), "a parcel appears in two site files"
    write_json(idx, OUT / "search_index.json")
    reports["search_index.json"] = {"records": len(idx), "with address": sum(r["address"] is not None for r in idx)}

    # neighbourhood_centroids.json: label / zoom-to points
    nb = json.loads((OUT / NB_FILE).read_text(encoding="utf-8"))
    cent = []
    for f in nb["features"]:
        p = f["properties"]; lat, lon = rep_point(f["geometry"])
        cent.append({"id": p["id"], "name": p["name"], "lat": lat, "lon": lon, "quadrant": p["quadrant"]})
    write_json(sorted(cent, key=lambda r: r["id"]), OUT / "neighbourhood_centroids.json")
    reports["neighbourhood_centroids.json"] = {"records": len(cent)}

    shutil.copyfile(SRC / "model_summary.json", OUT / "model_summary.json")
    contract = (SRC / "DATA_CONTRACT.md").read_text(encoding="utf-8")
    contract += WEB_SECTION.format(n_idx=len(idx), n_cent=len(cent),
                                   ex_idx=json.dumps(idx[:2], indent=1, ensure_ascii=False),
                                   ex_cent=json.dumps(cent[:2], indent=1, ensure_ascii=False))
    (OUT / "DATA_CONTRACT.md").write_text(contract, encoding="utf-8")

    sizes = {}
    for p in sorted(OUT.iterdir()):
        raw = p.read_bytes()
        sizes[p.name] = (len(raw) / 1e6, len(gzip.compress(raw, 6)) / 1e6)
    too_big = {k: v for k, v in sizes.items() if v[1] > GZIP_LIMIT_MB}
    print("Validation:", json.dumps(reports, indent=1))
    print("Geometry problems:", problems or "none")
    print(f"{'file':38s} {'raw MB':>8s} {'gzip MB':>8s}")
    for k, (r, g) in sizes.items():
        print(f"{k:38s} {r:8.2f} {g:8.2f}")
    print(f"Total: {sum(r for r, _ in sizes.values()):.2f} MB raw, {sum(g for _, g in sizes.values()):.2f} MB gzipped; "
          f"files over {GZIP_LIMIT_MB} MB gzipped: {list(too_big) or 'none'}")
    return reports, sizes, problems


WEB_SECTION = """

---

# Web copies (`web/public/data/`, built by `python src/export_web.py`)
`src/export_web.py` copies the files above into `web/public/data/` and never edits `outputs/app/`.
- **Checks:** every coordinate is WGS84 lon/lat inside Toronto, and every geometry is a non-empty, valid Polygon or MultiPolygon.
- **Format:** coordinates are written at 6 decimals. This does not change the 5-decimal values. JSON is compact (no whitespace).
- **Derived files:** two small lookup files are added, below.

## `search_index.json`
One record per exported site, from all three site files ({n_idx:,} records), sorted by `percentile` (best first). Use it for address search and fly-to.

| Field | Type | Meaning |
|---|---|---|
| `id` | integer | Parcel `OBJECTID` (= `id` in the site GeoJSON). |
| `address` | string \\| null | Address, or null when the parcel has no address point (search by `id` or neighbourhood instead). |
| `neighbourhood` | string \\| null | 158-model neighbourhood name. |
| `lat`, `lon` | number | Representative point inside the parcel (WGS84, 6 decimals). |
| `tier` | string | `Top 1%`, `1-5%`, `5-10%`, `10-25%`, `Rest`. |
| `percentile` | number | Model percentile (lower = better). |
| `shortlist` | boolean | In the buildable shortlist. |
| `recent_construction` | boolean | Recently built / under construction (v1.1); never on the shortlist. |
| `land_type` | string | `private_market`, `institutional`, `zoning_unknown`, `residential_unknown_zone`. |
| `file` | string | Which layer holds the full record: `top_sites_2025`, `institutional_sites_2025` or `zoning_unknown_sites_2025`. |

```json
{ex_idx}
```

## `neighbourhood_centroids.json`
One record per neighbourhood ({n_cent} records), sorted by `id`. Use it for labels and zoom-to.

| Field | Type | Meaning |
|---|---|---|
| `id` | integer | Neighbourhood number (= `id` in neighbourhoods_2025). |
| `name` | string | Neighbourhood name. |
| `lat`, `lon` | number | Representative point inside the neighbourhood (WGS84). |
| `quadrant` | string | `Undersupplied hotspot`, `Competitive`, `Quiet`, `Oversupplied`. |

```json
{ex_cent}
```
"""

if __name__ == "__main__":
    build()
