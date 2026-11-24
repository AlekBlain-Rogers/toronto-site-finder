"""Write outputs/shortlist_spotcheck.csv: the top 20 buildable-shortlist parcels for a manual Street View check.

    python src/make_spotcheck.py

Reads outputs/app/top_sites_2025.geojson (frozen exports). Saved as UTF-8 with BOM, so Excel opens it correctly.
"""
import csv
import json
from pathlib import Path

from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
N = 20


def build():
    fc = json.loads((ROOT / "outputs" / "app" / "top_sites_2025.geojson").read_text(encoding="utf-8"))
    short = sorted((f for f in fc["features"] if f["properties"]["shortlist"]),
                   key=lambda f: f["properties"]["shortlist_rank"])[:N]
    rows = []
    for f in short:
        p = f["properties"]
        pt = shape(f["geometry"]).representative_point()          # inside the parcel
        lat, lon = round(pt.y, 6), round(pt.x, 6)
        rows.append({
            "shortlist_rank": p["shortlist_rank"], "address_or_parcel_id": p["address"] or f"parcel {p['id']} (no address)",
            "parcel_id": p["id"], "neighbourhood": p["neighbourhood"], "lot_area_m2": p["lot_area_m2"],
            "percentile": p["percentile"], "tier": p["tier"], "built_far": p["built_far"],
            "unused_height_m": p["unused_height_m"],
            "reasons": " | ".join(r for r in (p["reason_1"], p["reason_2"], p["reason_3"]) if r),
            "lat": lat, "lon": lon,
            "google_maps": f"https://www.google.com/maps/search/?api=1&query={lat},{lon}",
            "street_view": f"https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={lat},{lon}",
            "looks_buildable (y/n/unsure)": "", "notes": ""})
    out = ROOT / "outputs" / "shortlist_spotcheck.csv"
    with open(out, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    print(f"wrote {out} ({len(rows)} rows)")


if __name__ == "__main__":
    build()
