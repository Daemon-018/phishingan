# PhishinGAN 6.1 Release Notes

This release turns PhishinGAN into a calmer, more reliable everyday phishing guard. Instead of piling on brittle keyword lists or hardcoding safe phrases, we tracked down why legitimate messages kept triggering warnings and fixed those problems at the source.

## What actually caused the old false alarms

When we dug into the scoring math on short, normal emails, two issues jumped right out:

1. **Per-word rate features blew up on brief notes.** A single polite opener like *"I hope this email finds you well"* or a single word like *"bank"* in a six-word statement gets divided by a tiny word count. On the old model, those two features (`lex_ai_phrases_rate` and `lex_authority_rate`) pushed the log-odds by roughly **+7.3** and **+6.0** all on their own.
2. **Everyday conversations barely existed in training.** Stock greetings showed up almost exclusively in phishing templates (`31` phishing vs `0` benign for *"hope this finds you well"*), and `"iban"` appeared **182 times** in phishing samples versus just **19** in benign mail.

Adding balanced, leak-free synthetic examples across personal notes, polite work emails, passive bank statements (without relying on *"no action required"*), and unchanged IBAN references pulled those runaway weights back down to near zero (`-0.034` / `+0.008` in V6–V6.1) while keeping business-email-compromise recall strong.

## Other real bugs fixed along the way

- **The `"unchanged"` regex bug:** Our payment-change pattern didn't start with a word boundary (`\b`), so the word `"unchanged"` accidentally matched `"changed"` inside *"unchanged IBAN"*. Adding proper word boundaries stopped that false alarm immediately.
- **Python vs. JavaScript `@` mismatch:** The two remaining parity gaps across 2,200 test cases came from URLs with an `@` inside a query parameter (like `?e=user@domain.com`). The older Python helper flagged `@` anywhere in the URL, while the extension only flagged `@` inside the authority section. Aligning Python training with the authority-only check brought 2,500-case parity to **100.000%** (`0` mismatches over `0.02`, max diff `0.001056`).
- **Hard-to-spot URL tricks:** Added detection for octal, hex, decimal, shorthand, and mixed-radix IPv4 hosts (`0177.0.0.1`, `127.1`, `0x7f.0.0.1`), hyphenated shortener lookalikes (`bitly-verify.*`), dangerous URI schemes (`javascript:`, `vbscript:`, `data:text/html`), executable `ftp://` downloads, and `#fragment` brand lures. Canonical local-dev hosts (`localhost`, `127.0.0.1`, `[::1]`) no longer get flagged as suspicious.
- **Dynamic SPA login pages:** Single-page apps that inject a password field after `pushState`, `hashchange`, or flipping an input's `type` attribute to `"password"` are now picked up by a lightweight debounced `MutationObserver`.
- **Faster extension UI:** Caching parsed URL checks and reading dashboard data directly from `chrome.storage.local` dropped 500-link page scans from ~681 ms down to **~12 ms median** and 50-row dashboard reloads from ~1,578 ms down to **~297 ms median** on a dual-core Celeron N4500.
- **Built-in local dashboard & feedback queue:** Users can review local scan stats, filter and search recent history (paginated 25 rows per page), and save false-positive or missed-threat notes locally without auto-whitelisting domains or sending anything off the device.

## Honest remaining limits

- **Auto-scan toggle race:** In our automated Edge torture test (`19/20`), flipping `#auto-scan` off in the popup left `autoScan` returning `true` for the next immediate page load within 300 ms. That needs a quick follow-up fix and retest.
- **Branded Chrome & Firefox UI checks:** Chrome 137+ blocks CLI `--load-extension`, so automated Chrome E2E is blocked (manual `chrome://extensions` Developer Mode loading works). Firefox `162.0.2` installed the temporary addon cleanly via RDP, but interactive UI E2E wasn't automated in this environment.
- **Legacy ambiguous URLs:** Three reserved-domain/doc-IP cases (`U46`, `U47`, `U53`) still alert conservatively instead of introducing domain-specific allowlists.
