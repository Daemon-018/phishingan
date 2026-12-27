# PhishinGAN V6.1 — Final Release Decision

## Decision: **`B. Approved for supervised internal beta.`**

### Supporting Evidence
- **V6.1 Model Smoke Test:** **`10/10 PASS`** (passive IBAN `risk=2`, bank statement `risk=1`, personal email `risk=23`, polite email `risk=2`, subtle treasury BEC `risk=87`, all URL obfuscation checks caught, `localhost` safe).
- **Prior V6.1 Qualification Preserved:** `100.0%` V4 holdout (`1,300` cases), `100.000%` Python/JS parity (`2,500` cases, `0` mismatches), `80/80` bank statements, `59/60` IBAN suite, Edge `159.0.4402.78` MV3 E2E **`PASS`**, dashboard 50-row warm reload **`297.0 ms`**.
- **Firefox `162.0.2`:** Temporary addon installation **`PASS`** (`phishingan@example.com`, `1532 ms`).
- **Protected Integrity:** **`16/16` files unchanged (`DRIFT_COUNT = 0`)**.

### Why Not `A. Approved for public beta`
1. **Branded Chrome `159.0.8154.113`:** CLI `--load-extension` is **`BLOCKED`** (Chrome 137+). Manual `chrome://extensions` Developer Mode interactive walkthrough is **`NOT RUN`**.
2. **Firefox `162.0.2`:** Installation passed (`PASS_INSTALL_ONLY`), but interactive UI E2E (popup, SPA, dashboard, storage, restart) is **`BLOCKED`** (no interactive Firefox extension automation driver in this environment).

### Required Gate Before Production Promotion
Complete the manual Chrome `159.0.8154.113` unpacked walkthrough and interactive Firefox `162.0.2` UI test, then obtain **explicit owner approval** before copying `releases/phishingan_v6_1/extension/` to production `extension/`.
