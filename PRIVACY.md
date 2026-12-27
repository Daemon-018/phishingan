# Privacy Policy

PhishinGAN is built to run strictly on your device.

## What stays on your computer
- **Page scanning:** Text, links, and form structure are checked locally by the bundled JavaScript model (`extension/model/model.json`). Nothing is uploaded to an external server or AI API.
- **Passwords:** Form values and password inputs are never read or saved.
- **Scan history & feedback:** The built-in dashboard stores capped metadata locally in `chrome.storage.local` (timestamp, verdict, risk score, scan mode, host, defanged URL preview, and short reasons). Email bodies are not stored. User feedback stays in a local review queue and never auto-whitelists domains.
- **Telemetry:** Disabled. There are no analytics SDKs, ad trackers, or background reporting pings.
- **Optional dashboard sync:** Off by default. If you ever run the companion FastAPI backend yourself, keep it on `localhost` or explicitly configure an HTTPS allowlist and API token.

## Clearing your data
Open the PhishinGAN **Dashboard** from the toolbar popup and click **Clear history** or **Clear feedback** at any time, or uninstall the extension to remove all local storage.
