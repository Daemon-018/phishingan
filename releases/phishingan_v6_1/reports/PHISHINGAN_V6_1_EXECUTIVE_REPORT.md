# PhishinGAN V6.1 — Executive Report & Release Decision

**Date:** 2026-12-25  
**Version:** `PhishinGAN 6.1.0` (`phishingan-6.1-logreg_c3.0`)  
**Workspace:** `releases/phishingan_v6_1/` (`19/19` protected files unchanged, `drift_count = 0`)  
**Final Verdict:** **`B. APPROVED WITH DOCUMENTED RESTRICTIONS`** *(ready for controlled beta; Chrome manual load & Firefox interactive E2E pending before unrestricted public release)*

## Key Achievements vs V6
1. **Hash Discrepancy Caught & Reported:** Prompt supplied `21FD6354...6FBFC`; actual verified disk/manifest hash of `releases/phishingan_v6/models/model_v6.json` is `21FD6354C6E4E3058C1CE46A708B32314241EB1A228A396BC0BA5318C51B45FC`.
2. **Passive IBAN (`P6-FIN-02`) Fixed:** `phishing (68, model=0.8325)` → **`legitimate (1, model=0.0166)`**. Also fixed a genuine regex word-boundary bug in `becBankChange` (`"unchanged"` matched `"changed"`!).
3. **Legitimate Bank Statement (`P6-PER-07`) Fixed:** `phishing (80, model=0.9948)` → **`legitimate (1, model=0.0178)`** without relying on `"no action required"`. Root cause `lex_authority_rate` (`+5.9706` logit bomb) dropped to **`+0.0082`** coefficient!
4. **Targeted Phase 2 & 3 Suites (excluded from training):**
   - **Bank Statement Suite (80 cases):** **`80/80 (100.0%)` — `0` FP, `0` FN**
   - **IBAN / Financial-Intent Suite (60 cases):** **`59/60 (98.33%)` — `100.0%` recall, `0/20` passive IBAN FP, `0/15` normal payment FP, `15/15` BEC caught** (1 ambiguous: `IB-AMB-01` `risk=60`).
5. **100.000% Python/JS Parity (2,500 cases):** Eliminated BOTH V6 mismatches (caused by `if "@" in url:` vs `authority.includes("@")`).
   - **`max_abs_diff`:** `0.18443` → **`0.001056`** (175× tighter!)
   - **`mismatches_over_0_02`:** `2` → **`0`**
   - **`label_disagreements_at_0_48`:** **`0`**
6. **Zero Catastrophic Forgetting:** V4 untouched holdout (1,300 cases) **`100.0%` every suite** (`0` FP, `0` FN, `0` crashes).
7. **Performance (Celeron N4500):**
   - **Dashboard 50-row warm reload:** `640.0 ms` → **`297.0 ms` median** (`<500 ms` target **MET**!).
   - **500-link DOM scan (30 warm runs):** **`11.72 ms` median / `13.30 ms` p95** (`RSS = 79.52 MB`).
8. **Edge `159.0.4402.78` MV3 E2E:** **`PASS`** (`spa_pushState=true`, `page_xss_fired=false`, `popup_unlabeled=0`, `external_requests=[]`, `pw_leak=false`, `console_errors=[]`).

## Remaining Documented Restrictions
- `IB-AMB-01` (ambiguous *"verify our IBAN matches..."*, `risk=60`, `model=0.7151`).
- `V1 E51` (borderline `suspicious`, `risk=30`, `model=0.3002`).
- `V1 Legacy URL` (`U46`, `U47`, `U53`: `20.0%` FPR, unchanged policy).
- Branded Chrome `159.0.8154.113` CLI sideload `BLOCKED` (manual `chrome://extensions` Developer Mode load required).
- Firefox `162.0.2` interactive E2E `BLOCKED` (not executed in this pass).
- Cold `model_load_ms` on 2-CPU Celeron N4500: `4312.0 ms` (under load) / `1859 ms` in V6.
