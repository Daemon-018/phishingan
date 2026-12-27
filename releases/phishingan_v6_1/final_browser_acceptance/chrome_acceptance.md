# PhishinGAN V6.1 — Chrome Real-Browser Acceptance Report

- **Target Browser:** Google Chrome `159.0.8154.113`
- **Candidate Extension:** `releases/phishingan_v6_1/extension` (`v6.1.0`, `model_v6_1.json` `F0A59877...A1ED90`)
- **Automated Method Tested:** Playwright `--load-extension` (`logs/chrome_cli_check.json`)

| Test | Status | Evidence / Notes |
|---|---|---|
| Browser binary launch | **PASS** | `browser_launched: true` (`159.0.8154.113`) |
| Automated CLI unpacked load (`--load-extension`) | **BLOCKED** | Chrome 137+ disables CLI unpacked sideloading (`Timeout 10000ms exceeded while waiting for event "serviceworker"`). |
| Manual unpacked install (`chrome://extensions`) | **NOT RUN** | Requires interactive user session (`Developer Mode` → `Load unpacked` → `releases/phishingan_v6_1/extension`). |
| Popup / Banner / SPA / Dashboard / Settings / Feedback / Restart interactive tests | **NOT RUN** | Blocked behind manual install step above. |

**Note:** Prior Microsoft Edge `159.0.4402.78` MV3 E2E results are **NOT** counted as branded Chrome validation.
