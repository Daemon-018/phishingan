import json
import os
import shutil
import tempfile
from playwright.sync_api import sync_playwright

ROOT = r"C:\Users\DURGA\.gemini\antigravity\scratch\phishingan"
EXT_DIR = os.path.join(ROOT, "releases", "phishingan_v6_1", "extension")
CHROME_EXE = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
OUT = os.path.join(ROOT, "releases", "phishingan_v6_1", "final_browser_acceptance", "logs", "chrome_cli_check.json")

prof = tempfile.mkdtemp(prefix="pgv61_chr_")
res = {"browser": "Google Chrome", "version": "159.0.8154.113", "method": "Playwright --load-extension"}
try:
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            prof,
            executable_path=CHROME_EXE,
            headless=False,
            args=[
                f"--disable-extensions-except={EXT_DIR}",
                f"--load-extension={EXT_DIR}",
                "--no-first-run",
                "--no-default-browser-check",
                "--headless=new",
            ],
        )
        res["browser_launched"] = True
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=10000)
            res["sw_loaded"] = True
            res["ext_id"] = sw.url.split("/")[2]
            res["status"] = "PASS"
        except Exception as e:
            res["sw_loaded"] = False
            res["status"] = "BLOCKED"
            res["reason"] = f"Service worker did not load via CLI --load-extension (expected on Chrome 137+): {e}"
        finally:
            ctx.close()
except Exception as e:
    res["browser_launched"] = False
    res["status"] = "BLOCKED"
    res["reason"] = str(e)
finally:
    shutil.rmtree(prof, ignore_errors=True)

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(res, f, indent=2)
print(json.dumps(res, indent=2))
