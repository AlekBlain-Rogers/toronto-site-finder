"""Download every raw dataset from its official source into data/raw/ (existing files are skipped).

    a) Major Transit Station Areas (MTSA) - City of Toronto GIS server (ArcGIS REST), ~120 polygons.
    b) TRCA Regulation Limit 2025 - Toronto and Region Conservation Authority (ArcGIS REST).
       Credit: contains information licensed under the TRCA Open Data Licence v1.0.
    c) City of Toronto Open Data (CKAN API): see OPEN_DATA below. Open Government Licence - Toronto.
    d) GO Train stations - Ontario Data Catalogue. Open Government Licence - Ontario.
    e) Toronto Employment Survey tables: published on toronto.ca only (no API) -> MANUAL list, printed.

Run from the project root:  python src/download.py      (about 3 GB; 10-30 min depending on connection)
Live datasets (Development Applications / Pipeline, permits, apartment registry) are updated by the City;
a new download can differ slightly from the copies used for the submitted results (downloaded Nov 2026).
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


# --------------------------------------------------------------------------------------
# Toronto Open Data (CKAN) downloads
# --------------------------------------------------------------------------------------
CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/"

# (package name, exact resource name, local file name). Chosen and confirmed 2026-11-22.
OPEN_DATA = [
    # (CKAN package, resource name, file name in data/raw)  - zip files are extracted next to the zip
    ("property-boundaries", "Property Boundaries (wgs84) - geojson", "Property Boundaries (wgs84) - geojson.zip"),
    ("development-applications", "Development Applications.csv", "Development Applications (1).csv"),
    ("development-pipeline", "Development Pipeline.csv", "Development Pipeline.csv"),
    ("3d-massing", "3DMassingShapefile_2016_WGS84.zip", "3DMassingShapefile_2016_WGS84.zip"),
    ("3d-massing", "3DMassingShapefile_2019_WGS84.zip", "3DMassingShapefile_2019_WGS84.zip"),
    ("3d-massing", "3DMassingShapefile_2025_WGS84.zip", "3DMassingShapefile_2025_WGS84.zip"),
    ("heritage-register", "Heritage Register Data", "Heritage Register Data.zip"),
    ("zoning-by-law", "Zoning Area - 4326.geojson", "Zoning Area - 4326.geojson"),
    ("zoning-by-law", "Zoning Height Overlay - 4326.geojson", "Zoning Height Overlay - 4326.geojson"),
    ("neighbourhood-profiles", "neighbourhood-profiles-2011-140-model.csv", "neighbourhood-profiles-2011-140-model.csv"),
    ("neighbourhood-profiles", "neighbourhood-profiles-2016-140-model.csv", "neighbourhood-profiles-2016-140-model.csv"),
    ("neighbourhood-profiles", "neighbourhood-profiles-2021-158-model", "neighbourhood-profiles-2021-158-model.xlsx"),
    ("neighbourhoods", "Neighbourhoods - 4326.geojson", "neighbourhoods_158.geojson"),
    ("neighbourhoods", "Neighbourhoods - historical 140 - 4326.geojson", "neighbourhoods_140.geojson"),
    ("secondary-plans", "Secondary Plans Data - 4326.geojson", "secondary_plans_current.geojson"),
    ("secondary-plans", "Secondary Plans Data 2017 - 4326.geojson", "secondary_plans_2017.geojson"),
    ("address-points-municipal-toronto-one-address-repository", "Address Points - 4326.csv",
     "address_points.csv"),
    ("building-permits-active-permits", "building-permits-active-permits.csv",
     "building_permits_active.csv"),
    ("building-permits-cleared-permits", "Cleared Permits 2000 to 2016",
     "building_permits_cleared_2000_2016.csv"),
    ("building-permits-cleared-permits", "Cleared Building Permits since 2017.csv",
     "building_permits_cleared_2017_plus.csv"),
    ("committee-of-adjustment-applications", None, "committee_of_adjustment.csv"),  # None = first CSV
    ("ttc-routes-and-schedules", "TTC Routes and Schedules Data", "ttc_gtfs.zip"),
    # Older subway shapefile: only used for the Line 3 Scarborough RT stations, which closed in
    # 2023 and are therefore missing from the current GTFS feed.
    ("ttc-subway-shapefiles", "ttc-subway-shapefile-wgs84", "ttc_subway_shapefile.zip"),
    # Rental apartment buildings (3+ storeys, 10+ units) for the displacement flag (notebook 07).
    # The registration table has no coordinates; the RentSafeTO evaluations (same RSN building id)
    # carry latitude / longitude, so they are used to locate the registered buildings.
    ("apartment-building-registration", "Apartment Building Registration Data.csv",
     "apartment_building_registration.csv"),
    ("apartment-building-evaluation", "Apartment Building Evaluations 2023 - current.csv",
     "apartment_building_evaluations_2023_plus.csv"),
    ("apartment-building-evaluation", "Pre-2023 Apartment Building Evaluations.csv",
     "apartment_building_evaluations_pre2023.csv"),
]
GO_STATIONS_URL = "https://files.ontario.ca/opendata/go_train_stations_xslttransf.zip"

# No API: download by hand from the Toronto Employment Survey page and save under these names.
EMPLOYMENT_SURVEY_PAGE = ("https://www.toronto.ca/city-government/data-research-maps/research-reports/"
                          "planning-development/toronto-employment-survey/")
MANUAL = [
    ("Toronto employment survey summary tables 2016.zip", "2016 summary tables (zip; unzip next to it)"),
    ("Toronto employment survey summary tables 2025.xlsx", "2025 summary tables (Excel)"),
]


def _stream(url, path):
    """Download a (possibly large) file in chunks so it never sits fully in memory."""
    with requests.get(url, stream=True, timeout=600) as r:
        r.raise_for_status()
        with open(path, "wb") as f:
            for chunk in r.iter_content(chunk_size=1 << 20):
                f.write(chunk)
    print(f"  saved {path.name} ({path.stat().st_size / 1e6:.1f} MB)")
    return path


def _unzip(path):
    """Extract a zip into a sibling folder with the same name (the zip itself is kept)."""
    import zipfile
    out = path.with_suffix("")
    with zipfile.ZipFile(path) as z:
        z.extractall(out)
    print(f"  extracted -> {out.name}/")
    return out


def ckan_resource_url(package, resource_name=None, fmt="CSV"):
    """Look up a package with package_show and return the download URL of one resource.

    If resource_name is None, return the first resource whose format matches `fmt`
    (used for packages that publish a single CSV under a changing name).
    """
    pkg = requests.get(CKAN + "package_show", params={"id": package}, timeout=60).json()["result"]
    for res in pkg["resources"]:
        if resource_name is None and res.get("format", "").upper() == fmt and res["url"].lower().endswith(".csv"):
            return res["url"]
        if res["name"] == resource_name:
            return res["url"]
    names = [r["name"] for r in pkg["resources"]]
    raise ValueError(f"Resource {resource_name!r} not found in {package}: {names}")


def download_open_data(skip_existing=True):
    """Download every Toronto Open Data file listed in OPEN_DATA, plus GO Train stations."""
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for package, resource, filename in OPEN_DATA:
        path = RAW_DIR / filename
        extracted = path.with_suffix("") if path.suffix == ".zip" else None
        if skip_existing and (path.exists() or (extracted is not None and extracted.is_dir())):
            print(f"{filename}: already present, skipped")
            continue
        print(f"{package} / {resource or 'first CSV'}")
        _stream(ckan_resource_url(package, resource), path)
        if path.suffix == ".zip":
            _unzip(path)

    # GO Train stations come from the Ontario open data portal, not the City's.
    path = RAW_DIR / "go_train_stations.zip"
    if not (skip_existing and path.exists()):
        print("data.ontario.ca / go-train-stations")
        _stream(GO_STATIONS_URL, path)
        _unzip(path)


def print_manual():
    """Files that must be downloaded by hand (no API)."""
    print()
    print(f"Manual downloads from {EMPLOYMENT_SURVEY_PAGE}:")
    for name, what in MANUAL:
        status = "present" if (RAW_DIR / name).exists() or (RAW_DIR / name).with_suffix("").is_dir() else "MISSING"
        print(f"  [{status}] data/raw/{name}  <- {what}")


if __name__ == "__main__":
    download_mtsa()
    download_trca()
    download_open_data()
    print_manual()
