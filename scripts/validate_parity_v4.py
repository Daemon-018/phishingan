"""Python-vs-JavaScript parity check for 4.0 candidate model and rule signals."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import joblib
import pandas as pd

from phishingan.features.signals import extract_features, rule_signals
from phishingan.features.urls import extract_urls
from phishingan.model import predict_proba

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / "models" / "phishingan_v4_candidate.joblib"
EXPORTED = Path(sys.argv[1]) if len(sys.argv) > 1 else None
REPORT = ROOT / "PHISHINGAN_4_PARITY_REPORT.json"


def main() -> int:
    if EXPORTED is None:
        raise SystemExit("usage: validate_parity_v4.py <exported_model.json>")
    art = joblib.load(ARTIFACT)
    df = pd.read_csv(ROOT / "data" / "processed" / "dataset_v4.csv")
    test = df[df["split"] == "test"].sample(400, random_state=4021)
    holdout = json.loads((ROOT / "phishing_test_dataset_v4.json").read_text(encoding="utf-8"))
    cases = []
    for i, text in enumerate(test["text"].tolist()):
        cases.append({"id": f"ds-{i}", "text": str(text)})
    for key, field in (
        ("url_cases", "synthetic_url"),
        ("email_cases", "body"),
        ("ai_cases", "text"),
        ("html_cases", "html"),
        ("malformed_cases", "text"),
    ):
        for c in holdout[key]:
            cases.append({"id": c["id"], "text": str(c.get(field) or "")})

    probs = predict_proba(art, [c["text"] for c in cases])
    for c, p in zip(cases, probs):
        c["expected_probability"] = round(float(p), 6)
        feats = extract_features(c["text"])
        c["expected_signals"] = sorted(
            ({"key": s["key"], "weight": s["weight"]} for s in rule_signals(feats, c["text"])),
            key=lambda s: s["key"],
        )

    with tempfile.TemporaryDirectory(prefix="parity_v4_") as tmp:
        in_path = Path(tmp) / "cases.json"
        out_path = Path(tmp) / "js.json"
        in_path.write_text(json.dumps(cases, ensure_ascii=False), encoding="utf-8")
        subprocess.run(
            ["node", str(ROOT / "scripts" / "parity_v4.mjs"), str(in_path), str(EXPORTED), str(out_path)],
            check=True,
        )
        js = {item["id"]: item for item in json.loads(out_path.read_text(encoding="utf-8"))}

    prob_diffs = []
    prob_mismatches = 0
    signal_exact = 0
    errors = 0
    worst = []
    signal_mismatches = []
    for c in cases:
        j = js[c["id"]]
        if "error" in j:
            errors += 1
            continue
        diff = abs(j["probability"] - c["expected_probability"])
        prob_diffs.append(diff)
        if diff > 0.02:
            prob_mismatches += 1
        js_sig = sorted(j["signals"], key=lambda s: s["key"])
        if js_sig == c["expected_signals"]:
            signal_exact += 1
        elif len(signal_mismatches) < 8:
            signal_mismatches.append({"id": c["id"], "py": c["expected_signals"], "js": js_sig,
                                       "text": c["text"][:160]})
        if len(worst) < 10 or diff > worst[-1]["diff"]:
            py_f = extract_features(c["text"])
            feat_diffs = sorted(
                ((abs(py_f.get(k, 0.0) - j["feats"].get(k, 0.0)), k,
                  py_f.get(k, 0.0), j["feats"].get(k, 0.0)) for k in set(py_f) | set(j["feats"])),
                reverse=True,
            )[:6]
            worst.append({"id": c["id"], "diff": round(diff, 4), "py": c["expected_probability"],
                          "js": j["probability"], "text": c["text"][:160],
                          "py_urls": extract_urls(c["text"]), "js_urls": j["urls"],
                          "top_feat_diffs": [(k, round(py, 3), round(js, 3)) for _, k, py, js in feat_diffs]})
            worst.sort(key=lambda x: -x["diff"])
            worst = worst[:10]

    n = len(cases)
    prob_diffs.sort()
    report = {
        "cases": n,
        "js_errors": errors,
        "probability_agreement_within_0_02": (n - prob_mismatches) / n,
        "probability_max_abs_diff": prob_diffs[-1] if prob_diffs else None,
        "probability_p95_abs_diff": prob_diffs[int(0.95 * (len(prob_diffs) - 1))] if prob_diffs else None,
        "probability_mean_abs_diff": sum(prob_diffs) / max(1, len(prob_diffs)),
        "rule_signal_exact_agreement": signal_exact / n,
        "worst_probability_diffs": worst,
        "sample_signal_mismatches": signal_mismatches,
    }
    REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["probability_agreement_within_0_02"] >= 0.99 and report["rule_signal_exact_agreement"] >= 0.99 else 1


if __name__ == "__main__":
    raise SystemExit(main())
