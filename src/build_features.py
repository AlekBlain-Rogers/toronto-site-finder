"""Build data/processed/features_{2016,2021,2025}.parquet.

Run from the project root:  python src/build_features.py [2016 2021 2025]
Heavy (about 10-15 min per snapshot); notebooks load the cached parquet files unless RUN_PREP = True.

Steps per snapshot:
  1. universe  = base universe minus parcels with OZ/SA in the 3 years up to the snapshot
  2. labels    = from data/interim/universe_{year}.parquet (2016, 2021); none for 2025
  3. features  = lot, built form, transit/location, constraints, activity, demand (+ zoning_* for the
                 zoning experiment only)
"""
import gc
import sys
import time
from pathlib import Path

import geopandas as gpd
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import features as F      # noqa: E402
import universe as U      # noqa: E402

PROCESSED = F.ROOT / "data" / "processed"
BASE_PATH = F.INTERIM / "parcels_base.parquet"


def log(msg, t0=[time.time()]):
    print(f"[{time.time() - t0[0]:6.0f}s] {msg}", flush=True)


def get_base():
    """Base universe (snapshot-independent rules), cached as GeoParquet in WGS84."""
    if not BASE_PATH.exists():
        parcels = U.assign_zone(U.load_parcels())
        base = U.base_universe(parcels)
        base[["OBJECTID", "F_TYPE", "area_m2", "zone_category", "zn_zone", "geometry"]] \
            .to_crs(4326).to_parquet(BASE_PATH)
        del parcels; gc.collect()
    return gpd.read_parquet(BASE_PATH).to_crs(F.UTM)


def pipeline_flags(uni, oz):
    """2025 only: parcels matched (through their application number) to a Development Pipeline project."""
    pipe = pd.read_csv(F.RAW / "Development Pipeline.csv")
    m = oz[["APPLICATION#", "OBJECTID"]].dropna().drop_duplicates() \
        .merge(pipe, left_on="APPLICATION#", right_on="Application Number")
    g = m.groupby("OBJECTID").agg(info_pipeline_units=("Proposed Residential Units", "max"),
                                  info_pipeline_status=("Pipeline Status", "first"))
    out = pd.DataFrame(index=uni.index)
    out["info_pipeline"] = uni["OBJECTID"].isin(g.index).astype("int8")
    out = out.join(uni[["OBJECTID"]].merge(g, left_on="OBJECTID", right_index=True, how="left")
                   .set_index(uni.index)[["info_pipeline_units", "info_pipeline_status"]])
    return out


def build(year, base, oz, permits):
    log(f"=== {year} ===")
    uni = U.snapshot_universe(base, oz, year).reset_index(drop=True)
    log(f"universe: {len(uni):,} parcels")

    keep = uni[["OBJECTID"]].copy()
    if year in (2016, 2021):
        lab = pd.read_parquet(F.INTERIM / f"universe_{year}.parquet",
                              columns=["OBJECTID", "label", "n_apps", "app_ids"])
        assert set(lab["OBJECTID"]) == set(uni["OBJECTID"]), "universe differs from notebook 02"
        keep = keep.merge(lab, on="OBJECTID", how="left")
    else:
        keep = keep.join(pipeline_flags(uni, oz))
    keep = keep.join(F.neighbourhood_ids(uni))
    log("ids + labels")

    parts = [F.lot_features(uni)];                                     log("lot")
    bf = F.built_form_features(uni, year); parts.append(bf);           log("built form"); gc.collect()
    parts.append(F.transit_features(uni, year));                       log("transit")
    parts.append(F.constraint_features(uni, year));                    log("constraints")
    parts.append(F.activity_features(uni, year, oz, permits, uni));    log("activity")
    parts.append(F.demand_features(uni, year, keep));                  log("demand")
    parts.append(F.zoning_features(uni, bf));                          log("zoning (experiment only)")

    out = pd.concat([keep] + parts, axis=1)
    out["snapshot"] = year
    out = gpd.GeoDataFrame(out, geometry=uni.geometry.values, crs=F.UTM).to_crs(4326)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    out.to_parquet(PROCESSED / f"features_{year}.parquet")
    log(f"saved features_{year}.parquet: {out.shape}")
    return out


def main(years):
    base = get_base();                                                         log(f"base universe {len(base):,}")
    oz = gpd.read_parquet(F.INTERIM / "ozsa_points_matched.parquet").to_crs(F.UTM)
    permits, rep = F.load_permits();                                           log(f"permits {rep}")
    for y in years:
        build(y, base, oz, permits)
        gc.collect()


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]] or [2016, 2021, 2025])
