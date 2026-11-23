"""Property universe and label helpers for Toronto Site Finder.

All geometry work is done in UTM zone 17N (EPSG:32617, metres). Data is stored in WGS84.
Used by notebooks/02_universe_and_labels.ipynb.
"""
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"

UTM = 32617            # metres, for areas and distances
DEV_APPS_CRS = 2019    # NAD27 / MTM zone 10 - verified in notebook 01 (17 m vs 222 m for NAD83)

# GEN_ZONE codes of Zoning By-law 569-2013 -> broad category used for features and exclusions
GEN_ZONE_CATEGORY = {
    0: "residential",            # R, RD, RS, RT, RM
    101: "residential_apartment",  # RA, RAC
    201: "commercial_local",     # CL
    202: "commercial_residential",  # CR
    6: "commercial_res_employment",  # CRE
    4: "employment",             # E, EH, EL, EO
    5: "institutional",          # I, IH, IE, IS, IPW
    1: "open_space",             # O, OR, ON, OC (cemetery), OG (golf), OM (marina)
    2: "utility_transportation",  # UT (hydro corridors, rail, transit yards)
}
EXCLUDED_CATEGORIES = {"open_space", "utility_transportation"}


def load_parcels():
    """Property Boundaries in UTM with area, after repairing invalid geometries."""
    path = RAW / "Property Boundaries (wgs84) - geojson" / "PROPERTY_BOUNDARIES_WGS84_geojson.json"
    pb = gpd.read_file(path, engine="pyogrio", use_arrow=True).to_crs(UTM)
    bad = ~pb.is_valid
    pb.loc[bad, "geometry"] = pb.loc[bad, "geometry"].make_valid()
    pb = pb[~pb.geometry.is_empty & pb.geometry.notna()].copy()
    pb["area_m2"] = pb.area
    print(f"Loaded {len(pb):,} parcels ({bad.sum()} invalid geometries repaired)")
    return pb


def assign_zone(parcels):
    """Attach the zoning category at each parcel's representative point.

    A representative point is always inside the polygon (unlike a centroid for L-shaped lots).
    Parcels whose point falls in no zoning polygon get category 'not_in_bylaw'.
    """
    za = gpd.read_file(RAW / "Zoning Area - 4326.geojson", engine="pyogrio",
                       columns=["GEN_ZONE", "ZN_ZONE"]).to_crs(UTM)
    pts = gpd.GeoDataFrame(parcels[["OBJECTID"]], geometry=parcels.representative_point(), crs=UTM)
    j = gpd.sjoin(pts, za, how="left", predicate="within")
    j = j[~j.index.duplicated(keep="first")]          # a point on a shared edge can hit two zones
    out = parcels.copy()
    out["gen_zone"] = j["GEN_ZONE"]
    out["zn_zone"] = j["ZN_ZONE"]
    out["zone_category"] = out["gen_zone"].map(GEN_ZONE_CATEGORY).fillna("not_in_bylaw")
    return out


def load_ozsa_points():
    """OZ and SA application rows (one row per address) as points in UTM.

    Rows without usable coordinates, or with coordinates outside Toronto, are dropped and counted.
    """
    dev = pd.read_csv(RAW / "Development Applications (1).csv", low_memory=False)
    dev["DATE_SUBMITTED"] = pd.to_datetime(dev["DATE_SUBMITTED"], errors="coerce")
    dev["STATUS"] = dev["STATUS"].str.strip()
    oz = dev[dev["APPLICATION_TYPE"].isin(["OZ", "SA"])].copy()
    x = pd.to_numeric(oz["X"], errors="coerce")
    y = pd.to_numeric(oz["Y"], errors="coerce")
    ok = x.between(290_000, 335_000) & y.between(4_820_000, 4_860_000)   # Toronto box in MTM 10
    report = {"OZ/SA address rows": len(oz),
              "  no or zero X/Y": int((x.isna() | (x == 0) | y.isna() | (y == 0)).sum()),
              "  X/Y outside Toronto": int((~ok & x.notna() & (x != 0)).sum())}
    oz = oz[ok]
    # Same application listed twice at the identical point adds nothing
    oz = oz.drop_duplicates(["APPLICATION#", "X", "Y"])
    report["usable address points"] = len(oz)
    pts = gpd.GeoDataFrame(oz, geometry=gpd.points_from_xy(x[oz.index], y[oz.index]),
                           crs=DEV_APPS_CRS).to_crs(UTM)
    pts["address"] = (pts["STREET_NUM"].astype(str).str.strip() + " " +
                      pts["STREET_NAME"].astype(str).str.strip() + " " +
                      pts["STREET_TYPE"].fillna("").astype(str).str.strip()).str.strip()
    return pts.reset_index(drop=True), report


def match_points_to_parcels(points, parcels, max_snap_m=30):
    """Match each application point to one parcel.

    1. Point inside a parcel  -> that parcel (distance 0).
    2. Otherwise, the nearest parcel edge within `max_snap_m` metres.
    3. Otherwise unmatched (OBJECTID = NaN).
    Returns the points with columns OBJECTID and snap_dist_m.
    """
    keep = ["OBJECTID", "geometry"]
    inside = gpd.sjoin(points[["geometry"]], parcels[keep], how="left", predicate="within")
    inside = inside[~inside.index.duplicated(keep="first")]
    out = points.copy()
    out["OBJECTID"] = inside["OBJECTID"]
    out["snap_dist_m"] = np.where(out["OBJECTID"].notna(), 0.0, np.nan)

    miss = out["OBJECTID"].isna()
    if miss.any():
        near = gpd.sjoin_nearest(points.loc[miss, ["geometry"]], parcels[keep], how="left",
                                 max_distance=max_snap_m, distance_col="d")
        near = near[~near.index.duplicated(keep="first")]
        out.loc[near.index, "OBJECTID"] = near["OBJECTID"]
        out.loc[near.index, "snap_dist_m"] = near["d"]
    return out


MIN_LOT_M2 = 100   # chosen in notebook 02 from the lot-area distribution


def base_universe(parcels):
    """Snapshot-independent rules (same as notebook 02): drop CONDO and RESERVE parcels,
    open-space and utility/transportation zones, and lots under MIN_LOT_M2."""
    keep = (~parcels["F_TYPE"].isin(["CONDO", "RESERVE"]) &
            ~parcels["zone_category"].isin(EXCLUDED_CATEGORIES) &
            (parcels["area_m2"] >= MIN_LOT_M2))
    return parcels[keep].copy()


def snapshot_universe(base, ozsa_matched, year):
    """Base universe minus parcels with an OZ/SA application in the 3 years up to the snapshot."""
    lo, hi = snapshot_windows(year)["exclude"]
    recent = ozsa_matched.loc[ozsa_matched["DATE_SUBMITTED"].between(lo, hi), "OBJECTID"].dropna()
    return base[~base["OBJECTID"].isin(recent)].copy()


def snapshot_windows(year):
    """Date windows for one snapshot. Snapshot date = 31 Dec of `year`.

    exclude: OZ/SA submitted in the 3 calendar years ending on the snapshot date
    label:   OZ/SA submitted in the label window after the snapshot
    """
    label_end = {2016: "2021-12-31", 2021: "2025-12-31", 2025: "2030-12-31"}[year]   # 2025: unknown
    return {"exclude": (pd.Timestamp(f"{year - 2}-01-01"), pd.Timestamp(f"{year}-12-31")),
            "label": (pd.Timestamp(f"{year + 1}-01-01"), pd.Timestamp(label_end))}
