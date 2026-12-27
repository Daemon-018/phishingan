# Changelog

All notable changes to PhishinGAN are documented here.

## [6.1.0] — 2026-12-25

### Fixed
- Resolved passive IBAN false positives (`P6-FIN-02`: risk `68 → 1`) with balanced training data and no hardcoded phrase exemptions.
- Resolved legitimate bank-statement false positives without requiring *"no action required"* (`P6-PER-07`: risk `80 → 1`); cut `lex_authority_rate` weight from `+5.97` to `+0.0082`.
- Fixed a missing `\b` word boundary in `becBankChange` that caused `"unchanged"` to match `"changed"`.
- Eliminated the last two Python/JS parity mismatches (query-string `@` emails) by aligning training with authority-only `@` parsing: **100.000% parity over 2,500 cases**.

### Performance
- Dashboard 50-row warm reload dropped to **297 ms median** on Celeron N4500 (`<500 ms` target met).
- 500-link scan held at **~12 ms median**.

### Validation
- Bank statement suite: **80/80 (100%)**.
- IBAN/financial-intent suite: **59/60 (98.3%)**.
- V4 holdout: **100% across all 1,300 cases**.
- Edge `159.0.4402.78` MV3 acceptance passed; pro torture suite **19/20** (`popup_autoscan_toggle_honored` logged for follow-up).

## [6.0.0] — 2026-12-25

### Added
- Retrained calibrated logistic regression model (`phishingan-6.0-logreg_c2.0`, 1.21 MB) on leak-free `dataset_v6.csv` (26,377 rows).
- Fixed short personal email (`AUDIT-06`: risk `63 → 23`) and polite greeting (`AUDIT-08`: risk `80 → 3`) false positives by removing the `lex_ai_phrases_rate` dataset bias (`+7.30 → -0.034`).
- Balanced 5-column KPI grid on the built-in local security dashboard (`dashboard.html`) and switched initial load to a single `chrome.storage.local.get` call.

## [5.3.0] — 2026-12-25

### Fixed
- Octal, hex, decimal, shorthand, and IPv4-mapped IPv6 host detection (`AUDIT-01`).
- Hyphenated URL-shortener lookalikes such as `bitly-verify.*` (`AUDIT-02`).
- Explicit URI scheme classification for `javascript:`, `vbscript:`, `data:text/html`, and executable `ftp://` links (`AUDIT-03`, `AUDIT-11`).
- `#fragment` brand-impersonation detection (`AUDIT-04`).
- Subtle treasury/IBAN/remittance BEC patterns (`AUDIT-05`).
- Canonical loopback dev policy for `localhost`, `127.0.0.1`, and `[::1]` (`AUDIT-09`).
- Debounced SPA `MutationObserver` for `pushState`, `hashchange`, and dynamic `input[type="password"]` flips (`AUDIT-13`).
- Explicit `aria-label` attributes on popup checkboxes (`AUDIT-14`), dashboard search & pagination (`AUDIT-15`), and `Return to safety` banner button (`AUDIT-16`).

## [5.0.0 – 5.1.0] — 2026-12-25

### Added
- Built-in offline security dashboard (`dashboard.html` / `dashboard.js`) and local feedback review queue (`pending_review`, no auto-whitelisting).
- Strict message sender checks (`isExtensionPage(sender)`) and setting allowlist (`ALLOWED_SETTING_KEYS`).
- Fixed live-site false positives on Google Search, YouTube, Facebook, and Mozilla.org.

## [4.0.0 – 4.3.0] — 2026-12-24

### Added
- Temperature-calibrated V4 candidate model with full 1,300-case holdout suite.
- Fixed email URL-risk suppression (`E05` PayPal impersonation URL).
