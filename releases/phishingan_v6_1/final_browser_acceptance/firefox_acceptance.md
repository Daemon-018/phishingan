# PhishinGAN V6.1 — Firefox Real-Browser Acceptance Report

- **Target Browser:** Mozilla Firefox `162.0.2`
- **Staged Addon Copy:** `releases/phishingan_v6_1/final_browser_acceptance/ff_stage` (`manifest.firefox.json` renamed to `manifest.json`; source `releases/phishingan_v6_1/extension` untouched)
- **Raw Log:** `logs/firefox_rdp_check.json`

| Test | Status | Evidence / Notes |
|---|---|---|
| Firefox headless startup & RDP handshake | **PASS** | `rdp_ready_ms: 1532.0`, `applicationType: "browser"`, `addonsActor: "server1.conn0.addonsActor2"` |
| Temporary addon install (`installTemporaryAddon`) | **PASS** | Installed `addon.id = "phishingan@example.com"` (`manifest.firefox.json` v6.1.0 compatible with Firefox 162.0.2) |
| Interactive Popup / Content Script / URL & Email / SPA / Banner / Dashboard / Storage / Restart tests | **BLOCKED** | No Marionette/Playwright interactive Firefox extension UI driver available in this environment. |

**Result:** `PASS_INSTALL_ONLY` (interactive UI E2E remains `BLOCKED`).
