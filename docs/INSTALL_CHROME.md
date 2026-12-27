# Installing PhishinGAN 6.1.0 in Chrome

![How to install PhishinGAN 6.1.0 in Google Chrome](images/chrome-install-guide.png)

No Chrome Web Store account, Python setup, or API key is needed. Everything runs locally in your browser.

## Step-by-step instructions

1. **Download the bundle**
   - Open the [PhishinGAN v6.1.0 release](https://github.com/Daemon-018/phishingan/releases/tag/v6.1.0).
   - Download **`phishingan-chrome.zip`**.
   - Right-click the ZIP file and choose **Extract All…** (or unzip it into a folder you plan to keep — Chrome reads the extension from that folder every time it starts).

2. **Open Chrome's Extensions page**
   - Type **`chrome://extensions`** into the address bar and press **Enter**.
   - *(Using another Chromium browser? Use `edge://extensions`, `brave://extensions`, `opera://extensions`, or `vivaldi://extensions`.)*

3. **Turn on Developer mode**
   - Toggle **Developer mode** **ON** in the top-right corner of the page.

4. **Load the unpacked folder**
   - Click **Load unpacked** in the top-left button bar.
   - Select the **unzipped `phishingan-chrome` folder** (the folder that directly contains `manifest.json`).
   - Do **not** select the `.zip` file itself.

5. **Pin the icon and test it**
   - Click the puzzle-piece **Extensions** icon in Chrome's toolbar.
   - Click the pin icon next to **PhishinGAN 6.1 — Phishing Protection**.
   - Click the PhishinGAN shield icon on any normal webpage, then try **Dashboard** to verify local stats load cleanly.

## Troubleshooting

- **"Manifest file is missing or unreadable":** You probably picked a parent folder instead of the folder containing `manifest.json`, or forgot to unzip first. Open the folder until you see `manifest.json`, then select that folder.
- **Extension disappears after cleanup:** Chrome loads unpacked extensions straight from disk. Do not delete the unzipped `phishingan-chrome` folder while using it.
- **Internal pages say "This page cannot be scanned":** That is normal. Chrome blocks all extensions from running on `chrome://` pages and the Chrome Web Store.
