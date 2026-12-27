# PhishinGAN V6.1 Validation Summary

Everything below comes straight from our recorded test logs on a dual-core Windows machine (Intel Celeron N4500 @ 1.10 GHz, Node `v26.15.0`). No numbers are rounded up or estimated.

## Detection & Regression Suites

| Suite | Cases | Result | Notes |
|---|---:|---|---|
| Targeted Bank Statement Suite (unseen) | 80 | **80/80 (100%)** | `0` false positives, `0` false negatives |
| Targeted IBAN / Financial-Intent Suite (unseen) | 60 | **59/60 (98.3%)** | `0/20` passive IBAN FP, `0/15` normal payment FP, `15/15` BEC caught; 1 ambiguous FP (`IB-AMB-01`) |
| V4 Untouched Holdout (URL, Login, Email, AI, HTML, Malformed) | 1,300 | **100% across all suites** | `0` FP, `0` FN, `0` crashes |
| V1 Legacy Email | 55 | **48/48 recall, 6/7 TN** | 1 borderline FP (`E51`, risk `30`); `E05` caught (`55`) |
| V1 Legacy URL | 60 | **45/45 recall, 12/15 TN** | 3 ambiguous legacy cases (`U46`, `U47`, `U53`) |
| Key Adversarial Probes | 6 | **6/6 PASS** | `AUDIT-06` (`18`), `AUDIT-08` (`2`), `AUDIT-07` (`7`), `P6-FIN-02` (`1`), `P6-PER-07` (`1`), `E-ATK-03` BEC (`86`) |
| Python / JS Model Parity | 2,500 | **100.000% (0 mismatches)** | `tol = 0.02`, `max_abs_diff = 0.001056`, `p99 = 0.000025`, `0` label disagreements at `0.48` |
| Model Smoke Check | 10 | **10/10 PASS** | Email + URL obfuscation + localhost dev check |

## Browser Testing

| Browser | Version | Status | Summary |
|---|---|---|---|
| Microsoft Edge (MV3) | `159.0.4402.78` | **PASS** (basic acceptance) / **19/20** (pro torture) | Banner, XSS safety, closed Shadow DOM, tab badge isolation, tab-close cleanup, spoofed `postMessage` ignored, SPA `pushState` + `hashchange` + input `type` flip, offline mode, dashboard pagination/search/filter/clear, zero external requests, zero password leak, zero console errors. One fail: `popup_autoscan_toggle_honored` (`autoScan` still `true` right after `uncheck()`). |
| Google Chrome (branded) | `159.0.8154.113` | **BLOCKED (CLI)** | Chrome 137+ disables `--load-extension` from CLI. Manual Developer Mode install required. |
| Mozilla Firefox | `162.0.2` | **Install PASS / UI BLOCKED** | Temporary addon `phishingan@example.com` installed via RDP in `1532 ms`; interactive UI automation unavailable. |

## Performance (Celeron N4500)

- **500-link DOM scan (30 warm runs):** `11.7–12.8 ms` median, `13.3–17.2 ms` p95 (Node RSS `~74–80 MB`).
- **Dashboard 50-row warm reload (Edge):** `297 ms` median (`[343, 454, 281, 297, 281]` ms).
- **Model load inside Edge MV3 SW:** `~1.9–2.4 s` cold on this 2-CPU machine (`35 ms` `setModel()` after JSON parse in Node).

## Protected-File Integrity

All 16–19 tracked baseline artifacts verified with **zero SHA-256 drift** before and after every audit run.
