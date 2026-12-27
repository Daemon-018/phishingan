# PhishinGAN V6.1 — Performance Acceptance

**Environment:** Windows, Intel Celeron N4500 @ 1.10GHz (2 CPUs), Node `v26.15.0`.

| Metric | Result | Target | Status |
|---|---:|---:|---|
| `setModel()` (parsed JSON → engine ready, Node) | `35.05 ms` | fast | **PASS** |
| 500-link DOM scan median (30 warm runs, Node) | **`12.80 ms`** | `<300 ms` | **PASS** |
| 500-link DOM scan p95 (30 warm runs, Node) | **`17.16 ms`** | `<300 ms` | **PASS** |
| Node RSS memory | `74.02 MB` | bounded | **PASS** |
| Dashboard 50-row warm reload median (Edge `159.0.4402.78`) | **`297.0 ms`** | `<500 ms` | **PASS** |
| Edge `model_load_ms` (cold fetch+parse under load) | `4312.0 ms` | measured | **PASS** |
| Edge `warm_banner_ms` (incl. 700 ms debounce) | `1828.0 ms` | measured | **PASS** |
| Firefox RDP startup + addon install | `1532.0 ms` | measured | **PASS** |
| Chrome `159` / Firefox `162` interactive popup/memory perf | — | — | **BLOCKED / NOT RUN** |
