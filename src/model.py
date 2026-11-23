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
from sklearn.model_selection import GroupShuffleSplit, StratifiedGroupKFold, StratifiedKFold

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


def make_folds(df, n_splits=5, seed=SEED, spatial=True, method="sgkf"):
    """5 folds.
    spatial=True, method="sgkf":   StratifiedGroupKFold on merged neighbourhood blocks (main split).
    spatial=True, method="greedy": randomised greedy split for ALTERNATIVE fold splits - blocks are taken
        in a random order (seeded) and each goes to the fold with the fewest positives so far (ties: fewest
        parcels). Needed because StratifiedGroupKFold is almost deterministic on our 128 blocks: shuffle
        seeds 1 and 2 gave identical folds and seed 3 reproduced the seed-42 folds.
    spatial=False: ordinary StratifiedKFold on parcels (Group F comparison only)."""
    groups, report = application_blocks(df)
    fold = np.full(len(df), -1)
    if spatial and method == "greedy":
        rng = np.random.default_rng(seed)
        stats = pd.DataFrame({"g": groups, "y": df["label"].to_numpy()}).groupby("g")["y"].agg(["sum", "size"])
        pos_k, n_k = np.zeros(n_splits), np.zeros(n_splits)
        assign = {}
        for g in rng.permutation(stats.index.to_numpy()):
            k = np.lexsort((n_k, pos_k))[0]          # fewest positives, then fewest parcels
            assign[g] = k; pos_k[k] += stats.loc[g, "sum"]; n_k[k] += stats.loc[g, "size"]
        return np.array([assign[g] for g in groups]), groups, report
    if spatial:
        splitter = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
        splits = splitter.split(np.zeros(len(df)), df["label"], groups)
    else:
        splits = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=seed).split(
            np.zeros(len(df)), df["label"])
    for k, (_, va) in enumerate(splits):
        fold[va] = k
    return fold, groups, report


# ----------------------------------------------------------------------------- drift variant (Group G)
RANK_COLS = ["bf_max_height_m", "bf_mean_height_m", "bf_floors", "act_net_units_500m"]


def rank_transform(df, cols=RANK_COLS):
    """Replace each column by its percentile rank (0-1) WITHIN the snapshot's own table.

    Label-free and applied per snapshot, so a uniform shift between massing versions or permit
    eras disappears. Declared before seeing 2021; compared on 2021 only once, at the end."""
    out = df.copy()
    for c in cols:
        out[c] = df[c].rank(pct=True, method="average")
    return out


# ----------------------------------------------------------------------------- preprocessing
class Preprocessor:
    """log1p (skewed) -> median fill (+ missing indicator) -> standardise; categorical -> one-hot.
    Fit on training rows only. `no_log` = columns already rank-transformed (Group G)."""

    def __init__(self, no_log=()):
        self.no_log = set(no_log)

    def fit(self, X):
        self.cat_cols = [c for c in X.columns if c in F.CATEGORICAL]
        self.cols = [c for c in X.columns if c not in self.cat_cols]
        self.categories = {c: sorted(X[c].dropna().unique()) for c in self.cat_cols}
        Xt = self._log(X[self.cols])
        self.medians = Xt.median()
        # indicator only where missingness is common enough to carry information (> 1% of rows)
        self.missing_cols = [c for c in self.cols if X[c].isna().mean() > 0.01]
        Xt = Xt.fillna(self.medians)
        self.mean, self.std = Xt.mean(), Xt.std().replace(0, 1)
        return self

    def _log(self, X):
        X = X.astype("float64").copy()
        for c in X.columns:
            if c in self.no_log:
                continue
            if c in SIGNED:
                X[c] = np.sign(X[c]) * np.log1p(X[c].abs())
            elif c in SKEWED:
                X[c] = np.log1p(X[c].clip(lower=0))
        return X

    def transform(self, X):
        Xt = self._log(X[self.cols])
        miss = [Xt[c].isna().astype("float64").rename(c + "_missing") for c in self.missing_cols]
        Xt = (Xt.fillna(self.medians) - self.mean) / self.std
        onehot = [(X[c] == v).astype("float64").rename(f"{c}={v}")
                  for c in self.cat_cols for v in self.categories[c]]
        if miss or onehot:
            Xt = pd.concat([Xt] + miss + onehot, axis=1)
        return Xt.to_numpy(dtype=np.float32)

    def feature_names(self):
        return (self.cols + [c + "_missing" for c in self.missing_cols] +
                [f"{c}={v}" for c in self.cat_cols for v in self.categories[c]])

    def to_dict(self):
        return {"cols": self.cols, "medians": self.medians.to_dict(), "mean": self.mean.to_dict(),
                "std": self.std.to_dict(), "missing_cols": self.missing_cols,
                "categories": self.categories, "no_log": sorted(self.no_log),
                "skewed": sorted((SKEWED & set(self.cols)) - self.no_log),
                "signed": sorted(SIGNED & set(self.cols))}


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


def train_mlp(Xtr, ytr, Xva, yva, params, wtr=None):
    """Adam/AdamW + BCEWithLogitsLoss(pos_weight); early stopping on validation PR-AUC; best weights
    restored.

    Options in `params`:
      optimizer     "adam" (default) or "adamw" (decoupled weight decay, `weight_decay`)
      undersample   k -> each epoch uses all positives + a fresh random sample of k x #positives
                    negatives (no pos_weight is then used: set pos_weight="none")
    `wtr`: optional per-row weights multiplying the loss (assembly weighting).
    """
    seed = params.get("seed", SEED)
    set_seed(seed)
    torch.set_num_threads(min(8, os.cpu_count() or 1))
    model = SiteMLP(Xtr.shape[1], tuple(params["hidden"]), params["dropout"], params.get("batchnorm", True))
    opt_cls = torch.optim.AdamW if params.get("optimizer", "adam") == "adamw" else torch.optim.Adam
    opt = opt_cls(model.parameters(), lr=params["lr"], weight_decay=params.get("weight_decay", 0.0))
    pw = torch.tensor(pos_weight_value(ytr, params["pos_weight"]), dtype=torch.float32)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pw)
    loss_rows = nn.BCEWithLogitsLoss(pos_weight=pw, reduction="none")
    Xtr_t, ytr_t = torch.from_numpy(Xtr), torch.from_numpy(ytr.astype(np.float32))
    wtr_t = torch.from_numpy(wtr.astype(np.float32)) if wtr is not None else None
    Xva_t, yva_t = torch.from_numpy(Xva), torch.from_numpy(yva.astype(np.float32))
    g = torch.Generator().manual_seed(seed)
    pos_idx = torch.from_numpy(np.flatnonzero(ytr == 1)); neg_idx = torch.from_numpy(np.flatnonzero(ytr == 0))
    bs, best, best_state, wait, hist = params["batch_size"], -1.0, None, 0, []
    for epoch in range(1, params["max_epochs"] + 1):
        model.train(); total = 0.0
        if params.get("undersample"):
            n_neg = min(len(neg_idx), int(params["undersample"]) * len(pos_idx))
            sample = neg_idx[torch.randperm(len(neg_idx), generator=g)[:n_neg]]
            rows = torch.cat([pos_idx, sample])
            perm = rows[torch.randperm(len(rows), generator=g)]
        else:
            perm = torch.randperm(len(Xtr_t), generator=g)
        for i in range(0, len(perm), bs):
            idx = perm[i:i + bs]
            if len(idx) < 2:            # BatchNorm needs at least 2 rows
                continue
            opt.zero_grad()
            logits = model(Xtr_t[idx])
            if wtr_t is None:
                loss = loss_fn(logits, ytr_t[idx])
            else:
                loss = (loss_rows(logits, ytr_t[idx]) * wtr_t[idx]).mean()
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


def assembly_weights(df):
    """Per-row training weight for Group C: a positive parcel gets 1 / (number of parcels in its
    application) - for a parcel in several applications, the smallest application counts (it is a
    site in its own right there). Positive weights are rescaled to average 1, so the total weight of
    positives (and the meaning of pos_weight) is unchanged. Negatives keep weight 1."""
    w = np.ones(len(df))
    pos = df["label"].to_numpy() == 1
    apps = df.loc[pos, "app_ids"].str.split(";")
    size = apps.explode().value_counts()
    wp = apps.apply(lambda l: 1.0 / min(size[a] for a in l)).to_numpy()
    w[pos] = wp / wp.mean()
    return w


def fit_predict(cfg, Xtr_df, ytr, Xva_df, groups_tr, wtr=None):
    """Fit one model on training rows and score validation rows. Returns (scores, extras)."""
    kind, params = cfg["model"], cfg.get("params", {})
    if kind == "rule":
        # Hand-made score: sum of signed, standardised (log) features. No fitting except the
        # standardisation statistics, which come from the training folds.
        cols = list(RULE_FEATURES)
        pp = Preprocessor().fit(Xtr_df[cols])
        Z = pp.transform(Xva_df[cols])
        return Z @ np.array([RULE_FEATURES[c] for c in cols], dtype=np.float32), {}
    pp = Preprocessor(no_log=cfg.get("no_log", ())).fit(Xtr_df)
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
        # The seed also drives this inner split, so seed reruns capture all sources of randomness.
        gss = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=params.get("seed", SEED))
        itr, iva = next(gss.split(Xtr, ytr, groups_tr))
        model, hist, best_epoch = train_mlp(Xtr[itr], ytr[itr], Xtr[iva], ytr[iva], params,
                                            None if wtr is None else wtr[itr])
        return predict_mlp(model, Xva), {"model": model, "preproc": pp, "history": hist,
                                         "best_epoch": best_epoch}
    raise ValueError(kind)


# ----------------------------------------------------------------------------- experiment runner
FOLDS_CSV = ROOT / "reports" / "experiments_folds.csv"
RUNS_DIR = ROOT / "outputs" / "runs"


def _upsert(path, new, run_id):
    """Replace this run's rows in a CSV log (so re-running a run_id never duplicates it)."""
    old = pd.read_csv(path) if path.exists() else pd.DataFrame()
    if len(old):
        old = old[old["run_id"] != run_id]
    pd.concat([old, new], ignore_index=True).to_csv(path, index=False)


def config_hash(cfg):
    """Fingerprint of everything that affects results (notes excluded)."""
    import hashlib
    key = {k: v for k, v in cfg.items() if k != "notes"}
    return hashlib.md5(json.dumps(key, sort_keys=True, default=str).encode()).hexdigest()[:10]


def load_cached(cfg):
    """Return a previously logged run if its config is unchanged, else None."""
    if not (EXPERIMENTS_CSV.exists() and FOLDS_CSV.exists()):
        return None
    log = pd.read_csv(EXPERIMENTS_CSV)
    r = log[log["run_id"] == cfg["run_id"]]
    if r.empty or "config_hash" not in r or r["config_hash"].iloc[0] != config_hash(cfg):
        return None
    pf = pd.read_csv(FOLDS_CSV)
    pf = pf[pf["run_id"] == cfg["run_id"]].sort_values("fold").reset_index(drop=True)
    hist = sorted(RUNS_DIR.glob(f"{cfg['run_id']}__fold*.csv"))
    return {"row": r.iloc[0].to_dict(), "per_fold": pf[METRICS + ["pos_rate"]], "cached": True,
            "histories": [pd.read_csv(h) for h in hist]}


def run_experiment(cfg, df, fold, groups, log=True, use_cache=True):
    """Train on 4 folds, evaluate on the 5th, for all 5 folds.

    cfg keys: run_id, model, groups, params, notes, and optionally
      add_cols    extra single feature columns (e.g. one zoning feature)
      fold_split  label of the fold split used (default "spatial_seed42")
      assembly_weights True -> weight positives by 1/(parcels in their application)
      no_log      columns already rank-transformed (Group G)
    Logs one summary row to reports/experiments.csv and one row per fold to
    reports/experiments_folds.csv (both upserted by run_id); NN learning curves go to outputs/runs/.
    A run whose config is unchanged is loaded from the logs instead of retrained (use_cache=True).
    """
    cfg = {"fold_split": "spatial_seed42", **cfg}
    if use_cache and log:
        cached = load_cached(cfg)
        if cached is not None:
            return cached
    cols = columns_for(cfg["groups"]) + list(cfg.get("add_cols", []))
    X, y = df[cols], df["label"].to_numpy()
    w = assembly_weights(df) if cfg.get("assembly_weights") else None
    oof = np.full(len(df), np.nan); per_fold, extras = [], []
    t0 = time.time()
    for k in sorted(np.unique(fold)):
        tr, va = fold != k, fold == k
        s, ex = fit_predict(cfg, X[tr], y[tr], X[va], groups[tr], None if w is None else w[tr])
        oof[va] = s
        per_fold.append(evaluate(y[va], s, df.loc[va, "app_ids"].to_numpy()))
        extras.append(ex)
    secs = time.time() - t0
    pf = pd.DataFrame(per_fold)
    row = {"run_id": cfg["run_id"], "timestamp": datetime.now().isoformat(timespec="seconds"),
           "model": cfg["model"], "feature_groups": "+".join(cfg["groups"]),
           "add_cols": "+".join(cfg.get("add_cols", [])), "n_features": len(cols),
           "fold_split": cfg["fold_split"], "params": json.dumps(cfg.get("params", {}), sort_keys=True),
           "options": json.dumps({k: cfg[k] for k in ("assembly_weights", "no_log") if k in cfg}, default=list)}
    for m in METRICS + ["pos_rate"]:
        row[f"{m}_mean"] = pf[m].mean(); row[f"{m}_std"] = pf[m].std()
    histories = []
    if cfg["model"] == "mlp":
        row["best_epochs"] = ",".join(str(e["best_epoch"]) for e in extras)
        histories = [e["history"] for e in extras]
    row["train_time_s"] = round(secs, 1)
    row["notes"] = cfg.get("notes", "")
    row["config_hash"] = config_hash(cfg)
    if log:
        EXPERIMENTS_CSV.parent.mkdir(exist_ok=True)
        _upsert(EXPERIMENTS_CSV, pd.DataFrame([row]), cfg["run_id"])
        _upsert(FOLDS_CSV, pf.assign(run_id=cfg["run_id"], fold=range(len(pf)),
                                     fold_split=cfg["fold_split"]), cfg["run_id"])
        RUNS_DIR.mkdir(parents=True, exist_ok=True)
        for k, h in enumerate(histories):
            h.to_csv(RUNS_DIR / f"{cfg['run_id']}__fold{k}.csv", index=False)
    return {"row": row, "per_fold": pf, "oof": oof, "extras": extras, "cols": cols,
            "histories": histories, "cached": False}


def annotate(run_id, conclusion):
    """Write the conclusion into the run's notes ("why ... | conclusion ...") in experiments.csv."""
    log = pd.read_csv(EXPERIMENTS_CSV)
    i = log.index[log["run_id"] == run_id]
    why = str(log.loc[i, "notes"].iloc[0]).split(" | Conclusion:")[0]
    log.loc[i, "notes"] = f"{why} | Conclusion: {conclusion}"
    log.to_csv(EXPERIMENTS_CSV, index=False)


def compare(run_a, run_b, metric="pr_auc"):
    """Per-fold difference b - a for two runs on the SAME folds (from experiments_folds.csv)."""
    pf = pd.read_csv(FOLDS_CSV)
    a = pf[pf["run_id"] == run_a].set_index("fold")
    b = pf[pf["run_id"] == run_b].set_index("fold")
    assert a["fold_split"].iloc[0] == b["fold_split"].iloc[0], "runs use different fold splits"
    d = (b[metric] - a[metric]).rename("diff")
    return {"run_a": run_a, "run_b": run_b, "per_fold_diff": d.round(5).tolist(),
            "mean_diff": d.mean(), "wins_b": int((d > 0).sum()), "n_folds": len(d)}


def save_mlp(model, preproc, cfg, path):
    """Weights + everything needed to reuse them (config, columns, fitted preprocessing)."""
    MODELS.mkdir(exist_ok=True)
    torch.save({"state_dict": model.state_dict(), "config": cfg, "n_in": model.net[0].in_features,
                "preprocessor": preproc.to_dict()}, path)


# ----------------------------------------------------------------------------- final training / test
def fit_full(cfg, df, groups, data_variant=None):
    """Train one model on ALL rows of the training snapshot (2016).

    Preprocessing is fitted on these rows only. For the NN, 15% of the neighbourhood blocks are held
    out only for early stopping (same rule as in cross-validation)."""
    cols = columns_for(cfg["groups"]) + list(cfg.get("add_cols", []))
    X, y = df[cols], df["label"].to_numpy()
    kind, params = cfg["model"], cfg.get("params", {})
    bundle = {"cfg": cfg, "cols": cols, "kind": kind}
    if kind == "rule":
        rc = list(RULE_FEATURES)
        bundle["pp"] = Preprocessor().fit(X[rc]); bundle["cols"] = rc
        return bundle
    pp = Preprocessor(no_log=cfg.get("no_log", ())).fit(X)
    Xt = pp.transform(X)
    bundle["pp"] = pp
    if kind == "logreg":
        bundle["model"] = LogisticRegression(class_weight="balanced", max_iter=params.get("max_iter", 2000),
                                             C=params.get("C", 1.0)).fit(Xt, y)
    elif kind == "hgb":
        bundle["model"] = HistGradientBoostingClassifier(random_state=SEED, **params).fit(Xt, y)
    elif kind == "mlp":
        gss = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=params.get("seed", SEED))
        itr, iva = next(gss.split(Xt, y, groups))
        model, hist, best = train_mlp(Xt[itr], y[itr], Xt[iva], y[iva], params)
        bundle.update(model=model, history=hist, best_epoch=best)
    return bundle


def predict_full(bundle, df):
    X = df[bundle["cols"]]
    if bundle["kind"] == "rule":
        Z = bundle["pp"].transform(X)
        return Z @ np.array([RULE_FEATURES[c] for c in bundle["cols"]], dtype=np.float32)
    Xt = bundle["pp"].transform(X)
    if bundle["kind"] == "mlp":
        return predict_mlp(bundle["model"], Xt)
    return bundle["model"].predict_proba(Xt)[:, 1]


def _ap_and_recall(y, s):
    """Fast average precision and recall in the top 1% (same definitions as evaluate())."""
    order = np.argsort(-s, kind="stable")
    ys = y[order]
    npos = ys.sum()
    if npos == 0:
        return np.nan, np.nan
    tp = np.cumsum(ys)
    ap = (tp[ys == 1] / (np.flatnonzero(ys) + 1)).sum() / npos
    k = max(1, math.ceil(0.01 * len(y)))
    return ap, ys[:k].sum() / npos


def bootstrap_ci(y, scores, blocks, n_boot=1000, seed=SEED):
    """Resample whole neighbourhoods (blocks) with replacement; the SAME resamples are used for every
    model (paired), so differences between models get intervals too.
    Returns a long DataFrame: boot, model, pr_auc, recall_top1pct."""
    rng = np.random.default_rng(seed)
    y = np.asarray(y).astype(int)
    ub = np.unique(blocks)
    idx_of = {b: np.flatnonzero(blocks == b) for b in ub}
    rows = []
    for b in range(n_boot):
        pick = rng.choice(ub, size=len(ub), replace=True)
        idx = np.concatenate([idx_of[p] for p in pick])
        for name, s in scores.items():
            ap, rec = _ap_and_recall(y[idx], np.asarray(s)[idx])
            rows.append((b, name, ap, rec))
    return pd.DataFrame(rows, columns=["boot", "model", "pr_auc", "recall_top1pct"])


def grad_x_input(bundle, df):
    """Gradient x input on the standardised features: each feature's contribution to the NN logit
    relative to an 'average parcel' (all-zero standardised input). Rows of df -> DataFrame."""
    Xt = torch.from_numpy(bundle["pp"].transform(df[bundle["cols"]])).requires_grad_(True)
    model = bundle["model"]; model.eval()
    model(Xt).sum().backward()
    contrib = (Xt.grad * Xt).detach().numpy()
    return pd.DataFrame(contrib, columns=bundle["pp"].feature_names(), index=df.index)
