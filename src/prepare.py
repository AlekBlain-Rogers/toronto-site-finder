"""RUN_PREP pipeline: rebuild every derived data file from data/raw.

    stations.csv -> universe + labels (notebook 02 rules) -> features_{2016,2021,2025}.parquet

Used by notebooks/site_finder.ipynb when RUN_PREP = True, and by `python src/prepare.py [out_dir]`.
`out_dir` (default: data/) lets the whole pipeline run into a scratch folder, so a rebuild can be
compared with the committed files without overwriting them.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

import build_features as B
import features as F
import stations as S
import universe as U


def _log(msg, t0=[time.time()]):
    print(f"[{time.time() - t0[0]:6.0f}s] {msg}", flush=True)


def build_snapshot(year, base, pts):
    """Universe and labels for one snapshot (same rules as notebook 02)."""
    w = U.snapshot_windows(year)
    matched = pts[pts["OBJECTID"].notna()]
    recent = set(matched.loc[matched["DATE_SUBMITTED"].between(*w["exclude"]), "OBJECTID"])
    uni = base[~base["OBJECTID"].isin(recent)].copy()
    lab = matched[matched["DATE_SUBMITTED"].between(*w["label"])]
    app_ids = lab.groupby("OBJECTID")["APPLICATION#"].agg(lambda s: ";".join(sorted(set(s))))
    uni["label"] = uni["OBJECTID"].isin(app_ids.index).astype("int8")
    uni["app_ids"] = uni["OBJECTID"].map(app_ids).fillna("")
    uni["n_apps"] = uni["app_ids"].str.count(";").add(1).where(uni["label"] == 1, 0)
    return uni


def prep_universe(interim):
    """Parcels -> base universe, OZ/SA points -> parcels, snapshot universes with labels.
    Writes parcels_base / ozsa_points_matched / universe_{2016,2021}.parquet; returns a small report."""
    parcels = U.assign_zone(U.load_parcels());                                   _log("parcels + zoning")
    p, funnel = parcels, [("All parcels (after geometry repair)", len(parcels))]
    for label, keep in [("drop CONDO parcels", lambda d: d["F_TYPE"] != "CONDO"),
                        ("drop RESERVE strips", lambda d: d["F_TYPE"] != "RESERVE"),
                        ("drop open-space zones", lambda d: d["zone_category"] != "open_space"),
                        ("drop utility & transportation zones", lambda d: d["zone_category"] != "utility_transportation"),
                        (f"drop lots < {U.MIN_LOT_M2} m2", lambda d: d["area_m2"] >= U.MIN_LOT_M2)]:
        p = p[keep(p)]; funnel.append((label, len(p)))
    base = U.base_universe(parcels)
    assert len(base) == len(p)
    base[["OBJECTID", "F_TYPE", "area_m2", "zone_category", "zn_zone", "geometry"]] \
        .to_crs(4326).to_parquet(interim / "parcels_base.parquet")

    pts_all, coord = U.load_ozsa_points()
    pts = U.match_points_to_parcels(pts_all, parcels[parcels["F_TYPE"] != "RESERVE"], max_snap_m=50)
    d = pts["snap_dist_m"]
    snap = {"inside a parcel": int((d == 0).sum()), "matched within 15 m": int((d <= 15).sum()),
            "matched within 30 m (rule)": int((d <= 30).sum()), "matched within 50 m": int((d <= 50).sum()),
            "address points": len(pts)}
    pts.loc[pts["snap_dist_m"] > 30, "OBJECTID"] = np.nan                        # the 30 m rule
    _log("OZ/SA points matched")

    labels = {}
    for yr in (2016, 2021):
        uni = build_snapshot(yr, base, pts)
        lo, hi = U.snapshot_windows(yr)["exclude"]
        funnel.append((f"[{yr}] drop parcels with OZ/SA submitted {lo.date()}..{hi.date()}", len(uni)))
        uni[["OBJECTID", "area_m2", "zone_category", "zn_zone", "label", "n_apps", "app_ids", "geometry"]] \
            .to_crs(4326).to_parquet(interim / f"universe_{yr}.parquet")
        labels[yr] = {"parcels": len(uni), "positives": int(uni["label"].sum()),
                      "positive_rate": float(uni["label"].mean())}
    pcols = ["APPLICATION#", "APPLICATION_TYPE", "DATE_SUBMITTED", "STATUS", "address", "DESCRIPTION",
             "PARENT_FOLDER_NUMBER", "OBJECTID", "snap_dist_m", "geometry"]
    pts[pcols].to_crs(4326).to_parquet(interim / "ozsa_points_matched.parquet")
    _log("universes saved")
    return {"funnel": funnel, "coordinates": coord, "snapping": snap, "labels": labels}


def run_prep(data_dir=F.ROOT / "data"):
    """Full rebuild from data/raw into data_dir/interim and data_dir/processed (~10-15 min)."""
    data_dir = Path(data_dir)
    interim, processed = data_dir / "interim", data_dir / "processed"
    interim.mkdir(parents=True, exist_ok=True); processed.mkdir(parents=True, exist_ok=True)
    # point every module at the chosen output folder
    S.OUT = interim / "stations.csv"
    F.INTERIM = interim
    B.BASE_PATH, B.PROCESSED = interim / "parcels_base.parquet", processed
    if B.BASE_PATH.exists():
        B.BASE_PATH.unlink()                    # force a rebuild of the base universe
    t0 = time.time()
    S.build();                                                                   _log("stations")
    report = prep_universe(interim)
    B.main([2016, 2021, 2025])
    report["runtime_s"] = round(time.time() - t0)
    (processed / "prep_report.json").write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")
    _log(f"done in {report['runtime_s']} s")
    return report


if __name__ == "__main__":
    run_prep(sys.argv[1] if len(sys.argv) > 1 else F.ROOT / "data")
