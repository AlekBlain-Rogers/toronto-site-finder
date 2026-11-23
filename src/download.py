"""Download the two datasets that come from ArcGIS REST APIs rather than file downloads.

    a) Major Transit Station Areas (MTSA) - City of Toronto GIS server, ~120 polygons.
    b) TRCA Regulation Limit 2025 - Toronto and Region Conservation Authority.
       Credit: contains information licensed under the TRCA Open Data Licence v1.0.

Run from the project root:  python src/download.py
Both files are saved as GeoJSON (WGS84 / EPSG:4326) in data/raw/.
"""
from pathlib import Path
import json

import requests

RAW_DIR = Path(__file__).resolve().parents[1] / "data" / "raw"

MTSA_URL = (
    "https://gis.toronto.ca/arcgis/rest/services/cot_geospatial11/FeatureServer/65/query"
)
TRCA_URL = (
    "https://services1.arcgis.com/d0ZCwU7eGKVeNiEE/ArcGIS/rest/services/"
    "TRCA_Regulation_Limit2/FeatureServer/0/query"
)
# Same query for both: every feature, every column, coordinates in WGS84, GeoJSON output.
BASE_PARAMS = {"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson"}


def _get_geojson(url, params):
    """One GET request; raise if HTTP fails or ArcGIS returns an error object."""
    r = requests.get(url, params=params, timeout=120)
    r.raise_for_status()
    data = r.json()
    if "error" in data:
        raise RuntimeError(f"ArcGIS error from {url}: {data['error']}")
    return data


def _save(geojson, filename):
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    path = RAW_DIR / filename
    path.write_text(json.dumps(geojson), encoding="utf-8")
    return path


def download_mtsa(filename="mtsa_2025.geojson"):
    """Major Transit Station Areas: small layer, a single request is enough."""
    data = _get_geojson(MTSA_URL, BASE_PARAMS)
    path = _save(data, filename)
    n = len(data["features"])
    print(f"MTSA: {n} features -> {path}")
    return path, n


def download_trca(filename="trca_regulation_limit_2025.geojson", page_size=2000):
    """TRCA Regulation Limit: the server caps each response, so page through it.

    We ask for `page_size` records at a time, moving `resultOffset` forward,
    and stop when a page comes back empty.
    """
    features, offset = [], 0
    while True:
        params = {**BASE_PARAMS, "resultOffset": offset, "resultRecordCount": page_size,
                  "orderByFields": "OBJECTID"}  # stable order so pages don't overlap
        page = _get_geojson(TRCA_URL, params)
        batch = page.get("features", [])
        if not batch:
            break
        features.extend(batch)
        offset += len(batch)
        print(f"  TRCA page: +{len(batch)} (total {len(features)})")
    data = {"type": "FeatureCollection", "features": features}
    path = _save(data, filename)
    print(f"TRCA: {len(features)} features -> {path}")
    return path, len(features)


if __name__ == "__main__":
    download_mtsa()
    download_trca()
