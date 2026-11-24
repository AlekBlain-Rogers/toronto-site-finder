"""Using the final model (notebook 07): 2025 forecast, tiers, explanations, Housing Demand Score,
ethics checks and exports for a web map.

Everything here reuses the frozen model `models/final_nn.pt` and its 2016-fitted preprocessing;
nothing is re-trained except the isotonic-calibration demonstration (2016 out-of-fold only).
"""
import json
import re

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
import torch
from scipy.spatial import cKDTree
from sklearn.metrics import average_precision_score

import features as F
import model as M

RAW, PROCESSED, UTM = F.RAW, M.PROCESSED, F.UTM

# ----------------------------------------------------------------------------- model + scoring
def load_final(path=M.MODELS / "final_nn.pt"):
    """Rebuild the frozen network and its fitted preprocessing from the saved bundle."""
    b = torch.load(path, weights_only=False)
    cfg, d = b["config"], b["preprocessor"]
    p = cfg["params"]
    net = M.SiteMLP(b["n_in"], hidden=p["hidden"], dropout=p["dropout"], batchnorm=p["batchnorm"])
    net.load_state_dict(b["state_dict"]); net.eval()
    pp = M.Preprocessor(no_log=d["no_log"])
    pp.cols, pp.missing_cols, pp.categories = d["cols"], d["missing_cols"], d["categories"]
    pp.cat_cols = list(d["categories"])
    pp.medians, pp.mean, pp.std = (pd.Series(d[k]) for k in ("medians", "mean", "std"))
    return {"model": net, "pp": pp, "cols": d["cols"], "cfg": cfg, "kind": "mlp"}


def score(bundle, df):
    return M.predict_full(bundle, df)


# ----------------------------------------------------------------------------- tiers
TIERS = [("Top 1%", 0.01), ("1-5%", 0.05), ("5-10%", 0.10), ("10-25%", 0.25), ("Rest", 1.0)]
TIER_NAMES = [t for t, _ in TIERS]


def percentile_rank(s):
    """0 < pct <= 100; 1 = the highest-scoring 1% of parcels (lower is better)."""
    order = np.argsort(-np.asarray(s), kind="stable")
    pct = np.empty(len(s)); pct[order] = np.arange(1, len(s) + 1) / len(s) * 100
    return pct


def tier_of(pct):
    """Tier from percentile; a tier holds the best ceil(share * n) ranks, as in model.evaluate()."""
    pct = np.asarray(pct); n = len(pct)
    rank = np.rint(pct * n / 100).astype(int)
    cut = [int(np.ceil(b * n)) for _, b in TIERS]
    idx = np.searchsorted(cut, rank, side="left")
    return pd.Categorical.from_codes(idx, categories=TIER_NAMES, ordered=True)


def tier_hit_rates(y, s):
    """Observed share of parcels with an OZ/SA application (2022-2025) per tier on the 2021 test."""
    t = pd.DataFrame({"tier": tier_of(percentile_rank(s)), "y": y})
    g = t.groupby("tier", observed=False)["y"].agg(parcels="size", sites="sum", hit_rate="mean")
    g["lift"] = g["hit_rate"] / t["y"].mean()
    g["share_of_all_sites"] = g["sites"] / t["y"].sum()
    return g


# ----------------------------------------------------------------------------- flags
RES_ZONES = {"residential", "residential_apartment", "commercial_residential", "commercial_res_employment"}


def zone_use(cat):
    """Residential / mixed-use filter from CURRENT zoning (valid at forecast time).
    Parcels outside By-law 569-2013 ('not_in_bylaw') have no category -> 'unknown'."""
    cat = pd.Series(cat)
    out = np.where(cat.isin(RES_ZONES), "residential_or_mixed",
                   np.where(cat.eq("not_in_bylaw"), "unknown (not in by-law 569-2013)", "non_residential"))
    return pd.Series(out, index=cat.index)


IN_PROGRESS = {"Active", "Under Review", "Built"}

# ----------------------------------------------------------------------------- investor view (outputs only)
PRIVATE_MARKET_ZONES = {"residential", "residential_apartment", "commercial_residential",
                        "commercial_res_employment", "commercial_local"}
INSTITUTIONAL_ZONES = {"institutional", "open_space", "utility_transportation"}
LAND_TYPES = ["private_market", "institutional", "zoning_unknown", "residential_unknown_zone", "employment"]
LAND_TYPE_LABEL = {"private_market": "private market (residential / mixed-use / commercial zone)",
                   "institutional": "institutional / public (I, IH, IE, IS, IPW, open space, utility)",
                   "zoning_unknown": "zoning unknown, verify (outside By-law 569-2013)",
                   "residential_unknown_zone": "zoning unknown, contains a registered rental apartment building",
                   "employment": "employment land (E, EH, EL, EO)"}


def land_type(cat, rental_buildings=None):
    """Who could realistically buy the parcel, from CURRENT zoning (valid at forecast time).
    private_market           residential (R*, RA), mixed-use (CR, CRE), local commercial (CL)
    institutional            institutional (I, IH, IE, IS, IPW), open space, utility / transportation
    zoning_unknown           outside By-law 569-2013 (former by-laws): "zoning unknown, verify"
    residential_unknown_zone zoning_unknown AND the parcel holds a registered rental apartment building
                             (needs `rental_buildings`, the number of such buildings per parcel)
    employment               E, EH, EL, EO: private, but housing needs an employment-land conversion
    """
    cat = pd.Series(cat)
    out = pd.Series(np.select([cat.isin(PRIVATE_MARKET_ZONES), cat.isin(INSTITUTIONAL_ZONES), cat.eq("not_in_bylaw")],
                              ["private_market", "institutional", "zoning_unknown"], "employment"), index=cat.index)
    if rental_buildings is not None:
        rb = np.asarray(rental_buildings)
        out[(out == "zoning_unknown").to_numpy() & (rb > 0)] = "residential_unknown_zone"
    return out


STOREY_M = F.FLOOR_HEIGHT_M          # 3 m per storey, as for bf_floors


def unused_capacity(f, max_far=1.0):
    """Investor-view fields (NOT model inputs):
    unused_height_m  zoning height limit (Height Overlay) minus the tallest existing building
    built_far        current floor-area ratio (bf_far)
    soft_site        HEADLINE: private_market AND unused height >= 4 storeys (12 m) AND built FAR < 1.0
    soft_site_3      secondary, looser: >= 3 storeys (9 m); 75% of these are house lots with a 10 m limit
    Parcels without a mapped height limit (most RA, all non-569 parcels) get NaN and are never soft sites."""
    out = pd.DataFrame(index=f.index)
    out["unused_height_m"] = f["zoning_allowed_height_m"] - f["bf_max_height_m"]
    out["built_far"] = f["bf_far"]
    pm = land_type(f["zoning_category"]).to_numpy() == "private_market"
    low = out["built_far"] < max_far
    out["soft_site"] = (pm & low & (out["unused_height_m"] >= 4 * STOREY_M)).astype("int8")
    out["soft_site_3"] = (pm & low & (out["unused_height_m"] >= 3 * STOREY_M)).astype("int8")
    return out


# ----------------------------------------------------------------------------- v1.1: recent construction / history
# Permit classes counted as (major) new construction
NEW_BUILDING_WORK = {"New Building"}
NEW_BUILDING_TYPES = {"New Building", "New Houses"}
MAJOR_CONSTRUCTION_WORK = {"Partial Permit - Shoring", "Partial Permit - Foundation", "Partial Permit - Structural Framing",
                           "Partial Permit - Other", "Shoring"}
ACCESSORY_STRUCTURES = ["Garage", "Accessory", "Shed", "Carport", "Deck", "Fence", "Pool", "Retaining Wall", "Sign",
                        "Tent", "Canopy"]
DEAD_STATUSES = {"Refusal Notice", "Pending Cancellation", "Revocation Pending", "Cancelled", "Refused", "Revoked",
                 "Abandoned", "Application Withdrawn"}
OPEN_STATUSES = {"Inspection", "Permit Issued", "Revision Issued", "Under Review", "Issuance Pending",
                 "Examiner's Notice Sent", "Not Started", "Work Not Started", "Response Received", "Ready for Issuance",
                 "Application Acceptable", "Open"}
_STREET_TYPE = {"ST": "St", "AVE": "Ave", "RD": "Rd", "BLVD": "Blvd", "DR": "Dr", "CRES": "Cres", "CRT": "Crt", "PL": "Pl",
                "LANE": "Lane", "SQ": "Sq", "TER": "Ter", "WAY": "Way", "CIR": "Cir", "GDNS": "Gdns", "PKWY": "Pkwy",
                "TRL": "Trl", "GT": "Gt", "PARK": "Park"}


def construction_permits(since="2016-01-01"):
    """Building permits that signal new construction (v1.1 rule), located as points (EPSG:32617).

    Counted: work "New Building" or permit type "New Building" / "New Houses", or a major-construction partial permit
    (shoring, foundation, structural framing, other partial); not an accessory structure; not cancelled / refused /
    revoked; and issued on or after `since`, or a new-building permit still in the ACTIVE file (issued or not).
    Located by GEO_ID -> Address Point; if missing, by the street address string -> Address Point ADDRESS_FULL."""
    cols = ["PERMIT_NUM", "PERMIT_TYPE", "STRUCTURE_TYPE", "WORK", "GEO_ID", "ISSUED_DATE", "STATUS",
            "DWELLING_UNITS_CREATED", "STREET_NUM", "STREET_NAME", "STREET_TYPE", "STREET_DIRECTION"]
    fr = []
    for f, src in [("building_permits_cleared_2000_2016.csv", "cleared"), ("building_permits_cleared_2017_plus.csv", "cleared"),
                   ("building_permits_active.csv", "active")]:
        d = pd.read_csv(RAW / f, usecols=lambda c: c in cols, low_memory=False); d["src"] = src; fr.append(d)
    bp = pd.concat(fr, ignore_index=True)
    for c in ["WORK", "PERMIT_TYPE", "STRUCTURE_TYPE", "STATUS"]:
        bp[c] = bp[c].astype(str).str.strip()
    bp["ISSUED_DATE"] = pd.to_datetime(bp["ISSUED_DATE"], format="mixed", errors="coerce")
    new_bldg = bp["WORK"].isin(NEW_BUILDING_WORK) | bp["PERMIT_TYPE"].isin(NEW_BUILDING_TYPES)
    major = bp["WORK"].isin(MAJOR_CONSTRUCTION_WORK)
    accessory = bp["STRUCTURE_TYPE"].str.contains("|".join(ACCESSORY_STRUCTURES), case=False, na=False)
    alive = ~bp["STATUS"].isin(DEAD_STATUSES)
    keep = (new_bldg | major) & ~accessory & alive & ((bp["ISSUED_DATE"] >= since) | (bp["src"].eq("active") & new_bldg))
    bp = bp[keep].copy()
    ap = pd.read_csv(RAW / "address_points.csv", usecols=["ADDRESS_POINT_ID", "ADDRESS_FULL", "geometry"])
    xy = ap["geometry"].str.extract(r"\[\[?(-?[\d.]+),\s*(-?[\d.]+)").astype(float)
    ap["lon"], ap["lat"] = xy[0], xy[1]
    ap["ADDRESS_POINT_ID"] = pd.to_numeric(ap["ADDRESS_POINT_ID"], errors="coerce").astype("Int64")
    gid = pd.to_numeric(bp["GEO_ID"], errors="coerce")
    bp["GEO_ID"] = gid.where(gid == np.floor(gid)).astype("Int64")
    bp = bp.merge(ap[["ADDRESS_POINT_ID", "lon", "lat"]], left_on="GEO_ID", right_on="ADDRESS_POINT_ID", how="left")
    key = (bp["STREET_NUM"].astype(str).str.strip() + " " + bp["STREET_NAME"].astype(str).str.strip().str.title() + " " +
           bp["STREET_TYPE"].astype(str).str.strip().str.upper().map(_STREET_TYPE).fillna("") + " " +
           bp["STREET_DIRECTION"].astype(str).str.strip().str.upper().map({"E": "E", "W": "W", "N": "N", "S": "S"}).fillna("")
           ).str.replace(r"\s+", " ", regex=True).str.strip()
    apk = ap.drop_duplicates("ADDRESS_FULL").set_index("ADDRESS_FULL")
    miss = bp["lon"].isna()
    bp.loc[miss, "lon"] = key[miss].map(apk["lon"]); bp.loc[miss, "lat"] = key[miss].map(apk["lat"])
    rep = {"permits matching the rule": len(bp), "located": int(bp["lon"].notna().sum()),
           "located by GEO_ID": int((~miss).sum())}
    bp = bp[bp["lon"].notna()]
    g = gpd.GeoDataFrame(bp.drop(columns=["lon", "lat"]), geometry=gpd.points_from_xy(bp["lon"], bp["lat"]), crs=4326)
    return g.to_crs(UTM), rep


def points_to_parcels(points, parcels_utm, snap_m=30):
    """OBJECTID for each point: the parcel containing it, else the nearest parcel within `snap_m` metres."""
    j = gpd.sjoin(points, parcels_utm[["OBJECTID", "geometry"]], predicate="within", how="left")
    j = j[~j.index.duplicated()]
    miss = j["OBJECTID"].isna()
    if miss.any() and snap_m > 0:
        n = gpd.sjoin_nearest(points[miss.values], parcels_utm[["OBJECTID", "geometry"]], max_distance=snap_m, how="left")
        n = n[~n.index.duplicated()]
        j.loc[n.index, "OBJECTID"] = n["OBJECTID"]
    return j[j["OBJECTID"].notna()].assign(OBJECTID=lambda t: t["OBJECTID"].astype(int))


def recent_construction(parcels_utm):
    """Per parcel: recent_construction (bool), the latest qualifying permit's year and whether any is still open."""
    pts, rep = construction_permits()
    j = points_to_parcels(pts, parcels_utm)
    g = j.groupby("OBJECTID").agg(recent_construction_year=("ISSUED_DATE", lambda d: d.dt.year.max()),
                                  open_=("STATUS", lambda s: s.isin(OPEN_STATUSES).any()))
    out = pd.DataFrame({"OBJECTID": parcels_utm["OBJECTID"].to_numpy()})
    out = out.merge(g, left_on="OBJECTID", right_index=True, how="left")
    out["recent_construction"] = out["open_"].notna()
    out["recent_construction_status"] = np.where(out["open_"].isna(), None,
                                                 np.where(out["open_"] == True, "open permit (under construction or pending)",
                                                          "permits closed (likely built)"))
    out["recent_construction_year"] = out["recent_construction_year"].astype("Int64")
    rep["parcels flagged"] = int(out["recent_construction"].sum())
    return out.drop(columns="open_"), rep


def prior_ozsa(object_ids, start="2016-01-01", end="2022-12-31"):
    """Information only: an OZ/SA application on the parcel itself submitted in [start, end] (latest year + status)."""
    oz = pd.read_parquet(F.INTERIM / "ozsa_points_matched.parquet", columns=["APPLICATION#", "DATE_SUBMITTED", "STATUS", "OBJECTID"])
    oz = oz[oz["OBJECTID"].notna() & oz["DATE_SUBMITTED"].between(start, end)].sort_values("DATE_SUBMITTED")
    last = oz.groupby(oz["OBJECTID"].astype(int)).agg(prior_ozsa_year=("DATE_SUBMITTED", lambda d: d.dt.year.iloc[-1]),
                                                       prior_ozsa_status=("STATUS", "last"))
    out = pd.DataFrame({"OBJECTID": np.asarray(object_ids)}).merge(last, left_on="OBJECTID", right_index=True, how="left")
    out["prior_ozsa_2016_2022"] = out["prior_ozsa_year"].notna()
    out["prior_ozsa_year"] = out["prior_ozsa_year"].astype("Int64")
    return out


def new_footprint_since_2016(parcels_utm, min_area_m2=40, max_overlap=0.5):
    """Information only (failed the v1.1 evidence test): the parcel holds a 2025 massing footprint >= 40 m2 whose
    representative point is outside every 2016 footprint and that overlaps 2016 footprints by < 50%."""
    m16 = gpd.read_file(F.MASSING_FILE[2016], engine="pyogrio", columns=["EleZ"]).to_crs(UTM)
    m25 = gpd.read_file(F.MASSING_FILE[2025], engine="pyogrio", columns=["AVG_HEIGHT"]).to_crs(UTM)
    m25["area"] = m25.area
    rp = gpd.GeoDataFrame(geometry=m25.representative_point(), crs=UTM, index=m25.index)
    inside = gpd.sjoin(rp, m16[["geometry"]], predicate="within").index.unique()
    cand = m25[~m25.index.isin(inside) & (m25["area"] >= min_area_m2)]
    ov = gpd.overlay(cand[["geometry"]].reset_index(), m16[["geometry"]], how="intersection", keep_geom_type=True)
    share = (ov.assign(a=ov.area).groupby("index")["a"].sum() / cand["area"]).reindex(cand.index).fillna(0)
    new = cand[share < max_overlap]
    j = points_to_parcels(gpd.GeoDataFrame(geometry=new.representative_point(), crs=UTM), parcels_utm, snap_m=0)
    return parcels_utm["OBJECTID"].isin(set(j["OBJECTID"])).to_numpy()


# ----------------------------------------------------------------------------- residential share of labels
RES_RE = re.compile(r"residential|dwelling|\bunits?\b|condo|apartment|townho|rental|stacked|semi-detached|"
                    r"detached|\bhomes?\b|mixed[- ]use|student|seniors|retirement|long[- ]term care|"
                    r"suites?\b|houses?\b|\bSFD\b|\blots?\b for", re.I)
NONRES_RE = re.compile(r"office|retail|commercial|industrial|warehouse|school|hospital|dealership|gas station|"
                       r"restaurant|place of worship|church|mosque|temple|library|parking|storage|data centre|"
                       r"plant|transit|ttc|station|hotel|manufactur|laboratory|courthouse|community cent|"
                       r"recreation|arena|daycare|day care|signage|patio|addition|car wash|self-storage", re.I)


def application_use(apps):
    """Classify OZ/SA applications as residential / non-residential / unknown.

    1. Matched to the Development Pipeline: residential if proposed residential units or residential GFA > 0.
    2. Otherwise from the application description (keywords); no keyword -> unknown.
    `apps` = DataFrame with APPLICATION# and DESCRIPTION. Returns the frame with `use` and `source`."""
    pipe = pd.read_csv(RAW / "Development Pipeline.csv")
    pipe = pipe.groupby("Application Number")[["Proposed Residential Units",
                                               "Proposed Residential Gross Floor Area"]].max()
    a = apps.drop_duplicates("APPLICATION#").set_index("APPLICATION#")
    p = pipe.reindex(a.index)
    in_pipe = p["Proposed Residential Units"].notna()
    res_pipe = (p["Proposed Residential Units"].fillna(0) > 0) | (p["Proposed Residential Gross Floor Area"].fillna(0) > 0)
    desc = a["DESCRIPTION"].fillna("").astype(str)
    res_d, non_d = desc.str.contains(RES_RE), desc.str.contains(NONRES_RE)
    use = np.where(in_pipe, np.where(res_pipe, "residential", "non-residential"),
                   np.where(res_d, "residential", np.where(non_d, "non-residential", "unknown")))
    src = np.where(in_pipe, "pipeline units", np.where(res_d | non_d, "description keywords", "no information"))
    return a.assign(use=use, source=src).reset_index()


# ----------------------------------------------------------------------------- permutation importance
def permutation_importance(bundle, df, y, groups, n_repeats=5, seed=42):
    """Drop in PR-AUC when one feature (or a whole group) is shuffled across parcels.
    Preprocessing is column-wise, so shuffling standardised columns = shuffling raw columns."""
    rng = np.random.default_rng(seed)
    X = bundle["pp"].transform(df[bundle["cols"]])
    names = bundle["pp"].feature_names()
    base = average_precision_score(y, M.predict_mlp(bundle["model"], X))
    rows = []
    units = [("feature", c, [names.index(c)]) for c in names] + \
            [("group", g, [names.index(c) for c in cols if c in names]) for g, cols in groups.items()]
    for kind, name, idx in units:
        for r in range(n_repeats):
            Xp = X.copy(); perm = rng.permutation(len(X))
            Xp[:, idx] = X[perm][:, idx]                 # same permutation for all columns of a group
            rows.append((kind, name, r, base - average_precision_score(y, M.predict_mlp(bundle["model"], Xp))))
    out = pd.DataFrame(rows, columns=["kind", "name", "repeat", "pr_auc_drop"])
    return out.groupby(["kind", "name"])["pr_auc_drop"].agg(["mean", "std"]).reset_index(), base


# ----------------------------------------------------------------------------- integrated gradients + reasons
def integrated_gradients(bundle, df, n_steps=64, batch=1000):
    """Captum Integrated Gradients on the NN logit. Baseline = all-zero standardised input, i.e. a
    parcel with every feature at its 2016 average. Attributions sum to logit(x) - logit(baseline)."""
    from captum.attr import IntegratedGradients
    net = bundle["model"]; net.eval()
    X = torch.from_numpy(bundle["pp"].transform(df[bundle["cols"]]))
    ig = IntegratedGradients(net)
    attr, delta = [], []
    for s in range(0, len(X), batch):
        a, d = ig.attribute(X[s:s + batch], baselines=torch.zeros_like(X[s:s + batch]), n_steps=n_steps,
                            return_convergence_delta=True)
        attr.append(a.detach().numpy()); delta.append(d.detach().numpy())
    return (pd.DataFrame(np.vstack(attr), columns=bundle["pp"].feature_names(), index=df.index),
            np.concatenate(delta))


# features that describe the same idea are summed into one reason
CONCEPT = {
    "lot_area_m2": "lot_size", "lot_perimeter_m": "lot_size", "lot_frontage_m": "lot_size",
    "lot_compactness": "lot_shape",
    "bf_far": "density", "bf_coverage": "density",
    "bf_max_height_m": "height", "bf_mean_height_m": "height", "bf_floors": "height",
    "bf_building_count": "buildings", "bf_no_building": "buildings",
    "transit_dist_station_open_m": "transit", "transit_dist_station_open_or_uc_m": "transit",
    "loc_dist_union_m": "location", "con_heritage": "heritage", "con_trca": "trca", "con_trca_share": "trca",
    "act_ozsa_250m": "apps_nearby", "act_ozsa_500m": "apps_nearby",
    "act_demo_250m": "demolitions", "act_demo_500m": "demolitions",
    "act_newbldg_250m": "new_buildings", "act_newbldg_500m": "new_buildings",
    "act_net_units_500m": "net_units", "dem_jobs_5km": "jobs",
    "dem_nbhd_pop_growth": "pop_growth", "dem_nbhd_dwelling_growth": "dwelling_growth",
    "dem_nbhd_renter_share": "renters", "dem_nbhd_dwellings_per_ha": "nbhd_density",
}


def _rank_phrase(ref, col, v):
    """'top 3%' when the value is high in the 2025 universe, 'bottom 12%' when low."""
    share_ge = (ref[col].to_numpy() >= v).mean()
    if share_ge <= 0.5:
        return f"top {max(1, round(share_ge * 100))}%"
    return f"bottom {max(1, round((1 - share_ge + (ref[col].to_numpy() == v).mean()) * 100))}%"


def reason_text(concept, r, ref):
    """Plain-language description of one concept for one parcel (r = its raw feature row)."""
    med = lambda c: ref[c].median()
    if concept == "lot_size":
        a = r["lot_area_m2"]
        return f"{'large' if a >= med('lot_area_m2') else 'small'} lot ({a:,.0f} m², {_rank_phrase(ref, 'lot_area_m2', a)})"
    if concept == "lot_shape":
        return "compact, regular lot shape" if r["lot_compactness"] >= med("lot_compactness") else "elongated lot shape"
    if concept == "density":
        f = r["bf_far"]
        return (f"low existing density (FAR {f:.2f}, {_rank_phrase(ref, 'bf_far', f)})" if f < med("bf_far")
                else f"existing building FAR {f:.1f} ({_rank_phrase(ref, 'bf_far', f)})")
    if concept == "height":
        h = r["bf_max_height_m"]
        if pd.isna(h) or h == 0:
            return "no existing building height"
        return f"{'low-rise' if h < med('bf_max_height_m') else 'tall'} existing building ({h:.0f} m)"
    if concept == "buildings":
        return "vacant lot (no building)" if r["bf_no_building"] == 1 else f"{r['bf_building_count']:.0f} building(s) on the lot"
    if concept == "transit":
        o, u = r["transit_dist_station_open_m"], r["transit_dist_station_open_or_uc_m"]
        kind = "station under construction or planned" if u < o - 1 else "open rapid-transit station"
        d = min(o, u)
        if d >= 1000:
            return f"{d / 1000:.1f} km from the nearest {kind}"
        return f"{d:,.0f} m from {'an' if kind.startswith('open') else 'a'} {kind}"
    if concept == "location":
        return f"{r['loc_dist_union_m'] / 1000:.1f} km from Union Station"
    if concept == "heritage":
        return "not on the heritage register" if r["con_heritage"] == 0 else "on the heritage register"
    if concept == "trca":
        return "outside the TRCA regulated area" if r["con_trca"] == 0 else f"{r['con_trca_share']:.0%} inside TRCA regulated area"
    if concept == "apps_nearby":
        return f"{r['act_ozsa_500m']:.0f} development applications within 500 m (last 5 years)"
    if concept == "demolitions":
        return f"{r['act_demo_500m']:.0f} demolition permits within 500 m (last 5 years)"
    if concept == "new_buildings":
        return f"{r['act_newbldg_500m']:.0f} new-building permits within 500 m (last 5 years)"
    if concept == "net_units":
        return f"{r['act_net_units_500m']:+,.0f} net new homes permitted within 500 m (last 5 years)"
    if concept == "jobs":
        return f"strong job access within 5 km ({_rank_phrase(ref, 'dem_jobs_5km', r['dem_jobs_5km'])})" \
            if r["dem_jobs_5km"] >= med("dem_jobs_5km") else "low job access within 5 km"
    if concept == "pop_growth":
        return f"neighbourhood population {r['dem_nbhd_pop_growth']:+.1%} (2016-2021)"
    if concept == "dwelling_growth":
        return f"neighbourhood households {r['dem_nbhd_dwelling_growth']:+.1%} (2016-2021)"
    if concept == "renters":
        return f"neighbourhood renter share {r['dem_nbhd_renter_share']:.0%}"
    if concept == "nbhd_density":
        return f"neighbourhood density {r['dem_nbhd_dwellings_per_ha']:.0f} homes/ha"
    return concept


def top_reasons(attr, raw, ref, k=3):
    """Sum attributions per concept, keep the k largest POSITIVE ones, turn them into text."""
    conc = attr.T.groupby(attr.columns.map(lambda c: CONCEPT.get(c, c))).sum().T
    out = []
    for idx, row in conc.iterrows():
        best = row[row > 0].sort_values(ascending=False).head(k)
        texts = [reason_text(c, raw.loc[idx], ref) for c in best.index]
        out.append(texts + [None] * (k - len(texts)) + list(best.index) + [None] * (k - len(best)))
    cols = [f"reason_{i + 1}" for i in range(k)] + [f"reason_{i + 1}_concept" for i in range(k)]
    return pd.DataFrame(out, index=conc.index, columns=cols), conc


# ----------------------------------------------------------------------------- addresses
def load_address_points():
    ap = pd.read_csv(RAW / "address_points.csv", usecols=["ADDRESS_FULL", "MUNICIPALITY_NAME", "geometry"])
    xy = ap["geometry"].str.extract(r"\[\[?(-?[\d.]+),\s*(-?[\d.]+)").astype(float)
    g = gpd.GeoDataFrame(ap.drop(columns="geometry"), geometry=gpd.points_from_xy(xy[0], xy[1]), crs=4326)
    return g.to_crs(UTM)


def parcel_addresses(parcels_utm, ap, snap_m=30):
    """One address per parcel: the first address point inside it, else the nearest within 30 m."""
    j = gpd.sjoin(ap[["ADDRESS_FULL", "geometry"]], parcels_utm[["geometry"]], predicate="within")
    inside = j.sort_values("ADDRESS_FULL").groupby("index_right")["ADDRESS_FULL"].first()
    out = pd.Series(inside, index=parcels_utm.index, dtype=object)
    miss = out.isna()
    if miss.any():
        rp = parcels_utm.loc[miss].representative_point()
        tree = cKDTree(np.c_[ap.geometry.x, ap.geometry.y])
        d, i = tree.query(np.c_[rp.x, rp.y], distance_upper_bound=snap_m)
        ok = np.isfinite(d)
        out.loc[rp.index[ok]] = ap["ADDRESS_FULL"].to_numpy()[i[ok]]
    return out


# ----------------------------------------------------------------------------- Housing Demand Score
def profile_2021():
    """2021 Census profile (158 nbhds): households (= occupied dwellings), renters, median income."""
    x = pd.read_excel(RAW / "neighbourhood-profiles-2021-158-model.xlsx", sheet_name="hd2021_census_profile")
    lab = x.columns[0]; nb_cols = x.columns[1:]
    def row(label):
        return F._num(x.loc[x[lab].astype(str).str.strip() == label, nb_cols].iloc[0]).values
    return pd.DataFrame({"nbhd158": row("Neighbourhood Number").astype(int),
                         "homes_2021": row("Total - Private households by tenure - 25% sample data"),
                         "renters_2021": row("Renter"),
                         "median_hh_income_2020": row("Median total income of household in 2020 ($)")})


def pipeline_points():
    """Development Pipeline projects located through Development Applications X/Y (EPSG:2019)."""
    pipe = pd.read_csv(RAW / "Development Pipeline.csv")
    da = pd.read_csv(RAW / "Development Applications (1).csv", usecols=["APPLICATION#", "X", "Y"], low_memory=False)
    da = da.dropna().drop_duplicates("APPLICATION#")
    m = pipe.merge(da, left_on="Application Number", right_on="APPLICATION#", how="left")
    located = m["X"].notna()
    g = gpd.GeoDataFrame(m[located], geometry=gpd.points_from_xy(m.loc[located, "X"], m.loc[located, "Y"]),
                         crs=2019).to_crs(UTM)
    return g, {"pipeline projects": len(pipe), "located via Development Applications": int(located.sum())}


def neighbourhood_demand(f25, permits, since="2021-07-01"):
    """Housing Demand Score for the 158 neighbourhoods (2025 investor analysis).

    homes_now     = 2021 Census households + net units of building permits ISSUED since mid-2021
    jobs_5km      = mean over the neighbourhood's parcels of jobs within 5 km (2025 Employment Survey)
    homes_5km     = same 5 km / exp(-d/2 km) kernel applied to homes (each neighbourhood's homes
                    spread evenly over a 250 m grid inside it), so both sides cover the same area
    demand        = jobs_5km / homes_now     (jobs within reach per home in the neighbourhood; as specified)
    demand_kernel = jobs_5km / homes_5km     (sensitivity check: homes on the same 5 km kernel as jobs)
    supply_coming = pipeline proposed residential units (Active + Under Review) / homes_now
    """
    nb = gpd.read_file(RAW / "neighbourhoods_158.geojson").to_crs(UTM)
    nb["nbhd158"] = nb["AREA_SHORT_CODE"].astype(int)
    nb = nb[["nbhd158", "AREA_NAME", "geometry"]].merge(profile_2021(), on="nbhd158", how="left")

    # net units issued since the 2021 Census
    p = permits.copy()
    p["ISSUED_DATE"] = pd.to_datetime(p["ISSUED_DATE"], format="mixed", errors="coerce")
    p = p[p["ISSUED_DATE"] >= since]
    pts = gpd.GeoDataFrame(p[["net_units"]], geometry=gpd.points_from_xy(p["x"], p["y"]), crs=UTM)
    j = gpd.sjoin(pts, nb[["nbhd158", "geometry"]], predicate="within")
    nb = nb.merge(j.groupby("nbhd158")["net_units"].sum().rename("net_units_since_2021"),
                  on="nbhd158", how="left").fillna({"net_units_since_2021": 0})
    nb["homes_now"] = nb["homes_2021"] + nb["net_units_since_2021"]

    # pipeline supply
    pp, rep = pipeline_points()
    pp = pp[pp["Pipeline Status"].isin(["Active", "Under Review"])]
    j = gpd.sjoin(pp[["Proposed Residential Units", "geometry"]], nb[["nbhd158", "geometry"]], predicate="within")
    nb = nb.merge(j.groupby("nbhd158")["Proposed Residential Units"].sum().rename("pipeline_units"),
                  on="nbhd158", how="left").fillna({"pipeline_units": 0})
    nb["supply_coming"] = nb["pipeline_units"] / nb["homes_now"]

    # jobs and homes on the same 5 km kernel, averaged over each neighbourhood's parcels
    xy = F.rep_points(f25.to_crs(UTM))
    homes_grid = F.jobs_grid(nb.rename(columns={"homes_now": "jobs"})[["jobs", "geometry"]], step=500)
    agg = pd.DataFrame({"nbhd158": f25["nbhd158"].to_numpy(), "jobs_5km": f25["dem_jobs_5km"].to_numpy(),
                        "homes_5km": F.kernel_sum(xy, homes_grid)}).groupby("nbhd158").mean()
    nb = nb.merge(agg, on="nbhd158", how="left")
    nb["demand"] = nb["jobs_5km"] / nb["homes_now"]
    nb["demand_kernel"] = nb["jobs_5km"] / nb["homes_5km"]
    nb["renter_share"] = nb["renters_2021"] / nb["homes_2021"]
    hi_d = nb["demand"] >= nb["demand"].median()
    hi_s = nb["supply_coming"] >= nb["supply_coming"].median()
    nb["quadrant"] = np.select([hi_d & ~hi_s, hi_d & hi_s, ~hi_d & ~hi_s],
                               ["Undersupplied hotspot", "Competitive", "Quiet"], "Oversupplied")
    return nb, rep


QUADRANT_COLOURS = {"Undersupplied hotspot": "#d62728", "Competitive": "#ff7f0e",
                    "Quiet": "#7f7f7f", "Oversupplied": "#1f77b4"}


# ----------------------------------------------------------------------------- displacement
def apartment_buildings():
    """Registered rental apartment buildings (3+ storeys, 10+ units) with coordinates.
    Registration has no coordinates -> located through the RentSafeTO evaluations (same RSN)."""
    reg = pd.read_csv(RAW / "apartment_building_registration.csv", low_memory=False)
    ev = pd.concat([
        pd.read_csv(RAW / "apartment_building_evaluations_2023_plus.csv", usecols=["RSN", "LATITUDE", "LONGITUDE",
                                                                                     "CONFIRMED UNITS", "SITE ADDRESS"])
          .rename(columns={"CONFIRMED UNITS": "units_eval", "SITE ADDRESS": "address_eval"}),
        pd.read_csv(RAW / "apartment_building_evaluations_pre2023.csv", usecols=["RSN", "LATITUDE", "LONGITUDE",
                                                                                   "CONFIRMED_UNITS", "SITE_ADDRESS"])
          .rename(columns={"CONFIRMED_UNITS": "units_eval", "SITE_ADDRESS": "address_eval"})])
    ev["RSN"] = pd.to_numeric(ev["RSN"], errors="coerce")
    ev = ev.dropna(subset=["RSN", "LATITUDE", "LONGITUDE"]).drop_duplicates("RSN")
    ev = ev[~ev["address_eval"].astype(str).str.contains("CREATED IN ERROR")]
    reg["RSN"] = pd.to_numeric(reg["RSN"], errors="coerce")
    b = reg[["RSN", "SITE_ADDRESS", "CONFIRMED_UNITS", "PROPERTY_TYPE"]].merge(ev, on="RSN", how="outer")
    b["address"] = b["SITE_ADDRESS"].fillna(b["address_eval"])
    b["units"] = pd.to_numeric(b["CONFIRMED_UNITS"], errors="coerce").fillna(pd.to_numeric(b["units_eval"], errors="coerce"))
    rep = {"registered buildings": int(reg["RSN"].nunique()),
           "registered + located": int(b["SITE_ADDRESS"].notna().sum() - b.loc[b["SITE_ADDRESS"].notna(), "LATITUDE"].isna().sum()),
           "all buildings (registry or evaluations)": int(b["RSN"].nunique()),
           "located": int(b["LATITUDE"].notna().sum())}
    b = b[b["LATITUDE"].notna()]
    g = gpd.GeoDataFrame(b[["RSN", "address", "units"]],
                         geometry=gpd.points_from_xy(b["LONGITUDE"].astype(float), b["LATITUDE"].astype(float)), crs=4326)
    return g.to_crs(UTM), rep


def parcels_with_buildings(parcels_utm, bldg, snap_m=30):
    """Rental units on each parcel: building point inside the parcel, else nearest parcel within 30 m."""
    j = gpd.sjoin(bldg, parcels_utm[["geometry"]], predicate="within", how="left")
    j = j[~j.index.duplicated()]
    hit = j["index_right"].dropna()
    rest = bldg.loc[j["index_right"].isna()]
    if len(rest):
        n = gpd.sjoin_nearest(rest, parcels_utm[["geometry"]], max_distance=snap_m)
        n = n[~n.index.duplicated()]
        hit = pd.concat([hit, n["index_right"]])
    units = bldg.loc[hit.index, "units"].groupby(hit.astype(int).values).sum()
    count = hit.astype(int).value_counts()
    return pd.DataFrame({"rental_buildings": count, "rental_units": units}).reindex(parcels_utm.index).fillna(0)


# ----------------------------------------------------------------------------- exports
def to_web(gdf, tol_m=1.0, decimals=6):
    """Simplify in metres (EPSG:32617), return WGS84 with rounded coordinates."""
    g = gdf.to_crs(UTM)
    g["geometry"] = g.geometry.simplify(tol_m, preserve_topology=True)
    g = g.to_crs(4326)
    g["geometry"] = shapely.set_precision(g.geometry.values, 10 ** -decimals)
    return g


def write_geojson(gdf, path, precision=6):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    gdf.to_file(path, driver="GeoJSON", COORDINATE_PRECISION=precision, RFC7946="YES")
    return path.stat().st_size


def json_default(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    return str(o)
