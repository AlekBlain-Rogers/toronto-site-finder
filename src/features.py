"""Feature engineering for Toronto Site Finder.

One function per feature group. Every function takes the snapshot year and only uses data dated
on or before that snapshot (31 Dec of the year) - the date filter lives inside the function so the
leakage rule is enforced in one place. All distances/areas are in EPSG:32617 (metres).

Snapshot -> data vintage (student decision 2026-11-22):
    2016: 2016 massing, 2016 Census (140 nbhds), 2016 Employment Survey
    2021: 2019 massing, 2016 Census (140 nbhds), 2016 Employment Survey
    2025: 2025 massing, 2021 Census (158 nbhds), 2025 Employment Survey, stations open today
"""
import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
UTM = 32617

SNAPSHOT_DATE = {y: pd.Timestamp(f"{y}-12-31") for y in (2016, 2021, 2025)}
MASSING_FILE = {
    2016: RAW / "3DMassingShapefile_2016_WGS84" / "3DMassing_2016_WGS84.shp",
    2021: RAW / "3DMassingShapefile_2019_WGS84" / "3DMassing_2019_WGS84.shp",   # no 2021 massing
    2025: RAW / "3DMassingShapefile_2025_WGS84" / "3DMassingShapefile_2025_WGS84.shp",
}
ACTIVITY_YEARS = 5          # look-back window for nearby activity
FLOOR_HEIGHT_M = 3.0
JOBS_RADIUS_M, JOBS_DECAY_M, JOBS_GRID_M = 5000, 2000, 250


# ----------------------------------------------------------------------------- helpers
def rep_points(gdf):
    """Representative point of each parcel (always inside the polygon) as an (n, 2) array."""
    p = gdf.representative_point()
    return np.column_stack([p.x.values, p.y.values])


def activity_window(year):
    """5 calendar years ending on the snapshot date, e.g. 2012-01-01 .. 2016-12-31."""
    return pd.Timestamp(f"{year - ACTIVITY_YEARS + 1}-01-01"), SNAPSHOT_DATE[year]


# ----------------------------------------------------------------------------- lot
def lot_features(parcels):
    """Area, perimeter, compactness (4*pi*A/P^2) and approximate frontage.

    Frontage = short side of the minimum rotated rectangle around the lot. For a normal lot this is
    the street frontage; for a deep lot it can also be the width - which is what matters for building.
    """
    g = parcels.geometry.values
    area = shapely.area(g)
    perim = shapely.length(g)
    rect = shapely.oriented_envelope(g)
    coords = shapely.get_coordinates(shapely.get_exterior_ring(rect))   # 5 points per rectangle
    ok = shapely.get_num_coordinates(shapely.get_exterior_ring(rect)) == 5
    short = np.full(len(g), np.nan)
    c = coords.reshape(-1, 5, 2) if ok.all() else None
    if c is None:   # rare degenerate rectangles: fall back to a loop
        for i, r in enumerate(rect):
            xy = np.asarray(r.exterior.coords) if r.geom_type == "Polygon" else None
            if xy is not None and len(xy) >= 3:
                short[i] = min(np.hypot(*(xy[1] - xy[0])), np.hypot(*(xy[2] - xy[1])))
    else:
        s1 = np.hypot(*(c[:, 1] - c[:, 0]).T); s2 = np.hypot(*(c[:, 2] - c[:, 1]).T)
        short = np.minimum(s1, s2)
    return pd.DataFrame({"lot_area_m2": area, "lot_perimeter_m": perim,
                         "lot_compactness": 4 * np.pi * area / perim ** 2,
                         "lot_frontage_m": short}, index=parcels.index)


# ----------------------------------------------------------------------------- built form
# Height rule for the 2019/2025 files. On 37,482 buildings with the same footprint in 2016 and 2019,
# the 2016 EleZ field matches AVG_HEIGHT (corr 0.92, median diff -0.2 m), NOT MAX_HEIGHT (corr 0.37,
# median diff -3.7 m). "avg" keeps heights comparable across snapshots and still covers new buildings
# whose MAX_HEIGHT is 0. "max_of_both" (= max(MAX_HEIGHT, AVG_HEIGHT)) inflates 2019/2025 heights by
# ~4 m relative to 2016. "avg" confirmed by the student 2026-11-22.
HEIGHT_RULE = "avg"


def load_massing(year):
    """Massing for the snapshot, with one height column. CRS is read from the file itself."""
    path = MASSING_FILE[year]
    if year == 2016:
        m = gpd.read_file(path, engine="pyogrio", columns=["EleZ"])
        m["height_m"] = m["EleZ"]
    else:   # 2019 / 2025: new buildings often have MAX_HEIGHT = 0 but AVG_HEIGHT filled
        m = gpd.read_file(path, engine="pyogrio", columns=["MAX_HEIGHT", "AVG_HEIGHT"])
        if HEIGHT_RULE == "avg":
            m["height_m"] = m["AVG_HEIGHT"]
        else:
            m["height_m"] = m[["MAX_HEIGHT", "AVG_HEIGHT"]].max(axis=1)
    m = m.to_crs(UTM)[["height_m", "geometry"]]
    m = m[m.geometry.notna() & ~m.geometry.is_empty]
    m["geometry"] = shapely.make_valid(m.geometry.values)
    return m.reset_index(drop=True)


def built_form_features(parcels, year, min_piece_m2=10):
    """Buildings intersected with parcels.

    Each building footprint is cut by parcel boundaries, so a building that straddles a lot line
    contributes only the part inside each lot. Pieces under `min_piece_m2` (slivers of neighbouring
    buildings caused by small boundary mismatches) are ignored.
    """
    m = load_massing(year)
    pairs = gpd.sjoin(m, parcels[["geometry"]], predicate="intersects", how="inner")
    piece = shapely.area(shapely.intersection(m.geometry.values[pairs.index.values],
                                              parcels.geometry.values[parcels.index.get_indexer(pairs["index_right"])]))
    df = pd.DataFrame({"pid": pairs["index_right"].values, "piece_m2": piece,
                       "h": pairs["height_m"].values.clip(min=0)})
    df = df[df["piece_m2"] >= min_piece_m2]
    df["floors"] = np.maximum(1.0, df["h"] / FLOOR_HEIGHT_M)
    df["gfa"] = df["piece_m2"] * df["floors"]
    df["h_area"] = df["h"] * df["piece_m2"]
    agg = df.groupby("pid").agg(cover=("piece_m2", "sum"), gfa=("gfa", "sum"), hmax=("h", "max"),
                                h_area=("h_area", "sum"))

    # Building count: buildings whose representative point lies in the lot
    bp = gpd.GeoDataFrame(geometry=m.representative_point(), crs=UTM)
    cnt = gpd.sjoin(bp, parcels[["geometry"]], predicate="within")["index_right"].value_counts()

    out = pd.DataFrame(index=parcels.index)
    area = parcels.geometry.area
    out["bf_building_count"] = cnt.reindex(out.index).fillna(0).astype(int)
    # Massing parts (podium + tower) can overlap in plan, so coverage is capped at 1
    out["bf_coverage"] = (agg["cover"].reindex(out.index).fillna(0) / area).clip(upper=1)
    out["bf_max_height_m"] = agg["hmax"].reindex(out.index).fillna(0)
    out["bf_mean_height_m"] = (agg["h_area"] / agg["cover"]).reindex(out.index).fillna(0)
    out["bf_floors"] = out["bf_max_height_m"] / FLOOR_HEIGHT_M
    out["bf_far"] = agg["gfa"].reindex(out.index).fillna(0) / area
    out["bf_no_building"] = (agg["cover"].reindex(out.index).fillna(0) == 0).astype("int8")
    return out


# ----------------------------------------------------------------------------- transit
def station_sets(year):
    """Stations open at the snapshot, and open-or-under-construction, from data/interim/stations.csv.

    Opening/closing years are compared with the snapshot year (snapshot = 31 Dec):
      open      : (opening_year blank or <= year) and (closing_year blank or > year)
      2025 forecast uses stations open *today* (student decision): Line 5 (opened Feb 2026) counts.
      under construction (student decision): Line 5 at 2016 & 2021, Line 1 extension at 2016,
      Line 6 at 2021.
    """
    s = pd.read_csv(INTERIM / "stations.csv")
    opening = s["opening_year"].fillna(0); closing = s["closing_year"].fillna(9999)
    ref = 2026 if year == 2025 else year
    is_open = (opening <= ref) & (closing > year) & s["status"].ne("planned")
    uc = pd.Series(False, index=s.index)
    if year == 2025:   # Ontario Line + Scarborough Subway Extension: under construction by 2025
        uc |= s["status"].eq("planned")
    if year in (2016, 2021):
        uc |= s["line"].eq("Line 5")
    if year == 2016:
        uc |= s["line"].eq("Line 1") & s["opening_year"].eq(2017)
        uc |= s["line"].eq("Barrie GO Train") & s["name"].eq("Downsview Park")
    if year == 2021:
        uc |= s["line"].eq("Line 6")
    pts = gpd.GeoSeries(gpd.points_from_xy(s["lon"], s["lat"]), crs=4326).to_crs(UTM)
    xy = np.column_stack([pts.x, pts.y])
    return xy[is_open.values], xy[(is_open | uc).values], s


def transit_features(parcels, year):
    pts = rep_points(parcels)
    open_xy, open_uc_xy, s = station_sets(year)
    out = pd.DataFrame(index=parcels.index)
    out["transit_dist_station_open_m"] = cKDTree(open_xy).query(pts)[0]
    out["transit_dist_station_open_or_uc_m"] = cKDTree(open_uc_xy).query(pts)[0]

    # MTSA (secondary: boundaries approved 2025, same for every snapshot)
    mtsa = gpd.read_file(RAW / "mtsa_2025.geojson").to_crs(UTM)
    p = gpd.GeoDataFrame(geometry=gpd.points_from_xy(pts[:, 0], pts[:, 1]), crs=UTM, index=parcels.index)
    d = gpd.sjoin_nearest(p, mtsa[["geometry"]], distance_col="d")
    d = d[~d.index.duplicated()]
    out["mtsa_dist_m"] = d["d"]
    out["mtsa_in"] = (out["mtsa_dist_m"] == 0).astype("int8")

    # Location: distance to Union Station (the transit hub at the centre of Downtown)
    union = s[(s["name"] == "Union") & (s["line"] == "Line 1")].iloc[0]
    u = gpd.GeoSeries(gpd.points_from_xy([union["lon"]], [union["lat"]]), crs=4326).to_crs(UTM)
    out["loc_dist_union_m"] = np.hypot(pts[:, 0] - u.x[0], pts[:, 1] - u.y[0])
    return out


# ----------------------------------------------------------------------------- constraints
def constraint_features(parcels, year):
    out = pd.DataFrame(index=parcels.index)
    # Heritage: listed or designated on or before the snapshot date
    hr = gpd.read_file(RAW / "Heritage Register Data" / "HRAPQ32026_OpenData.shp").to_crs(UTM)
    first = hr[["LISTED", "DESIGNATED"]].min(axis=1)
    hr = hr[first <= SNAPSHOT_DATE[year]]
    j = gpd.sjoin_nearest(hr[["geometry"]], parcels[["geometry"]], max_distance=10)   # points on lot lines
    out["con_heritage"] = parcels.index.isin(j["index_right"]).astype("int8")

    # TRCA regulated area (2025 map; regulation limits change slowly)
    trca = gpd.read_file(RAW / "trca_regulation_limit_2025.geojson").to_crs(UTM)
    xmin, ymin, xmax, ymax = parcels.total_bounds
    trca = trca.cx[xmin:xmax, ymin:ymax].copy()
    trca["geometry"] = shapely.make_valid(trca.geometry.values)
    # Spatial index join on the individual polygons (a single union of these very detailed polygons
    # is far too slow), then intersection area only for the touching pairs.
    pairs = gpd.sjoin(parcels[["geometry"]], trca[["geometry"]], predicate="intersects")
    pg = parcels.geometry.values[parcels.index.get_indexer(pairs.index)]
    tg = trca.geometry.values[trca.index.get_indexer(pairs["index_right"])]
    inter = pd.Series(shapely.area(shapely.intersection(pg, tg)), index=pairs.index)
    inter = inter.groupby(level=0).sum()          # TRCA polygons may overlap: share capped at 1
    share = (inter / parcels.geometry.area.reindex(inter.index)).clip(upper=1)
    out["con_trca_share"] = share.reindex(parcels.index).fillna(0).values
    out["con_trca"] = (out["con_trca_share"] >= 0.10).astype("int8")   # at least 10% of the lot regulated
    return out


# ----------------------------------------------------------------------------- nearby activity
def load_permits():
    """Cleared (2000-2016, 2017+) and active permits, de-duplicated, located via Address Points.

    De-duplication: (PERMIT_NUM, REVISION_NUM) first, as decided; then one row per PERMIT_NUM
    (earliest revision) so that revisions don't double-count units or permits.
    """
    cols = ["PERMIT_NUM", "REVISION_NUM", "PERMIT_TYPE", "WORK", "GEO_ID", "APPLICATION_DATE",
            "ISSUED_DATE", "DWELLING_UNITS_CREATED", "DWELLING_UNITS_LOST"]
    files = ["building_permits_cleared_2000_2016.csv", "building_permits_cleared_2017_plus.csv",
             "building_permits_active.csv"]
    bp = pd.concat([pd.read_csv(RAW / f, usecols=cols, low_memory=False) for f in files])
    n0 = len(bp)
    bp["REVISION_NUM"] = bp["REVISION_NUM"].astype(str).str.zfill(2)
    bp = bp.drop_duplicates(["PERMIT_NUM", "REVISION_NUM"])
    n1 = len(bp)
    # The files use different date formats ('2000-10-17 00:00:00.000' vs '2019-07-05'); without
    # format="mixed" pandas infers one format and silently turns the other into NaT.
    bp["APPLICATION_DATE"] = pd.to_datetime(bp["APPLICATION_DATE"], format="mixed", errors="coerce")
    bp = bp.sort_values("REVISION_NUM").drop_duplicates("PERMIT_NUM")
    n2 = len(bp)
    work = bp["WORK"].astype(str).str.strip()
    bp["is_demo"] = work.eq("Demolition") | bp["PERMIT_TYPE"].astype(str).str.contains("Demolition")
    bp["is_new"] = work.eq("New Building")
    for c in ["DWELLING_UNITS_CREATED", "DWELLING_UNITS_LOST"]:
        bp[c] = pd.to_numeric(bp[c], errors="coerce").fillna(0)
    bp["net_units"] = bp["DWELLING_UNITS_CREATED"] - bp["DWELLING_UNITS_LOST"]

    ap = pd.read_csv(RAW / "address_points.csv", usecols=["ADDRESS_POINT_ID", "geometry"])
    xy = ap["geometry"].str.extract(r"\[\[?(-?[\d.]+),\s*(-?[\d.]+)")
    ap["lon"], ap["lat"] = xy[0].astype(float), xy[1].astype(float)
    # GEO_ID is stored as int in one file and text in others: make both keys integers
    def to_int_id(s):
        v = pd.to_numeric(s, errors="coerce")
        return v.where(v == np.floor(v)).astype("Int64")     # non-integer ids -> missing
    bp["GEO_ID"] = to_int_id(bp["GEO_ID"])
    ap["ADDRESS_POINT_ID"] = to_int_id(ap["ADDRESS_POINT_ID"])
    bp = bp.merge(ap[["ADDRESS_POINT_ID", "lon", "lat"]], left_on="GEO_ID",
                  right_on="ADDRESS_POINT_ID", how="left")
    report = {"rows in 3 files": n0, "after dedup permit+revision": n1, "unique permits": n2,
              "located via Address Points": int(bp["lon"].notna().sum())}
    bp = bp[bp["lon"].notna()]
    g = gpd.GeoSeries(gpd.points_from_xy(bp["lon"], bp["lat"]), crs=4326).to_crs(UTM)
    bp["x"], bp["y"] = g.x.values, g.y.values
    return bp.reset_index(drop=True), report


def _radius_pairs(tree, ev_xy, r):
    """All (event, parcel) index pairs with distance <= r, plus the distances."""
    lists = tree.query_ball_point(ev_xy, r=r, return_sorted=False)
    lens = np.fromiter((len(l) for l in lists), int, len(lists))
    ev = np.repeat(np.arange(len(lists)), lens)
    pa = np.concatenate([np.asarray(l, dtype=np.int64) for l in lists]) if lens.sum() else np.array([], int)
    return ev, pa


def activity_features(parcels, year, ozsa_pts, permits, all_parcels):
    """Counts within 250 m / 500 m of the parcel's representative point over the 5 years up to the
    snapshot, excluding events located on the parcel itself."""
    lo, hi = activity_window(year)
    pts = rep_points(parcels)
    tree = cKDTree(pts)
    oid = parcels["OBJECTID"].values
    out = pd.DataFrame(index=parcels.index)

    # OZ/SA applications: count unique applications (an application can have several points)
    a = ozsa_pts[ozsa_pts["DATE_SUBMITTED"].between(lo, hi)].reset_index(drop=True)
    axy = np.column_stack([a.geometry.x, a.geometry.y])
    ev, pa = _radius_pairs(tree, axy, 500)
    d = np.hypot(axy[ev, 0] - pts[pa, 0], axy[ev, 1] - pts[pa, 1])
    pr = pd.DataFrame({"pa": pa, "app": a["APPLICATION#"].values[ev], "d": d,
                       "own": a["OBJECTID"].values[ev] == oid[pa]})
    # an application that touches the parcel itself is excluded entirely for that parcel
    own_apps = pr.loc[pr["own"], ["pa", "app"]].drop_duplicates().assign(is_own=True)
    pr = pr.merge(own_apps, on=["pa", "app"], how="left")
    pr = pr[pr["is_own"].isna()]
    for r in (250, 500):
        n = pr[pr["d"] <= r].drop_duplicates(["pa", "app"]).groupby("pa").size()
        out[f"act_ozsa_{r}m"] = n.reindex(range(len(parcels))).fillna(0).values

    # Permits: demolition, new building, net dwelling units
    # Only permits that can affect these features: demolitions, new buildings, unit changes
    p = permits[permits["APPLICATION_DATE"].between(lo, hi) &
                (permits["is_demo"] | permits["is_new"] | permits["net_units"].ne(0))].reset_index(drop=True)
    pxy = p[["x", "y"]].values
    # parcel that contains each permit's address point (any parcel, not only the universe)
    own = gpd.sjoin(gpd.GeoDataFrame(geometry=gpd.points_from_xy(pxy[:, 0], pxy[:, 1]), crs=UTM),
                    all_parcels[["OBJECTID", "geometry"]], predicate="within")
    own = own[~own.index.duplicated()]["OBJECTID"].reindex(range(len(p))).values
    n = len(parcels)
    acc = {k: np.zeros(n) for k in ["demo_250", "demo_500", "new_250", "new_500", "units"]}
    demo, new, units = p["is_demo"].values, p["is_new"].values, p["net_units"].values
    for s in range(0, len(p), 5_000):            # chunks keep the pair arrays small
        sl = slice(s, s + 5_000)
        ev, pa = _radius_pairs(tree, pxy[sl], 500)
        ev = ev + s
        d = np.hypot(pxy[ev, 0] - pts[pa, 0], pxy[ev, 1] - pts[pa, 1])
        keep = own[ev] != oid[pa]
        ev, pa, d = ev[keep], pa[keep], d[keep]
        acc["demo_250"] += np.bincount(pa[demo[ev] & (d <= 250)], minlength=n)
        acc["demo_500"] += np.bincount(pa[demo[ev]], minlength=n)
        acc["new_250"] += np.bincount(pa[new[ev] & (d <= 250)], minlength=n)
        acc["new_500"] += np.bincount(pa[new[ev]], minlength=n)
        acc["units"] += np.bincount(pa, weights=units[ev], minlength=n)
    out["act_demo_250m"], out["act_demo_500m"] = acc["demo_250"], acc["demo_500"]
    out["act_newbldg_250m"], out["act_newbldg_500m"] = acc["new_250"], acc["new_500"]
    out["act_net_units_500m"] = acc["units"]
    return out


# ----------------------------------------------------------------------------- demand
def _num(x):
    return pd.to_numeric(pd.Series(x).astype(str).str.replace(",", "").str.strip(), errors="coerce")


def employment_areas(year):
    """Polygons with job counts for the survey that matches the snapshot's data vintage.

    2016/2021 snapshots: 2016 survey, Table 5 (32 Secondary Plan Areas, joined on plan number to the
      2017 Secondary Plan boundaries) + Downtown from Table 4 (511,200 jobs) minus the SPAs that lie
      inside Downtown (they are already counted), placed on the Downtown Plan boundary.
    2025: 2025 survey, Table 7 (51 SPAs incl. Downtown #41, already net of overlaps), current boundaries.
    Jobs outside SPAs/Downtown ('rest of city', ~60% in 2016) have no published geography and are
    not represented.
    """
    def read_sp(name):   # plan numbers are stored as text in the files
        g = gpd.read_file(RAW / name).to_crs(UTM)
        g["SECONDARY_PLAN_NUMBER"] = pd.to_numeric(g["SECONDARY_PLAN_NUMBER"], errors="coerce")
        return g.dropna(subset=["SECONDARY_PLAN_NUMBER"]).astype({"SECONDARY_PLAN_NUMBER": int})
    cur = read_sp("secondary_plans_current.geojson")
    downtown = cur.loc[cur["SECONDARY_PLAN_NUMBER"] == 41, "geometry"].union_all()
    assert not downtown.is_empty, "Downtown Plan (#41) not found"
    if year in (2016, 2021):
        t5 = pd.read_excel(RAW / "Toronto employment survey summary tables 2016" /
                           "toronto_employment_survey2016.xlsx", sheet_name="Table 5", header=None)
        t5 = t5[pd.to_numeric(t5[0], errors="coerce").notna()]
        jobs = pd.DataFrame({"num": t5[0].astype(int), "name": t5[1], "jobs": _num(t5[8]).values})
        sp = read_sp("secondary_plans_2017.geojson")
        sp = sp.dissolve("SECONDARY_PLAN_NUMBER").reset_index()
        areas = sp.merge(jobs, left_on="SECONDARY_PLAN_NUMBER", right_on="num")[["name", "jobs", "geometry"]]
        inside = areas.representative_point().within(downtown)
        dt_jobs = 511_200 - areas.loc[inside, "jobs"].sum()
        dt_geom = downtown.difference(areas.loc[inside].union_all())
        areas = pd.concat([areas, gpd.GeoDataFrame({"name": ["Downtown (net of SPAs inside)"],
                                                     "jobs": [dt_jobs]}, geometry=[dt_geom], crs=UTM)])
    else:
        t7 = pd.read_excel(RAW / "Toronto employment survey summary tables 2025.xlsx",
                           sheet_name="Table 7", header=None)
        t7 = t7[pd.to_numeric(t7[0], errors="coerce").notna()]
        jobs = pd.DataFrame({"num": t7[0].astype(int), "name": t7[1], "jobs": _num(t7[8]).values})
        cur = cur.dissolve("SECONDARY_PLAN_NUMBER").reset_index()
        areas = cur.merge(jobs, left_on="SECONDARY_PLAN_NUMBER", right_on="num")[["name", "jobs", "geometry"]]
    return gpd.GeoDataFrame(areas, crs=UTM).reset_index(drop=True)


def jobs_grid(areas, step=None):
    """Spread each area's jobs evenly over a 250 m grid (or `step` m) of points inside it."""
    step = step or JOBS_GRID_M
    rows = []
    for _, a in areas.iterrows():
        xmin, ymin, xmax, ymax = a.geometry.bounds
        gx, gy = np.meshgrid(np.arange(xmin, xmax + step, step), np.arange(ymin, ymax + step, step))
        cand = np.column_stack([gx.ravel(), gy.ravel()])
        ins = shapely.contains_xy(a.geometry, cand[:, 0], cand[:, 1])
        xy = cand[ins] if ins.any() else np.array([[a.geometry.representative_point().x,
                                                     a.geometry.representative_point().y]])
        rows.append(np.column_stack([xy, np.full(len(xy), a["jobs"] / len(xy))]))
    return np.vstack(rows)


def jobs_within_5km(parcels, year):
    """Sum of jobs * exp(-d / 2 km) over job points within 5 km of the parcel."""
    grid = jobs_grid(employment_areas(year))
    out = kernel_sum(rep_points(parcels), grid)
    return pd.Series(out, index=parcels.index, name="dem_jobs_5km")


def kernel_sum(pts, grid):
    """For each point: sum of grid weight * exp(-d / 2 km) over grid points within 5 km.
    `grid` = array of (x, y, weight), e.g. from jobs_grid(); also used for homes in notebook 07."""
    tree = cKDTree(grid[:, :2])
    out = np.zeros(len(pts))
    for s in range(0, len(pts), 50_000):          # chunks keep memory small
        chunk = pts[s:s + 50_000]
        lists = tree.query_ball_point(chunk, r=JOBS_RADIUS_M, return_sorted=False)
        lens = np.fromiter((len(l) for l in lists), int, len(lists))
        ev = np.repeat(np.arange(len(lists)), lens)
        gi = np.concatenate([np.asarray(l, int) for l in lists])
        d = np.hypot(chunk[ev, 0] - grid[gi, 0], chunk[ev, 1] - grid[gi, 1])
        out[s:s + len(chunk)] = np.bincount(ev, weights=grid[gi, 2] * np.exp(-d / JOBS_DECAY_M),
                                            minlength=len(chunk))
    return out


def _profile_2016():
    """2016 Census profile (140 nbhds): one row per neighbourhood number."""
    p = pd.read_csv(RAW / "neighbourhood-profiles-2016-140-model.csv", low_memory=False)
    nb_cols = p.columns[6:]
    num = _num(p.loc[p["Characteristic"] == "Neighbourhood Number", nb_cols].iloc[0]).astype(int).values
    def row(label):
        r = p.loc[p["Characteristic"].str.strip() == label, nb_cols].iloc[0]
        return _num(r).values
    return pd.DataFrame({"nbhd140": num, "pop16": row("Population, 2016"), "pop11": row("Population, 2011"),
                         "occ16": row("Private dwellings occupied by usual residents"),
                         "hh16": row("Total - Private households by tenure - 25% sample data"),
                         "renter16": row("Renter")})


def _profile_2011():
    p = pd.read_csv(RAW / "neighbourhood-profiles-2011-140-model.csv", low_memory=False)
    nb_cols = p.columns[5:]
    names = pd.Series(nb_cols)
    r = p.loc[p["Attribute"].str.strip() == "Private dwellings occupied by usual residents", nb_cols].iloc[0]
    return pd.DataFrame({"name": names.values, "occ11": _num(r).values})


def neighbourhood_tables(year):
    """Neighbourhood-level demand variables for the snapshot's census vintage, with polygons."""
    if year in (2016, 2021):
        nb = gpd.read_file(RAW / "neighbourhoods_140.geojson").to_crs(UTM)
        nb["nbhd140"] = nb["AREA_SHORT_CODE"].astype(int)
        p16 = _profile_2016()
        # 2011 profile columns are neighbourhood names; match through the 2016 name -> number map
        p16_raw = pd.read_csv(RAW / "neighbourhood-profiles-2016-140-model.csv", low_memory=False, nrows=1)
        name_to_num = dict(zip(p16_raw.columns[6:], p16["nbhd140"]))
        p11 = _profile_2011()
        p11["nbhd140"] = p11["name"].map(name_to_num)
        t = nb.merge(p16, on="nbhd140", how="left").merge(p11[["nbhd140", "occ11"]], on="nbhd140", how="left")
        t["dem_nbhd_pop_growth"] = t["pop16"] / t["pop11"] - 1
        t["dem_nbhd_dwelling_growth"] = t["occ16"] / t["occ11"] - 1
        t["dem_nbhd_renter_share"] = t["renter16"] / t["hh16"]
        t["dem_nbhd_dwellings_per_ha"] = t["occ16"] / (t.area / 1e4)
        t["census_unmatched_2011"] = t["occ11"].isna()
        return t
    # 2025: 2021 profile on 158 nbhds; growth computed on the 140 parent (158 nests in 140)
    x = pd.read_excel(RAW / "neighbourhood-profiles-2021-158-model.xlsx", sheet_name="hd2021_census_profile")
    lab = x.columns[0]; nb_cols = x.columns[1:]
    def row(label):
        return _num(x.loc[x[lab].astype(str).str.strip() == label, nb_cols].iloc[0]).values
    p21 = pd.DataFrame({"nbhd158": row("Neighbourhood Number").astype(int),
                        "pop21": row("Total - Age groups of the population - 25% sample data"),
                        "hh21": row("Total - Private households by tenure - 25% sample data"),
                        "renter21": row("Renter")})
    nb = gpd.read_file(RAW / "neighbourhoods_158.geojson").to_crs(UTM)
    nb["nbhd158"] = nb["AREA_SHORT_CODE"].astype(int)
    t = nb.merge(p21, on="nbhd158", how="left")
    parent = nb158_parent()
    t = t.merge(parent, on="nbhd158", how="left")
    agg = t.groupby("nbhd140")[["pop21", "hh21"]].sum().reset_index()
    p16 = _profile_2016()
    g = agg.merge(p16, on="nbhd140")
    g["dem_nbhd_pop_growth"] = g["pop21"] / g["pop16"] - 1
    g["dem_nbhd_dwelling_growth"] = g["hh21"] / g["hh16"] - 1
    t = t.merge(g[["nbhd140", "dem_nbhd_pop_growth", "dem_nbhd_dwelling_growth"]], on="nbhd140", how="left")
    t["dem_nbhd_renter_share"] = t["renter21"] / t["hh21"]
    t["dem_nbhd_dwellings_per_ha"] = t["hh21"] / (t.area / 1e4)
    return t


def nb158_parent():
    """Each 158-model neighbourhood's 140-model parent (largest overlap) and the overlap share."""
    nb140 = gpd.read_file(RAW / "neighbourhoods_140.geojson").to_crs(UTM)
    nb158 = gpd.read_file(RAW / "neighbourhoods_158.geojson").to_crs(UTM)
    nb140["nbhd140"] = nb140["AREA_SHORT_CODE"].astype(int)
    nb158["nbhd158"] = nb158["AREA_SHORT_CODE"].astype(int)
    ov = gpd.overlay(nb158[["nbhd158", "geometry"]], nb140[["nbhd140", "geometry"]], how="intersection")
    ov["a"] = ov.area
    ov = ov.sort_values("a", ascending=False).drop_duplicates("nbhd158")
    ov = ov.merge(nb158.assign(a158=nb158.area)[["nbhd158", "a158"]], on="nbhd158")
    ov["overlap_share"] = ov["a"] / ov["a158"]
    return ov[["nbhd158", "nbhd140", "overlap_share"]]


def neighbourhood_ids(parcels):
    """Both neighbourhood ids for every parcel (point in polygon). Ids are never model features."""
    p = gpd.GeoDataFrame(geometry=gpd.points_from_xy(*rep_points(parcels).T), crs=UTM, index=parcels.index)
    out = pd.DataFrame(index=parcels.index)
    for f, col in [("neighbourhoods_158.geojson", "nbhd158"), ("neighbourhoods_140.geojson", "nbhd140")]:
        nb = gpd.read_file(RAW / f).to_crs(UTM)
        nb[col] = nb["AREA_SHORT_CODE"].astype(int)
        j = gpd.sjoin_nearest(p, nb[[col, "geometry"]], max_distance=200)   # lake-edge lots
        out[col] = j[~j.index.duplicated()][col]
    return out


def demand_features(parcels, year, ids):
    out = pd.DataFrame(index=parcels.index)
    out["dem_jobs_5km"] = jobs_within_5km(parcels, year)
    t = neighbourhood_tables(year)
    key = "nbhd140" if year in (2016, 2021) else "nbhd158"
    cols = ["dem_nbhd_pop_growth", "dem_nbhd_dwelling_growth", "dem_nbhd_renter_share",
            "dem_nbhd_dwellings_per_ha"]
    m = ids[[key]].merge(t[[key] + cols], on=key, how="left")
    m.index = parcels.index
    return out.join(m[cols])


# ----------------------------------------------------------------------------- zoning (experiment only)
def zoning_features(parcels, bf):
    """Current zoning: ONLY for the with/without-zoning experiment (leakage risk)."""
    pts = gpd.GeoDataFrame(geometry=gpd.points_from_xy(*rep_points(parcels).T), crs=UTM, index=parcels.index)
    za = gpd.read_file(RAW / "Zoning Area - 4326.geojson", columns=["FSI_TOTAL"]).to_crs(UTM)
    zh = gpd.read_file(RAW / "Zoning Height Overlay - 4326.geojson", columns=["HT_LABEL"]).to_crs(UTM)
    out = pd.DataFrame(index=parcels.index)
    out["zoning_category"] = parcels["zone_category"].values
    out["zoning_not_in_bylaw"] = (parcels["zone_category"] == "not_in_bylaw").astype("int8").values
    j = gpd.sjoin(pts, za, predicate="within"); j = j[~j.index.duplicated()]
    out["zoning_fsi"] = j["FSI_TOTAL"].where(j["FSI_TOTAL"] >= 0)
    j = gpd.sjoin(pts, zh, predicate="within"); j = j[~j.index.duplicated()]
    out["zoning_allowed_height_m"] = j["HT_LABEL"]
    out["zoning_height_gap_m"] = out["zoning_allowed_height_m"] - bf["bf_max_height_m"]
    out["zoning_far_gap"] = out["zoning_fsi"] - bf["bf_far"]
    return out


# ----------------------------------------------------------------------------- feature metadata
# name -> (group, units, source, description). Used for FEATURES.md and the leakage audit.
FEATURE_META = {
    "lot_area_m2": ("lot", "m²", "Property Boundaries (current)", "Lot area"),
    "lot_perimeter_m": ("lot", "m", "Property Boundaries (current)", "Lot perimeter"),
    "lot_compactness": ("lot", "0-1", "Property Boundaries (current)", "4πA/P² (1 = circle, low = long/irregular)"),
    "lot_frontage_m": ("lot", "m", "Property Boundaries (current)", "Short side of minimum rotated rectangle (approx. frontage)"),
    "bf_building_count": ("built_form", "count", "3D Massing", "Buildings whose representative point is in the lot"),
    "bf_coverage": ("built_form", "0-1", "3D Massing", "Building footprint / lot area (capped at 1)"),
    "bf_max_height_m": ("built_form", "m", "3D Massing", "Tallest building piece on the lot; height = EleZ (2016) / AVG_HEIGHT (2019, 2025) — comparable fields"),
    "bf_mean_height_m": ("built_form", "m", "3D Massing", "Footprint-weighted mean height"),
    "bf_floors": ("built_form", "floors", "3D Massing", "Max height / 3 m"),
    "bf_far": ("built_form", "ratio", "3D Massing", "Σ(footprint × max(1, height/3)) / lot area"),
    "bf_no_building": ("built_form", "0/1", "3D Massing", "No building piece ≥ 10 m² on the lot"),
    "transit_dist_station_open_m": ("transit", "m", "TTC GTFS + GO stations + opening years", "Distance to nearest subway/LRT/RT/GO station open at the snapshot"),
    "transit_dist_station_open_or_uc_m": ("transit", "m", "TTC GTFS + GO stations + opening years", "Same, including stations under construction at the snapshot"),
    "mtsa_in": ("mtsa", "0/1", "MTSA (approved 2025) — SECONDARY", "Inside a Major Transit Station Area (quarantined: own experiment)"),
    "mtsa_dist_m": ("mtsa", "m", "MTSA (approved 2025) — SECONDARY", "Distance to nearest MTSA, 0 inside (quarantined: own experiment)"),
    "loc_dist_union_m": ("location", "m", "Station coordinates", "Distance to Union Station"),
    "con_heritage": ("constraints", "0/1", "Heritage Register (listed/designated date ≤ snapshot)", "Heritage property on the lot"),
    "con_trca": ("constraints", "0/1", "TRCA Regulation Limit 2025", "≥10% of the lot inside the TRCA regulated area"),
    "con_trca_share": ("constraints", "0-1", "TRCA Regulation Limit 2025", "Share of lot inside the regulated area"),
    "act_ozsa_250m": ("activity", "count", "Development Applications (5 yrs before)", "OZ/SA applications within 250 m (excl. own lot)"),
    "act_ozsa_500m": ("activity", "count", "Development Applications (5 yrs before)", "OZ/SA applications within 500 m (excl. own lot)"),
    "act_demo_250m": ("activity", "count", "Building permits (5 yrs before)", "Demolition permits within 250 m (excl. own lot)"),
    "act_demo_500m": ("activity", "count", "Building permits (5 yrs before)", "Demolition permits within 500 m (excl. own lot)"),
    "act_newbldg_250m": ("activity", "count", "Building permits (5 yrs before)", "New building permits within 250 m (excl. own lot)"),
    "act_newbldg_500m": ("activity", "count", "Building permits (5 yrs before)", "New building permits within 500 m (excl. own lot)"),
    "act_net_units_500m": ("activity", "units", "Building permits (5 yrs before)", "Dwelling units created − lost, permits within 500 m (excl. own lot)"),
    "dem_jobs_5km": ("demand", "jobs (decayed)", "Employment Survey (SPAs + Downtown)", "Σ jobs × exp(−d/2 km), job points within 5 km"),
    "dem_nbhd_pop_growth": ("demand", "ratio", "Neighbourhood Profiles", "Neighbourhood population growth over the previous census period"),
    "dem_nbhd_dwelling_growth": ("demand", "ratio", "Neighbourhood Profiles", "Growth in occupied dwellings over the previous census period"),
    "dem_nbhd_renter_share": ("demand", "0-1", "Neighbourhood Profiles", "Renter households / all households"),
    "dem_nbhd_dwellings_per_ha": ("demand", "per ha", "Neighbourhood Profiles", "Occupied dwellings per hectare of neighbourhood"),
    "zoning_not_in_bylaw": ("zoning", "0/1", "Zoning By-law 569-2013 (current)", "Parcel not covered by By-law 569-2013"),
    "zoning_fsi": ("zoning", "ratio", "Zoning Area (current)", "Permitted FSI (only RA/CR-type zones)"),
    "zoning_allowed_height_m": ("zoning", "m", "Height Overlay (current)", "Permitted height"),
    "zoning_height_gap_m": ("zoning", "m", "Height Overlay + massing", "Allowed − built height"),
    "zoning_far_gap": ("zoning", "ratio", "Zoning Area + massing", "Permitted FSI − built FAR"),
}
CATEGORICAL = ["zoning_category"]

# Date of the data each source contributes, per snapshot (for the leakage audit)
SOURCE_DATE = {
    "Property Boundaries (current)": {2016: "2026 (current)", 2021: "2026 (current)", 2025: "2026 (current)"},
    "3D Massing": {2016: "2016", 2021: "2019", 2025: "2025"},
    "TTC GTFS + GO stations + opening years": {2016: "stations open ≤ 2016", 2021: "open ≤ 2021",
                                               2025: "open today (2026); UC incl. Ontario Line + Scarborough ext."},
    "MTSA (approved 2025) — SECONDARY": {2016: "2025", 2021: "2025", 2025: "2025"},
    "Station coordinates": {2016: "fixed location", 2021: "fixed location", 2025: "fixed location"},
    "Heritage Register (listed/designated date ≤ snapshot)": {2016: "≤ 2016-12-31", 2021: "≤ 2021-12-31", 2025: "≤ 2025-12-31"},
    "TRCA Regulation Limit 2025": {2016: "2025", 2021: "2025", 2025: "2025"},
    "Development Applications (5 yrs before)": {2016: "2012-01-01..2016-12-31", 2021: "2017-01-01..2021-12-31", 2025: "2021-01-01..2025-12-31"},
    "Building permits (5 yrs before)": {2016: "2012-01-01..2016-12-31", 2021: "2017-01-01..2021-12-31", 2025: "2021-01-01..2025-12-31"},
    "Employment Survey (SPAs + Downtown)": {2016: "2016 survey", 2021: "2016 survey", 2025: "2025 survey"},
    "Neighbourhood Profiles": {2016: "Census 2011→2016", 2021: "Census 2011→2016", 2025: "Census 2016→2021"},
    "Zoning By-law 569-2013 (current)": {2016: "2026 (current)", 2021: "2026 (current)", 2025: "2026 (current)"},
    "Zoning Area (current)": {2016: "2026 (current)", 2021: "2026 (current)", 2025: "2026 (current)"},
    "Height Overlay (current)": {2016: "2026 (current)", 2021: "2026 (current)", 2025: "2026 (current)"},
    "Height Overlay + massing": {2016: "2026 + 2016", 2021: "2026 + 2019", 2025: "2026 + 2025"},
    "Zoning Area + massing": {2016: "2026 + 2016", 2021: "2026 + 2019", 2025: "2026 + 2025"},
}
