# PhishinGAN V6.1 — V6 Baseline Reproduction & Root-Cause Diagnosis

**Date:** 2026-12-25  
**Protected Manifest:** `releases/phishingan_v6_1/manifests/protected_before.json` (`19` files hashed)

## SHA-256 Discrepancy Report (Section 2 Check)
- **Supplied prompt hash for `model_v6.json`:** `21FD6354C6E4E3058C3C1B617D02C18CC057543A50B8335D16353DD431B6FBFC`
- **Actual file & V6 manifest hash (`releases/phishingan_v6/models/model_v6.json`):** `21FD6354C6E4E3058C1CE46A708B32314241EB1A228A396BC0BA5318C51B45FC`
- **Resolution:** Verified disk/manifest hash (`...8C1CE46A...51B45FC`) is treated as source of truth. No file was modified.

## Reproduced V6 False Positives (Feature Attribution)
Raw evidence: `releases/phishingan_v6_1/artifacts/v6_baseline_diagnosis.json`.

### `P6-FIN-02` — Passive IBAN Reference
- **Input:** `"For your records, our IBAN ending 4410 remains unchanged this year."`
- **V6 Output:** `prob = 0.83255` (`logit = +1.6038`; `word = +1.4592`, `char = +1.4817`, `hand = -0.5748`); extension risk `68/100` (`phishing`).
- **Top Drivers:** `iban ending` (`+0.5483`), `iban` (`+0.5481`), `ending` (`+0.3974`), `type_token_ratio` (`+0.8585`).
- **Dataset Imbalance:** `"iban"` appears **`182` times in phishing vs `19` times in benign (`90.5%` phishing)** in `dataset_v6.csv` `train`.

### `P6-PER-07` — Legitimate Bank Statement (no `"no action required"`)
- **Input:** `"Your monthly bank statement is ready."`
- **V6 Output:** `prob = 0.99477` (`logit = +5.2486`; `word = -0.0139`, `char = +0.2624`, **`hand = +5.7624`**); extension risk `80/100` (`phishing`).
- **Top Drivers:** **`lex_authority_rate` (`+5.9706`)** — `"bank"` fires on a 6-word message, exploding per-word density (`1/6`).
- **Dataset Imbalance:** `"statement is ready"` appears **`33` times in phishing vs `0` times in benign (`100%` phishing)**; `"bank statement"` appears **`3` times in phishing vs `0` times in benign (`100%` phishing)**.

### `E-ATK-03` — Subtle BEC (Control)
- **V6 Output:** `prob = 0.97832` (`logit = +3.8093`), extension risk `86/100` (`phishing`).

## Exact Root Cause of the 2 Python/JS Parity Mismatches
Over the `2,200`-case V6 test sample (`max_abs_diff = 0.18443`, `p99 = 0.000006`, `mean = 0.000168`, `0` label disagreements at `0.48`):
1. **Sample `1800` (`classic`, label `1`):** `py=0.990066`, `js=0.824450`, `diff=0.165616` — URL contains `@` **in query string**: `http://opt-out.offer888.net/?e=jm@netnoteinc.com.`
2. **Sample `1950` (`classic`, label `0`):** `py=0.195771`, `js=0.011341`, `diff=0.184430` — URL contains `@` **in query string**: `http://www.hughes-family.org/bugzilla/show_bug.cgi?id=804jm@jmason.org`

**Exact bug:** Protected `src/phishingan/features/urls.py` line 364 checks `if "@" in url:` (whole URL string), whereas `extension/lib/phishingan.js` `analyzeUrlForModel` checks `modelAuth.includes("@")` (authority only). Both `n_words`, `n_urls`, and `n_chars` matched identically.  
**V6.1 Fix:** Isolated `releases/phishingan_v6_1/src/train_v6_1.py` overrides URL feature extraction to check `"@" in authority` during V6.1 training so Python and JS match cleanly (`100.0%` parity target, `0` mismatches over `0.02`).
