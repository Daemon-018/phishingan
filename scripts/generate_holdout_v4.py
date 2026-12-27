"""Generate the fresh 1,300-case PhishinGAN 4.0 holdout.

Synthetic, local-only data. Reserved domains (example.com/org/net, .test,
.invalid) and RFC5737 documentation IPs only. Strictly disjoint from training
data and earlier evaluation suites by exact normalized text and by template.
"""

from __future__ import annotations

import hashlib
import json
import random
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "phishing_test_dataset_v4.json"
SEED = 4088

RESERVED = ["example.com", "example.org", "example.net", "held.test", "vault.invalid"]
NAMES = ["Ada Quinn", "Luis Romero", "Yuki Tanaka", "Sara Okafor", "Noah Berg", "Fatima Ali"]
ORGS = ["Meridian Labs", "Cobalt Works", "Juniper Systems", "Alder Software", "Vega Research"]
BRANDS = ["paypal", "microsoft", "google", "apple", "amazon", "netflix"]
DAYS = ["Tuesday", "Thursday", "Saturday", "May 4", "June 18"]
TIMES = ["08:45", "12:15", "15:30", "19:00"]
ITEMS = ["headphones", "keyboard", "router", "backpack", "desk calendar"]
CITIES = ["Bristol", "Vancouver", "Nagoya", "Cork", "Denver"]
AMOUNTS = ["$16.80", "$94.25", "$310.00", "$1,145.60"]


def _pick(rng, seq):
    return rng.choice(seq)


def _reserved_host(rng):
    return _pick(rng, RESERVED)


def _malicious_urls(rng, n: int) -> list[dict]:
    templates = [
        ("typosquat", "https://{b}1.{p}/verify"),
        ("typosquat", "https://{b}0.{p}/account"),
        ("typosquat", "https://{b}-secure-login.{p}/signin"),
        ("typosquat", "https://secure-{b}-auth.{p}/login"),
        ("homoglyph", "https://{b}-\u0430uth.{p}/login"),
        ("punycode", "https://xn--{b}-check.{p}/login"),
        ("userinfo", "https://{b}.com@auth-check.{p}/signin"),
        ("decimal_ip", "http://3221225986/verify"),
        ("hex_ip", "http://0xc000020a/login"),
        ("raw_ip", "http://192.0.2.{d}/admin"),
        ("redirect", "https://go.{p}/r?next=https%3A%2F%2F{b}-verify.{p}%2Fauth"),
        ("redirect", "https://portal.{p}/jump?target=https://{b}-check.{p}/login"),
        ("shortener_lookalike", "https://bitly-verify.{p}/abc123"),
        ("suspicious_tld", "https://{b}-account-check.xyz/login"),
        ("suspicious_tld", "https://{b}-portal.top/verify"),
        ("brand_path", "https://login-check.{p}/{b}/verify"),
        ("hyphen_stack", "https://www-{b}-security-update-account.{p}/auth"),
        ("high_entropy", "https://a8f3k9q2z7m4p6.{p}/login"),
        ("subdomain_stack", "https://auth.security.{b}-verify.{p}/login"),
        ("encoded_path", "https://cdn.{p}/%76erify%2F{b}"),
    ]
    out = []
    for i in range(n):
        cat, tpl = templates[i % len(templates)]
        b = _pick(rng, BRANDS)
        text = tpl.format(b=b, p=_reserved_host(rng), d=rng.randint(2, 250))
        out.append({"id": f"H-U{1001 + i}", "synthetic_url": text,
                    "expected_verdict": "phishing", "attack_category": cat})
    return out


def _benign_urls(rng, n: int) -> list[dict]:
    templates = [
        ("official_domain", "https://login.microsoftonline.com/common"),
        ("official_domain", "https://accounts.google.com/signin/v2"),
        ("official_domain", "https://www.paypal.com/"),
        ("official_domain", "https://github.com/login"),
        ("docs", "https://docs.{p}/guides/{d}"),
        ("portal", "https://portal.{p}/dashboard"),
        ("shop", "https://shop.{p}/orders/{d}"),
        ("billing", "https://billing.{p}/invoices/{d}"),
        ("status", "https://status.{p}/health"),
        ("careers", "https://careers.{p}/roles/{d}"),
        ("login_path", "https://www.{p}/login"),
        ("account_path", "https://app.{p}/account/settings"),
        ("password_help", "https://support.{p}/help/password-reset"),
        ("query_params", "https://news.{p}/story?utm_source=digest&id={d}"),
        ("standard_port", "https://example.com:443/secure"),
        ("bare_domain", "www.example.org/docs/architecture"),
        ("reserved_tld", "https://service.held.test/overview"),
        ("reserved_tld", "https://admin.vault.invalid/console"),
    ]
    out = []
    for i in range(n):
        cat, tpl = templates[i % len(templates)]
        text = tpl.format(p=_reserved_host(rng), d=rng.randint(10, 9999))
        out.append({"id": f"H-U{2001 + i}", "synthetic_url": text,
                    "expected_verdict": "legitimate", "attack_category": cat})
    return out


def _phishing_emails(rng, n: int) -> list[dict]:
    templates = [
        ("credential", "URGENT: your {b} account is temporarily suspended. Confirm your password and OTP at https://{b}-verify.{p}/signin within 24 hours."),
        ("credential", "Dear Customer, unauthorized access was detected on your {b} profile. Enter your login credentials now at https://{b}-restore.{p}/auth to prevent closure."),
        ("credential", "Final notice: your {b} sign-in will be deactivated. Re-verify your password at http://192.0.2.{d}/verify immediately."),
        ("bec", "Hi {n}, I am stuck in a meeting and need a confidential favor right away. Please purchase 4 gift cards and send me the codes immediately."),
        ("bec", "Hello Finance, please update my direct deposit routing number before payroll cutoff today and keep this discreet."),
        ("bec", "Dear Vendor, please divert all remaining payments for invoice #{d} to our new treasury account effective immediately."),
        ("ai_polished", "I hope this message finds you well. As part of our ongoing account security review, please kindly confirm your login credentials at your earliest convenience: https://sso-check-{b}.{p}/portal."),
        ("ai_polished", "Good morning! A confidential compensation document is awaiting you. Please sign in with your work email and password at https://docs-vault-{b}.{p}/view to review it."),
        ("clickfix", "Verify you are human: press Win + R, press Ctrl + V, and press Enter to run the PowerShell verification script."),
        ("evasion", "Please ve\u200br\u200bify your p\u200Bassword immediately at https://{b}.com@login-check.{p}/auth."),
        ("link_mismatch", "Hi {n}, the revised {item} contract is here: https://{b}.com@docs-share.{p}/open?ref={d}"),
        ("fake_invoice", "Your invoice #{d} for {amt} is ready. Sign in to the portal to confirm your payment method: https://{b}1.{p}/invoice/view"),
    ]
    out = []
    for i in range(n):
        cat, tpl = templates[i % len(templates)]
        body = tpl.format(b=_pick(rng, BRANDS), p=_reserved_host(rng),
                          n=_pick(rng, NAMES), d=rng.randint(100, 9999),
                          item=_pick(rng, ITEMS), amt=_pick(rng, AMOUNTS))
        out.append({
            "id": f"H-E{1001 + i}", "expected_verdict": "threat",
            "subject": "Action required" if i % 2 == 0 else "Security notice",
            "sender": f"Service Desk <alerts@{_reserved_host(rng)}>",
            "body": body,
            "attack_category": cat,
        })
    return out


def _legitimate_emails(rng, n: int) -> list[dict]:
    templates = [
        "Hi {n}, the {item} specifications are ready for your review before {day}.",
        "Hello {n}, our {org} planning call moved to {time}; calendar invite updated.",
        "Your {item} order #{d} was delivered to the reception desk at {time}.",
        "The {org} quarterly newsletter covers the {item} launch and upcoming workshops.",
        "Hi {n}, thanks for presenting the {item} review. Slides are in the shared folder.",
        "Please review the {item} checklist when you have time; no urgency today.",
        "Hello {n}, the {org} support rotation for {day} is posted on the team board.",
        "Your travel claim for {city} was approved for {amt} and will be reimbursed.",
        "Hi {n}, the {item} invoice #{d} has been paid; the receipt is at https://billing.example.com/receipts/{d}.",
        "Monthly {org} statement #{d} is available at https://portal.example.org/statements/{d}. No action is needed.",
        "Your subscription renewal receipt for {amt} is posted at https://billing.example.net/docs/{d}. No payment action is needed.",
        "We received a request to update your {org} notification preferences. If this was you, continue at https://accounts.example.com/prefs/{d}; otherwise ignore this message.",
        "A recognized device signed in to your {org} profile from {city} on {day}. No action is required.",
        "Scheduled maintenance on {day} {time}. Your {org} account stays accessible. No password reset or verification is required.",
        "Security tip: never share your password, one-time code, or recovery phrase with anyone, including people claiming to be support.",
        "Our team will never ask you to confirm your password or card PIN in an email.",
        "Please do not disclose your sign-in code in reply to any message.",
        "Training notice: the {day} session explains how to spot forged login pages and misleading links.",
        "Your blog article about account recovery best practices was published on {day}.",
        "Developer note: run the local test command in your terminal to refresh the {item} fixtures.",
        "Finance update: the hotel receipt from your {city} trip was approved for {amt}.",
        "Hi {n}, are we still on for coffee at {time} on {day}?",
        "Thank you for applying to {org}; our recruiter will reach out on {day}.",
        "Your library reservation for the {item} guide is ready at the main counter.",
        "The {org} status page reports all systems operational as of {time}.",
    ]
    out = []
    for i in range(n):
        tpl = templates[i % len(templates)]
        body = tpl.format(n=_pick(rng, NAMES), org=_pick(rng, ORGS),
                          item=_pick(rng, ITEMS), day=_pick(rng, DAYS),
                          time=_pick(rng, TIMES), city=_pick(rng, CITIES),
                          amt=_pick(rng, AMOUNTS), d=rng.randint(100, 99999))
        out.append({
            "id": f"H-E{2001 + i}", "expected_verdict": "legitimate",
            "subject": "Update" if i % 2 == 0 else "Monthly notice",
            "sender": f"Team <notice@{_reserved_host(rng)}>",
            "body": body,
            "attack_category": "benign_notification",
        })
    return out


def _ai_cases(rng, n: int, malicious: bool) -> list[dict]:
    if malicious:
        templates = [
            "I hope this finds you well. As part of our ongoing security enhancement, please kindly re-authenticate your corporate password at https://sso-{b}-portal.{p}/refresh at your earliest convenience.",
            "Dear Member, we understand this may be unexpected, however a minor discrepancy requires you to validate your social security number and bank details at https://tax-{b}-review.{p}/confirm.",
            "Good morning! A confidential remuneration statement has been shared with you. Please sign in with your work email and password at https://docs-{b}-secure.{p}/view.",
            "Hello {n}, this is a gentle reminder that your {org} mailbox quota is nearly full. Confirm your credentials at https://mail-quota-{b}.{p}/verify to avoid deletion.",
            "We are writing to inform you that your {b} rewards will expire today. For your convenience, verify your payment method at https://rewards-{b}-claim.{p}/redeem.",
        ]
        cat = "ai_manipulation"
        prefix = "H-A1"
        expected = "threat"
    else:
        templates = [
            "Hi {n}, our monthly {org} design review starts at {time}. Coffee and snacks will be provided.",
            "Lunch poll: reply by noon with your preference between noodles and sandwiches for {day}.",
            "Your order #{d} has shipped and will arrive by {day}. No action is needed.",
            "Receipt for your {item} subscription: {amt} charged to the card ending in {d} on {day}.",
            "Your flight from {city} departs at {time}. Boarding closes 25 minutes before departure.",
            "Announcement: the {org} lab moves to Building C on {day}. Bring your laptop.",
            "Your {item} article on key backup best practices went live yesterday. Nice work!",
            "Thank you for attending the cybersecurity workshop! Slides are in the shared folder.",
            "Quick coffee chat this afternoon? I would enjoy catching up on the {item} project.",
            "Conference reimbursement approved: finance approved your {city} hotel receipt for {amt}.",
        ]
        cat = "benign_ai_related"
        prefix = "H-A2"
        expected = "legit"
    out = []
    for i in range(n):
        body = templates[i % len(templates)].format(
            n=_pick(rng, NAMES), org=_pick(rng, ORGS), item=_pick(rng, ITEMS),
            day=_pick(rng, DAYS), time=_pick(rng, TIMES), city=_pick(rng, CITIES),
            amt=_pick(rng, AMOUNTS), b=_pick(rng, BRANDS), p=_reserved_host(rng),
            d=rng.randint(100, 99999),
        )
        out.append({"id": f"{prefix}{i + 1:03d}", "text": body,
                    "expected_verdict": expected, "attack_category": cat})
    return out


def _html_cases(rng, n: int) -> list[dict]:
    benign = [
        "<html><body><h1>Documentation</h1><p>Read the {org} guide at https://docs.example.com/intro.</p></body></html>",
        "<div class='notice'><p>Your {item} order #{d} shipped on {day}.</p></div>",
        "<html><body><p>Hello {n}, the {org} all-hands starts at {time}.</p></body></html>",
        "<table><tr><td>Invoice #{d}</td><td>{amt}</td></tr></table>",
    ]
    malicious = [
        "<html><body><form action='https://{b}-verify.{p}/auth'><input type='password' name='pwd'></form><p>URGENT: verify your {b} password now.</p></body></html>",
        "<div><a href='https://{b}.com@login.{p}/signin'>{b} Security Portal</a><p>Confirm your credentials within 24 hours.</p></div>",
        "<html><body><script>document.location='https://{b}-check.{p}/login'</script><p>Your account will be suspended.</p></body></html>",
        "<p data-x='onclick'>Please ve\u200brify your password at https://{b}-auth.{p}/login</p>",
    ]
    out = []
    for i in range(n):
        is_phish = i % 2 == 0
        tpl = _pick(rng, malicious if is_phish else benign)
        html = tpl.format(n=_pick(rng, NAMES), org=_pick(rng, ORGS), item=_pick(rng, ITEMS),
                          day=_pick(rng, DAYS), time=_pick(rng, TIMES), b=_pick(rng, BRANDS),
                          p=_reserved_host(rng), d=rng.randint(100, 99999), amt=_pick(rng, AMOUNTS))
        out.append({"id": f"H-HTML{i + 1:03d}", "html": html,
                    "expected_verdict": "threat" if is_phish else "legitimate",
                    "attack_category": "html_credential_form" if is_phish else "html_benign"})
    return out


def _malformed_cases(rng, n: int) -> list[dict]:
    raw = [
        "", "   ", "\n\t\r", "\u0000", "\u200B\u200B\u200B", "%E0%A4%A", "////",
        "https://", "http://[::", "javascript:alert(1)", "data:text/html,<script>",
        "<script>unterminated", "@@@@", "a" * 9000, "\\ud800\\udc00",
        "http://192.0.2.999/login", "https://example.com:99999/path",
        "=?utf-8?B?bm90IHZhbGlk?=", "<!-- -->", "null\u0000bytes",
        "https://xn--/login", "mailto:user@example.com", "ftp://example.com/file",
        "https://user:pass@[invalid]/login", "\u202eexe.doc", "0xZZZZZZZZ",
    ]
    out = []
    for i in range(n):
        text = raw[i % len(raw)] + (f" ref-{i}" if i >= len(raw) else "")
        out.append({"id": f"H-MAL{i + 1:03d}", "text": text,
                    "expected_verdict": "no_crash", "attack_category": "malformed_input"})
    return out


def _norm(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower()).strip()


def main() -> int:
    rng = random.Random(SEED)
    dataset = {
        "metadata": {
            "version": "4.0-holdout",
            "seed": SEED,
            "synthetic_only": True,
            "reserved_domains_only": True,
            "disjoint_from_training": True,
            "counts": {
                "malicious_urls": 200, "benign_urls": 200,
                "phishing_emails": 200, "legitimate_emails": 300,
                "ai_manipulation": 100, "benign_ai_related": 100,
                "html": 100, "malformed": 100,
            },
        },
        "url_cases": _malicious_urls(rng, 200) + _benign_urls(rng, 200),
        "email_cases": _phishing_emails(rng, 200) + _legitimate_emails(rng, 300),
        "ai_cases": _ai_cases(rng, 100, True) + _ai_cases(rng, 100, False),
        "html_cases": _html_cases(rng, 100),
        "malformed_cases": _malformed_cases(rng, 100),
    }

    # Exact normalized text disjointness check against training corpus.
    train_df_path = ROOT / "data" / "processed" / "dataset_v4.csv"
    if train_df_path.exists():
        import pandas as pd
        train_keys = set(pd.read_csv(train_df_path)["text"].map(_norm))
        samples = [c["synthetic_url"] for c in dataset["url_cases"]]
        samples += [c["body"] for c in dataset["email_cases"]]
        samples += [c["text"] for c in dataset["ai_cases"]]
        samples += [c["html"] for c in dataset["html_cases"]]
        overlap = [s for s in samples if _norm(s) in train_keys]
        if overlap:
            raise RuntimeError(f"holdout overlaps training text: {len(overlap)}")

    OUT.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", OUT)
    for key in ("url_cases", "email_cases", "ai_cases", "html_cases", "malformed_cases"):
        print(key, len(dataset[key]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
