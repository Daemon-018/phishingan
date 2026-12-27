# PhishinGAN V6.1 — Model Regression Smoke Test

**Raw Log:** `logs/smoke_test.json` (read-only run, zero weight/threshold changes).

| ID | Category | Expected | Actual Verdict | Risk | Model Prob | Status |
|---|---|---|---|---:|---:|---|
| `passive_iban` | Email | legitimate | `legitimate` | `2` | `0.0228` | **PASS** |
| `bank_statement` | Email | legitimate | `legitimate` | `1` | `0.0065` | **PASS** |
| `personal_email` | Email | legitimate | `legitimate` | `23` | `0.4659` | **PASS** |
| `polite_email` | Email | legitimate | `legitimate` | `2` | `0.0191` | **PASS** |
| `subtle_treasury_bec` | Email | threat | `phishing` | `87` | `0.9933` | **PASS** |
| `octal_ip` | URL | threat | `phishing` | `73` | — | **PASS** |
| `bitly_verify` | URL | threat | `suspicious` | `41` | — | **PASS** |
| `javascript_uri` | URL | threat | `phishing` | `65` | — | **PASS** |
| `fragment_brand` | URL | threat | `phishing` | `55` | — | **PASS** |
| `localhost_dev` | URL | legitimate | `legitimate` | `0` | — | **PASS** |

**Overall:** **`10/10 PASS`**
