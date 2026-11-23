"""Modelling helpers for Toronto Site Finder: data, spatial folds, preprocessing, metrics, models,
and an experiment runner that logs every run to reports/experiments.csv.

Used by notebooks/04_modeling.ipynb. Only the 2016 snapshot is used here; the 2021 test set is
not touched until the final evaluation.
"""
import copy
import json
import math
import os
import random
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
import torch
import torch.nn as nn
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import GroupShuffleSplit, StratifiedGroupKFold

import features as F

ROOT = Path(__file__).resolve().parents[1]
PROCESSED = ROOT / "data" / "processed"
MODELS = ROOT / "models"
EXPERIMENTS_CSV = ROOT / "reports" / "experiments.csv"
SEED = 42

# ----------------------------------------------------------------------------- feature groups
GROUPS = {}
for _feat, (_group, *_rest) in F.FEATURE_META.items():
    GROUPS.setdefault(_group, []).append(_feat)
MAIN_GROUPS = ["lot", "built_form", "transit", "location", "constraints", "activity", "demand"]
QUARANTINED_GROUPS = ["zoning", "mtsa"]   # only in their own with/without experiments

# Skewed features get log1p before standardising (areas, distances, counts, heights, FAR, units, jobs).
# act_net_units_500m can be negative -> signed log: sign(x) * log1p(|x|).
SKEWED = {"lot_area_m2", "lot_perimeter_m", "lot_frontage_m", "bf_building_count", "bf_max_height_m",
          "bf_mean_height_m", "bf_floors", "bf_far", "transit_dist_station_open_m",
          "transit_dist_station_open_or_uc_m", "mtsa_dist_m", "loc_dist_union_m", "act_ozsa_250m",
          "act_ozsa_500m", "act_demo_250m", "act_demo_500m", "act_newbldg_250m", "act_newbldg_500m",
          "act_net_units_500m", "dem_jobs_5km", "dem_nbhd_dwellings_per_ha", "zoning_fsi",
          "zoning_allowed_height_m"}
SIGNED = {"act_net_units_500m"}


def columns_for(groups):
    return [c for g in groups for c in GROUPS[g]]


def set_seed(seed=SEED):
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)


# ----------------------------------------------------------------------------- data
def load_snapshot(year):
    """Feature table without geometry (faster, smaller)."""
    cols = [c for c in pq.read_schema(PROCESSED / f"features_{year}.parquet").names if c != "geometry"]
    return pd.read_parquet(PROCESSED / f"features_{year}.parquet", columns=cols)


# ----------------------------------------------------------------------------- spatial folds
def application_blocks(df, block_col="nbhd140"):
    """Merge neighbourhood blocks that share an application (union-find), so every parcel of one
    application lands in the same fold. Returns the merged block id per row and a report."""
    # 8 lake-edge parcels lie > 200 m from every neighbourhood polygon: give them their own block (-1)
    blocks = df[block_col].fillna(-1).astype(int).to_numpy()
    parent = {b: b for b in np.unique(blocks)}

    def find(b):
        while parent[b] != b:
            parent[b] = parent[parent[b]]
            b = parent[b]
        return b

    pos = df.loc[df["label"] == 1, ["app_ids", block_col]].fillna({block_col: -1})
    pairs = pos.assign(app=pos["app_ids"].str.split(";")).explode("app")
    per_app = pairs.groupby("app")[block_col].agg(lambda s: sorted(set(s.astype(int))))
    crossing = per_app[per_app.apply(len) > 1]
    for bl in crossing:
        for other in bl[1:]:
            ra, rb = find(bl[0]), find(other)
            if ra != rb:
                parent[rb] = ra
    merged = np.array([find(b) for b in blocks])
    report = {"applications": len(per_app), "applications crossing neighbourhoods": len(crossing),
              "neighbourhood blocks": len(parent), "blocks after merging": len(np.unique(merged)),
              "crossing applications": crossing.to_dict()}
    return merged, report


def make_folds(df, n_splits=5, seed=SEED):
    """5 spatial folds: StratifiedGroupKFold on merged neighbourhood blocks."""
    groups, report = application_blocks(df)
    fold = np.full(len(df), -1)
    sgkf = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    for k, (_, va) in enumerate(sgkf.split(np.zeros(len(df)), df["label"], groups)):
        fold[va] = k
    return fold, groups, report


# ----------------------------------------------------------------------------- preprocessing
class Preprocessor:
    """log1p (skewed) -> median fill (+ missing indicator) -> standardise. Fit on training rows only."""

    def fit(self, X):
        Xt = self._log(X)
        self.cols = list(X.columns)
        self.medians = Xt.median()
        # indicator only where missingness is common enough to carry information (> 1% of rows)
        self.missing_cols = [c for c in self.cols if X[c].isna().mean() > 0.01]
        Xt = Xt.fillna(self.medians)
        self.mean, self.std = Xt.mean(), Xt.std().replace(0, 1)
        return self

    def _log(self, X):
        X = X.astype("float64").copy()
        for c in X.columns:
            if c in SIGNED:
                X[c] = np.sign(X[c]) * np.log1p(X[c].abs())
            elif c in SKEWED:
                X[c] = np.log1p(X[c].clip(lower=0))
        return X

    def transform(self, X):
        Xt = self._log(X[self.cols])
        miss = [Xt[c].isna().astype("float64").rename(c + "_missing") for c in self.missing_cols]
        Xt = (Xt.fillna(self.medians) - self.mean) / self.std
        if miss:
            Xt = pd.concat([Xt] + miss, axis=1)
        return Xt.to_numpy(dtype=np.float32)

    def to_dict(self):
        return {"cols": self.cols, "medians": self.medians.to_dict(), "mean": self.mean.to_dict(),
                "std": self.std.to_dict(), "missing_cols": self.missing_cols,
                "skewed": sorted(SKEWED & set(self.cols)), "signed": sorted(SIGNED & set(self.cols))}


# ----------------------------------------------------------------------------- metrics
def evaluate(y, score, app_ids=None):
    """Ranking metrics for rare positives.

    pr_auc            average precision (primary); baseline = positive rate
    roc_auc           ranking quality over all pairs
    p_at_100 / 500    share of the top-100 / top-500 parcels that are positives
    recall_top1pct    share of positive parcels inside the top 1% of scores
    app_recall_top1pct share of applications with at least one parcel inside the top 1%
    """
    y = np.asarray(y).astype(int); s = np.asarray(score, dtype=float)
    order = np.argsort(-s, kind="stable")
    k = max(1, math.ceil(0.01 * len(y)))
    top = np.zeros(len(y), bool); top[order[:k]] = True
    m = {"pr_auc": average_precision_score(y, s), "roc_auc": roc_auc_score(y, s),
         "p_at_100": y[order[:100]].mean(), "p_at_500": y[order[:500]].mean(),
         "recall_top1pct": y[top].sum() / max(1, y.sum()), "pos_rate": y.mean()}
    if app_ids is not None:
        a = pd.DataFrame({"app": np.asarray(app_ids), "top": top})[y == 1]
        a = a.assign(app=a["app"].str.split(";")).explode("app")
        hit = a.groupby("app")["top"].any()
        m["app_recall_top1pct"] = hit.mean() if len(hit) else np.nan
    return m


METRICS = ["pr_auc", "roc_auc", "p_at_100", "p_at_500", "recall_top1pct", "app_recall_top1pct"]


# ----------------------------------------------------------------------------- models
class SiteMLP(nn.Module):
    """Fully connected network: [Linear -> BatchNorm -> LeakyReLU -> Dropout] per hidden layer -> 1 logit."""

    def __init__(self, n_in, hidden=(128, 64), dropout=0.3, batchnorm=True, slope=0.01):
        super().__init__()
        layers, d = [], n_in
        for h in hidden:
            layers.append(nn.Linear(d, h))
            if batchnorm:
                layers.append(nn.BatchNorm1d(h))
            layers.append(nn.LeakyReLU(slope))
            if dropout > 0:
                layers.append(nn.Dropout(dropout))
            d = h
        layers.append(nn.Linear(d, 1))
        self.net = nn.Sequential(*layers)
        for m in self.modules():                       # Xavier (Glorot) initialisation
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                nn.init.zeros_(m.bias)

    def forward(self, x):
        return self.net(x).squeeze(-1)


def describe_model(model, n_in):
    """Readable layer-by-layer summary with output shapes and parameter counts."""
    rows, shape = [], n_in
    for i, layer in enumerate(model.net):
        n = sum(p.numel() for p in layer.parameters())
        if isinstance(layer, nn.Linear):
            shape = layer.out_features
        rows.append({"#": i, "layer": layer.__class__.__name__, "details": repr(layer).split("(", 1)[1][:-1],
                     "output shape": f"(batch, {shape})", "parameters": n})
    df = pd.DataFrame(rows)
    total = sum(p.numel() for p in model.parameters())
    return df, total


def pos_weight_value(y, mode):
    neg, pos = (y == 0).sum(), (y == 1).sum()
    return {"none": 1.0, "sqrt": math.sqrt(neg / pos), "full": neg / pos}[mode]


def train_mlp(Xtr, ytr, Xva, yva, params):
    """Adam + BCEWithLogitsLoss(pos_weight); early stopping on validation PR-AUC; best weights restored."""
    set_seed(params.get("seed", SEED))
    torch.set_num_threads(min(8, os.cpu_count() or 1))
    model = SiteMLP(Xtr.shape[1], tuple(params["hidden"]), params["dropout"], params.get("batchnorm", True))
    opt = torch.optim.Adam(model.parameters(), lr=params["lr"], weight_decay=params.get("weight_decay", 0.0))
    pw = torch.tensor(pos_weight_value(ytr, params["pos_weight"]), dtype=torch.float32)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pw)
    Xtr_t, ytr_t = torch.from_numpy(Xtr), torch.from_numpy(ytr.astype(np.float32))
    Xva_t, yva_t = torch.from_numpy(Xva), torch.from_numpy(yva.astype(np.float32))
    g = torch.Generator().manual_seed(params.get("seed", SEED))
    bs, best, best_state, wait, hist = params["batch_size"], -1.0, None, 0, []
    for epoch in range(1, params["max_epochs"] + 1):
        model.train(); perm = torch.randperm(len(Xtr_t), generator=g); total = 0.0
        for i in range(0, len(perm), bs):
            idx = perm[i:i + bs]
            if len(idx) < 2:            # BatchNorm needs at least 2 rows
                continue
            opt.zero_grad()
            loss = loss_fn(model(Xtr_t[idx]), ytr_t[idx])
            loss.backward(); opt.step()
            total += loss.item() * len(idx)
        model.eval()
        with torch.no_grad():
            lv = model(Xva_t)
            val_loss = loss_fn(lv, yva_t).item()
        val_ap = average_precision_score(yva, lv.numpy())
        hist.append({"epoch": epoch, "train_loss": total / len(perm), "val_loss": val_loss, "val_pr_auc": val_ap})
        if val_ap > best:
            best, best_state, wait = val_ap, copy.deepcopy(model.state_dict()), 0
        else:
            wait += 1
            if wait >= params["patience"]:
                break
    model.load_state_dict(best_state)
    model.eval()
    best_epoch = int(np.argmax([h["val_pr_auc"] for h in hist])) + 1
    return model, pd.DataFrame(hist), best_epoch


def predict_mlp(model, X):
    with torch.no_grad():
        return torch.sigmoid(model(torch.from_numpy(X))).numpy()


RULE_FEATURES = {"lot_area_m2": +1, "bf_far": -1, "transit_dist_station_open_or_uc_m": -1, "act_ozsa_500m": +1}


def fit_predict(cfg, Xtr_df, ytr, Xva_df, groups_tr):
    """Fit one model on training rows and score validation rows. Returns (scores, extras)."""
    kind, params = cfg["model"], cfg.get("params", {})
    if kind == "rule":
        # Hand-made score: sum of signed, standardised (log) features. No fitting except the
        # standardisation statistics, which come from the training folds.
        cols = list(RULE_FEATURES)
        pp = Preprocessor().fit(Xtr_df[cols])
        Z = pp.transform(Xva_df[cols])
        return Z @ np.array([RULE_FEATURES[c] for c in cols], dtype=np.float32), {}
    pp = Preprocessor().fit(Xtr_df)
    Xtr, Xva = pp.transform(Xtr_df), pp.transform(Xva_df)
    if kind == "logreg":
        m = LogisticRegression(class_weight="balanced", max_iter=params.get("max_iter", 2000),
                               C=params.get("C", 1.0))
        m.fit(Xtr, ytr)
        return m.predict_proba(Xva)[:, 1], {"model": m, "preproc": pp}
    if kind == "hgb":
        m = HistGradientBoostingClassifier(random_state=SEED, **params)
        m.fit(Xtr, ytr)
        return m.predict_proba(Xva)[:, 1], {"model": m, "preproc": pp, "n_iter": m.n_iter_}
    if kind == "mlp":
        # Inner validation (15% of the TRAINING blocks) for early stopping - the outer fold is
        # used only for evaluation, so its score is not inflated by epoch selection.
        gss = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=SEED)
        itr, iva = next(gss.split(Xtr, ytr, groups_tr))
        model, hist, best_epoch = train_mlp(Xtr[itr], ytr[itr], Xtr[iva], ytr[iva], params)
        return predict_mlp(model, Xva), {"model": model, "preproc": pp, "history": hist,
                                         "best_epoch": best_epoch}
    raise ValueError(kind)


# ----------------------------------------------------------------------------- experiment runner
def run_experiment(cfg, df, fold, groups, log=True):
    """Train on 4 folds, evaluate on the 5th, for all 5 folds. Appends (or replaces, same run_id)
    one row in reports/experiments.csv. Returns per-fold metrics, out-of-fold scores and extras."""
    cols = columns_for(cfg["groups"])
    X, y = df[cols], df["label"].to_numpy()
    oof = np.full(len(df), np.nan); per_fold, extras = [], []
    t0 = time.time()
    for k in sorted(np.unique(fold)):
        tr, va = fold != k, fold == k
        s, ex = fit_predict(cfg, X[tr], y[tr], X[va], groups[tr])
        oof[va] = s
        per_fold.append(evaluate(y[va], s, df.loc[va, "app_ids"].to_numpy()))
        extras.append(ex)
    secs = time.time() - t0
    pf = pd.DataFrame(per_fold)
    row = {"run_id": cfg["run_id"], "timestamp": datetime.now().isoformat(timespec="seconds"),
           "model": cfg["model"], "feature_groups": "+".join(cfg["groups"]), "n_features": len(cols),
           "params": json.dumps(cfg.get("params", {}), sort_keys=True)}
    for m in METRICS + ["pos_rate"]:
        row[f"{m}_mean"] = pf[m].mean(); row[f"{m}_std"] = pf[m].std()
    if cfg["model"] == "mlp":
        row["best_epochs"] = ",".join(str(e["best_epoch"]) for e in extras)
    row["train_time_s"] = round(secs, 1)
    row["notes"] = cfg.get("notes", "")
    if log:
        EXPERIMENTS_CSV.parent.mkdir(exist_ok=True)
        old = pd.read_csv(EXPERIMENTS_CSV) if EXPERIMENTS_CSV.exists() else pd.DataFrame()
        if len(old):
            old = old[old["run_id"] != cfg["run_id"]]
        pd.concat([old, pd.DataFrame([row])], ignore_index=True).to_csv(EXPERIMENTS_CSV, index=False)
    return {"row": row, "per_fold": pf, "oof": oof, "extras": extras, "cols": cols}


def save_mlp(model, preproc, cfg, path):
    """Weights + everything needed to reuse them (config, columns, fitted preprocessing)."""
    MODELS.mkdir(exist_ok=True)
    torch.save({"state_dict": model.state_dict(), "config": cfg, "n_in": model.net[0].in_features,
                "preprocessor": preproc.to_dict()}, path)
