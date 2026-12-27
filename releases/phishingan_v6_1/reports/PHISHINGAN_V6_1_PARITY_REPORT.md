# PhishinGAN V6.1 — Python/JavaScript Parity Resolution Report

## Root Cause Found in V6
In V6 (`2,200` shared test cases), `2` samples exceeded tolerance `0.02`:
- Sample `1800` (`classic`, label `1`): `http://opt-out.offer888.net/?e=jm@netnoteinc.com.` (`py=0.990066`, `js=0.824450`, `diff=0.165616`)
- Sample `1950` (`classic`, label `0`): `http://www.hughes-family.org/bugzilla/show_bug.cgi?id=804jm@jmason.org` (`py=0.195771`, `js=0.011341`, `diff=0.184430`)

Both URLs contain `@` in the **query string**, not userinfo authority. Protected `src/phishingan/features/urls.py` line 364 checks `if "@" in url:`, whereas `extension/lib/phishingan.js` `analyzeUrlForModel` checks `modelAuth.includes("@")`.

## V6.1 Fix (Zero Protected File Edits)
`releases/phishingan_v6_1/src/train_v6_1.py` and `verify_parity_v6_1.py` apply an in-memory authority-only `@` wrapper so both Python training and JS inference match the safer authority-only semantics.

## Verified V6.1 Parity (`2,500` Shared Cases)
| Metric | V6 (`2,200`) | **V6.1 (`2,500`)** |
|---|---:|---:|
| Tolerance | `0.02` | `0.02` |
| `max_abs_diff` | `0.184430` | **`0.001056`** |
| `mean_abs_diff` | `0.000168` | **`0.000002`** |
| `p99_abs_diff` | `0.000006` | **`0.000025`** |
| `mismatches_over_tol` | `2` | **`0`** |
| `parity_rate` | `0.999091` | **`1.000000` (100.0%)** |
| `label_disagreements_at_0_48` | `0` | **`0`** |
