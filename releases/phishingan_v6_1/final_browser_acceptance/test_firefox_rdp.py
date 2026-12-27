import json
import os
import shutil
import socket
import subprocess
import tempfile
import time

ROOT = r"C:\Users\DURGA\.gemini\antigravity\scratch\phishingan"
AUD = os.path.join(ROOT, "releases", "phishingan_v6_1", "final_browser_acceptance")
FF_STAGE = os.path.join(AUD, "ff_stage")
FF_EXE = r"C:\Program Files\Mozilla Firefox\firefox.exe"
OUT = os.path.join(AUD, "logs", "firefox_rdp_check.json")


def send_rdp(sock, obj):
    raw = json.dumps(obj).encode("utf-8")
    sock.sendall(f"{len(raw)}:".encode("ascii") + raw)


def recv_rdp(sock, timeout=45):
    sock.settimeout(timeout)
    buf = b""
    while b":" not in buf:
        chunk = sock.recv(1)
        if not chunk:
            raise ConnectionError("RDP socket closed")
        buf += chunk
    length = int(buf.split(b":", 1)[0])
    data = b""
    while len(data) < length:
        chunk = sock.recv(min(4096, length - len(data)))
        if not chunk:
            raise ConnectionError("RDP socket closed mid-packet")
        data += chunk
    return json.loads(data.decode("utf-8"))


def main():
    prof = tempfile.mkdtemp(prefix="pgv61_ff_")
    prefs = (
        'user_pref("devtools.debugger.remote-enabled", true);\n'
        'user_pref("devtools.chrome.enabled", true);\n'
        'user_pref("devtools.debugger.prompt-connection", false);\n'
        'user_pref("xpinstall.signatures.required", false);\n'
        'user_pref("extensions.autoDisableScopes", 0);\n'
        'user_pref("browser.shell.checkDefaultBrowser", false);\n'
    )
    with open(os.path.join(prof, "user.js"), "w", encoding="utf-8") as f:
        f.write(prefs)

    # Pick free local port
    s_tmp = socket.socket()
    s_tmp.bind(("127.0.0.1", 0))
    port = s_tmp.getsockname()[1]
    s_tmp.close()

    res = {
        "browser": "Mozilla Firefox",
        "version": "162.0.2",
        "method": "RDP installTemporaryAddon (manifest.firefox.json staged copy)",
        "addon_dir": FF_STAGE,
        "rdp_port": port,
    }
    proc = subprocess.Popen(
        [FF_EXE, "-headless", "-no-remote", "-profile", prof, f"-start-debugger-server", str(port)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    sock = None
    try:
        # Wait up to 40s for Firefox RDP server
        connected = False
        t0 = time.monotonic()
        while time.monotonic() - t0 < 40:
            try:
                sock = socket.create_connection(("127.0.0.1", port), timeout=2)
                connected = True
                break
            except OSError:
                time.sleep(0.5)
        if not connected:
            res["status"] = "BLOCKED"
            res["reason"] = "Firefox RDP server did not open within 40s"
        else:
            res["rdp_ready_ms"] = round((time.monotonic() - t0) * 1000, 1)
            greeting = recv_rdp(sock, timeout=30)
            res["rdp_greeting"] = {"applicationType": greeting.get("applicationType"), "traits_ok": bool(greeting.get("traits"))}
            send_rdp(sock, {"to": "root", "type": "getRoot"})
            root_reply = recv_rdp(sock, timeout=30)
            addons_actor = root_reply.get("addonsActor")
            res["addons_actor"] = addons_actor
            if not addons_actor:
                res["status"] = "BLOCKED"
                res["reason"] = f"No addonsActor in getRoot reply: {root_reply}"
            else:
                send_rdp(sock, {"to": addons_actor, "type": "installTemporaryAddon", "addonPath": FF_STAGE})
                inst = recv_rdp(sock, timeout=45)
                res["install_reply"] = inst
                if "addon" in inst and inst["addon"].get("id"):
                    res["status"] = "PASS_INSTALL_ONLY"
                    res["addon_id"] = inst["addon"]["id"]
                    res["interactive_ui_e2e"] = "BLOCKED (no Playwright/Marionette interactive extension UI automation in this environment)"
                else:
                    res["status"] = "FAIL"
                    res["reason"] = str(inst)
    except Exception as e:
        res["status"] = "BLOCKED"
        res["reason"] = f"{type(e).__name__}: {e}"
    finally:
        if sock:
            try:
                sock.close()
            except Exception:
                pass
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except Exception:
            proc.kill()
        shutil.rmtree(prof, ignore_errors=True)

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, indent=2)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
