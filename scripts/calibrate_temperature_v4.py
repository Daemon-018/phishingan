"""Calibrate the 4.0 candidate by temperature scaling on the validation split."""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import log_loss

from phishingan.model import metrics_at, predict_proba

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "processed" / "dataset_v4.csv"
CANDIDATE = ROOT / "models" / "phishingan_v4_candidate.joblib"
REPORT = ROOT / "PHISHINGAN_4_CALIBRATION_EVIDENCE.json"
BASE_SCALE = 1.6


def main() -> int:
    df = pd.read_csv(DATA)
    val = df[df["split"] == "val"]
    test = df[df["split"] == "test"]
    art = joblib.load(CANDIDATE)
    model = art["model"]
    # Undo the initial scale so calibration starts from the fitted logits.
    model.coef_ /= BASE_SCALE
    model.intercept_ /= BASE_SCALE

    logits = art["pipeline"].transform(val["text"].tolist()) @ model.coef_.ravel() + model.intercept_[0]
    y = val["label"].to_numpy()
    best = None
    for scale in np.linspace(0.4, 4.0, 181):
        prob = 1.0 / (1.0 + np.exp(-np.clip(scale * logits, -40, 40)))
        m = metrics_at(y, prob, 0.5)
        if m["recall"] < 0.96:
            continue
        loss = float(log_loss(y, prob, labels=[0, 1]))
        key = (loss, m["false_positive_rate"])
        if best is None or key < best[0]:
            best = (key, float(scale), m)
    if best is None:
        raise RuntimeError("no valid calibration")
    scale = best[1]
    model.coef_ *= scale
    model.intercept_ *= scale
    joblib.dump(art, CANDIDATE, compress=3)
    report = {
        "initial_scale": BASE_SCALE,
        "selected_scale": round(scale, 4),
        "val": best[2],
        "test": metrics_at(test["label"], predict_proba(art, test["text"].tolist()), 0.5),
    }
    REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
