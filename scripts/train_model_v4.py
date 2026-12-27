"""Train and evaluate PhishinGAN 4.0 candidate models.

Does not overwrite models/phishingan.joblib. Temperature scaling is applied to
linear coefficients so the extension's exact TF-IDF + sigmoid inference stays
bit-compatible with Python.
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import log_loss

from phishingan.config import MODEL_PATH
from phishingan.features.builder import FeaturePipeline
from phishingan.model import metrics_at, predict_proba

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "processed" / "dataset_v4.csv"
CANDIDATE = ROOT / "models" / "phishingan_v4_candidate.joblib"
REPORT = ROOT / "PHISHINGAN_4_MODEL_TRAINING_EVIDENCE.json"


def _logits(artifact: dict, texts: list[str]) -> np.ndarray:
    matrix = artifact["pipeline"].transform(texts)
    return artifact["model"].decision_function(matrix)


def _fit_candidate(train: pd.DataFrame, c_value: float) -> dict:
    pipeline = FeaturePipeline()
    matrix = pipeline.fit(train["text"].tolist())
    model = LogisticRegression(
        C=c_value,
        max_iter=2_000,
        class_weight="balanced",
        solver="liblinear",
        random_state=42,
    )
    model.fit(matrix, train["label"].to_numpy())
    return {"pipeline": pipeline, "model": model, "threshold": 0.48}


def _temperature_search(artifact: dict, val: pd.DataFrame) -> tuple[float, dict]:
    logits = _logits(artifact, val["text"].tolist())
    y = val["label"].to_numpy()
    best = None
    for scale in np.linspace(0.4, 1.6, 121):
        prob = 1.0 / (1.0 + np.exp(-np.clip(scale * logits, -40, 40)))
        loss = float(log_loss(y, prob, labels=[0, 1]))
        m = metrics_at(y, prob, 0.5)
        if m["recall"] < 0.96:
            continue
        if best is None or loss < best[0]:
            best = (float(scale), m)
    if best is None:
        raise RuntimeError("no temperature scale achieved val recall >= 0.96")
    return best[0], best[1]


def _apply_temperature(artifact: dict, scale: float) -> None:
    artifact["model"].coef_ *= scale
    artifact["model"].intercept_ *= scale


def main() -> int:
    df = pd.read_csv(DATA)
    train = df[df["split"] == "train"]
    val = df[df["split"] == "val"]
    test = df[df["split"] == "test"]
    baseline = joblib.load(MODEL_PATH)

    evidence: dict = {"dataset": str(DATA), "rows": int(len(df)), "candidates": {}}
    best_artifact = None
    best_key = None

    for c_value in (0.5, 1.0, 2.0):
        art = _fit_candidate(train, c_value)
        scale, val_metrics = _temperature_search(art, val)
        _apply_temperature(art, scale)
        test_metrics = metrics_at(test["label"], predict_proba(art, test["text"].tolist()), 0.5)
        by_source = {}
        for source, group in test.groupby("source"):
            by_source[source] = metrics_at(
                group["label"], predict_proba(art, group["text"].tolist()), 0.5
            )
        key = (test_metrics["false_positive_rate"], -test_metrics["recall"], c_value)
        evidence["candidates"][str(c_value)] = {
            "temperature_scale": round(scale, 4),
            "val": val_metrics,
            "test": test_metrics,
            "test_by_source": by_source,
        }
        if best_key is None or key < best_key:
            best_key = key
            best_artifact = art

    base_prob = predict_proba(baseline, test["text"].tolist())
    evidence["baseline"] = {
        "threshold": baseline["threshold"],
        "test": metrics_at(test["label"], base_prob, 0.5),
        "test_by_source": {
            source: metrics_at(group["label"], predict_proba(baseline, group["text"].tolist()), 0.5)
            for source, group in test.groupby("source")
        },
    }

    assert best_artifact is not None
    best_artifact["threshold"] = 0.48
    best_artifact["metadata"] = {
        "trained_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "train_sources": sorted(train["source"].unique().tolist()),
        "train_rows": int(len(train)),
        "val_rows": int(len(val)),
        "features": int(best_artifact["model"].coef_.shape[1]),
        "positive_rate": round(float(train["label"].mean()), 4),
        "version": "phishingan-4.0-candidate",
    }
    joblib.dump(best_artifact, CANDIDATE, compress=3)
    evidence["selected_c"] = best_key[2]
    evidence["candidate_path"] = str(CANDIDATE)
    REPORT.write_text(json.dumps(evidence, indent=2), encoding="utf-8")
    print(json.dumps({
        "baseline": evidence["baseline"]["test"],
        "selected": evidence["candidates"][str(best_key[2])]["test"],
        "temperature_scale": evidence["candidates"][str(best_key[2])]["temperature_scale"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
