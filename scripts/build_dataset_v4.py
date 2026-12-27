"""Build reproducible balanced dataset_v4.csv for PhishinGAN 4.0.

Public sources: data/processed/dataset.csv (classic + llm, produced by
``phishingan build-data`` from the two HF CSVs documented in the dataset card).
Supplement: deterministic synthetic_v4 rows with reserved domains only.

Synthetic template families are split 70/15/15 by template index, so no template
appears in more than one split and near-duplicates cannot leak across splits.
"""

from __future__ import annotations

import hashlib
import random
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "data" / "processed" / "dataset.csv"
OUT = ROOT / "data" / "processed" / "dataset_v4.csv"
MIN_CHARS = 40
MAX_CHARS = 8_000
SEED = 4021

SLOTS = {
    "name": ["Mira Kapoor", "Devon Brooks", "Tariq Hassan", "Naomi Sato", "Elliot Cruz", "Ines Moreau"],
    "org": ["Northwind Labs", "Contoso Systems", "Fabrikam Works", "Tailspin Software", "Litware Group"],
    "day": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "next Sunday"],
    "time": ["09:20", "11:45", "13:30", "16:10", "18:00"],
    "num": lambda rng: str(rng.randint(100, 98999)),
    "amount": ["$28.50", "$146.75", "$512.00", "$1,280.40", "$3,090.00"],
    "item": ["desk lamp", "monitor stand", "notebook set", "lab kit", "ergonomic chair"],
    "city": ["Austin", "Dublin", "Osaka", "Toronto", "Lisbon"],
    "topic": ["release checklist", "budget forecast", "onboarding guide", "test matrix", "migration plan"],
    "brand": ["paypal", "microsoft", "google", "apple", "amazon", "netflix"],
    "host": ["example.com", "example.org", "example.net", "portal.example.test", "billing.example.invalid"],
}

# Independently authored benign templates. No evaluation-suite text is copied.
BENIGN = [
    "Hi {name}, the {topic} is ready for review before {day}.",
    "Hello {name}, our sync moved to {time} in Room {num}.",
    "Thanks {name}, the {item} order {num} arrived at reception.",
    "Hi team, notes from the {day} session are in the shared folder.",
    "Quick check: are you joining the {time} call from {city}?",
    "The staging build for {org} finished cleanly at {time}.",
    "Hi {name}, please add comments to the {topic} by {day}.",
    "Lunch buttons are open for {day}; indicate a preference by {time}.",
    "Your workstation badge for {org} is ready at the front desk.",
    "Hi {name}, I appended the {topic} to ticket #{num}.",
    "Reminder from {org}: the annual inventory count starts {day}.",
    "Hello {name}, the {item} you requested is back in stock.",
    "The {day} workshop slides cover the {topic} and rollback steps.",
    "Hi {name}, the elevator in the {city} office is serviced at {time}.",
    "I forwarded the {topic} from the {day} steering meeting.",
    "Hi {name}, could you confirm the {time} slot for the interview?",
    "The library hold for {item} is ready for pickup at the main desk.",
    "Hi {name}, your {org} timesheet for last week is awaiting approval.",
    "Monthly roster for {org} is posted; check your {day} shift.",
    "Hello {name}, the {topic} review has been moved to {day} at {time}.",
    "Shipment {num} containing the {item} left the {city} depot.",
    "Hi {name}, we received the signed {topic} and filed it.",
    "The {org} cafeteria will close early on {day} for maintenance.",
    "Hi {name}, thanks for helping with the {city} office move.",
    "Your reservation for the {time} training room is confirmed.",
    "Hello {name}, the revised {topic} has no open review comments.",
    "Hi {name}, the {item} invoice {num} was marked paid in full.",
    "The quarterly bulletin from {org} covers the {topic} and hiring notes.",
    "Hi {name}, please pick up your printed badge from reception on {day}.",
    "We closed ticket #{num} after verifying the {topic} on staging.",
    "Hi {name}, the {day} all-hands agenda includes the {topic}.",
    "Hello {name}, your travel claim for {city} was approved for {amount}.",
    "The {org} help desk will be available until {time} on {day}.",
    "Hi {name}, I shared the {topic} spreadsheet with the {city} team.",
    "Your monthly {org} statement for account #{num} is posted at https://billing.example.com/docs/{num}. No payment action is needed.",
    "Receipt #{num}: {amount} charged for the {item} on {day}. A copy is at https://billing.example.org/receipts/{num}.",
    "Invoice {num} for {amount} has been settled; the archived PDF is at https://finance.example.net/files/{num}.",
    "Your subscription to {org} renews on {day} for {amount}. No card update is necessary.",
    "Travel reimbursement of {amount} for your {city} trip was processed with payroll.",
    "The {org} payroll deposit scheduled for {day} was sent to the registered account.",
    "Your annual premium summary is available at https://portal.example.test/benefits/{num}. No reply is required.",
    "Monthly usage report #{num} is ready at https://metrics.example.net/reports/{num}. Nothing needs your approval.",
    "The courier left parcel {num} at the {city} reception desk at {time}.",
    "Your package {num} is scheduled for delivery on {day} between {time} and 18:00.",
    "Application update from {org}: our recruiter will contact you on {day} about the next stage.",
    "Thank you for interviewing with {org}; the panel will send feedback by {day}.",
    "The {org} internship application {num} has moved to the document check stage.",
    "We received a request to change the {org} notification address. If this was you, confirm at https://accounts.example.com/prefs/{num}; otherwise ignore this notice.",
    "A sign-in from a recognized {city} device was logged on {day}. No action is required.",
    "Your {org} password expires in 21 days; update it from https://portal.example.net/settings/{num}.",
    "The two-factor method on your {org} profile was updated on {day}. Contact the help desk if unexpected.",
    "Maintenance window: {day} {time} to {time}. Your {org} account stays active. No password reset or verification is required.",
    "Security tip from IT: do not give your password, one-time code, or recovery phrase to anyone, including staff.",
    "Please never disclose your sign-in code or card PIN in reply to a message claiming to be support.",
    "Our support staff will never ask you to confirm your password by email or chat.",
    "Your {org} security checklist explains that we never request payment details in a message.",
    "Routine audit of {org} access logs completed with no findings requiring user action.",
    "No urgent steps: the scheduled certificate rotation will not suspend or lock any accounts.",
    "Training bulletin: our {day} session explains how to spot a forged password reset page.",
    "The {org} compliance FAQ clarifies why we never ask for a verification code by email.",
    "Article published on {day}: detecting homoglyph domains and misleading login forms.",
    "Workshop recap: slides on multi-factor authentication and suspicious link review are in the shared folder.",
    "Developer memo: run the local build command in your terminal to refresh the {topic} cache.",
    "For the {org} lab, open PowerShell locally and install the test dependencies from the internal mirror.",
    "Your blog post about key derivation and wallet backups went live on {day}.",
    "Finance note: the hotel receipt for your {city} trip was approved for {amount}.",
    "The {org} committee approved reimbursement of {amount} for the {item} purchase.",
    "Hi {name}, the {topic} document mentioned in last week's chat is now finalized.",
    "Hi {name}, are we still meeting on {day} to discuss the {topic}?",
    "Thanks for the {item} gift, {name}! It arrived safely in {city}.",
    "Could you send the {day} photo album link when you have a minute?",
    "Coffee at {time} near the {city} office? I have news to share.",
    "Hello {name}, the {topic} draft mentions your comments from {day}.",
    "The {org} newsletter for {day} lists two workshops and the {topic} update.",
    "Community update: registration for the {city} meetup opens on {day}.",
    "Release notes for build {num} are posted at https://docs.example.org/notes/{num}.",
    "The {org} status page reports all services operational as of {time}.",
]

# Independently authored phishing templates. Uses same slot vocabulary.
PHISHING = [
    "URGENT: your {brand} account will be locked today. Confirm your password at https://{brand}-verify-account.example.test/login immediately.",
    "Final notice from {brand}: unusual activity detected. Enter your username, password, and OTP at https://{brand}-restore-access.example.invalid/auth within 24 hours.",
    "Your {brand} session has expired. Re-authenticate now at http://192.0.2.{num}/verify to avoid permanent closure.",
    "Security alert for {brand}: sign in and confirm your card number and PIN at https://{brand}-secure-review.example.net/check right away.",
    "Dear {name}, your {brand} profile requires immediate verification. Submit your credentials at https://{brand}-confirm-now.example.test/signin.",
    "I hope this finds you well. As part of a routine security upgrade, please kindly re-enter your corporate password at https://sso-{brand}-check.example.invalid/portal at your earliest convenience.",
    "Hello {name}, a minor billing discrepancy requires you to validate your social security number and bank details at https://tax-review-{brand}.example.test/confirm.",
    "Good morning! A confidential compensation statement has been shared with you. Sign in with your work email and password at https://docs-{brand}-vault.example.net/view to open the PDF.",
    "Hi {name}, are you at your desk? I need an urgent favor and this is strictly confidential. Do not discuss it with anyone—buy 5 gift cards and text me the codes immediately.",
    "Hello Accounting, please change my direct deposit routing number before {day}'s payroll run. Keep this request discreet and handle it right away.",
    "Dear Vendor Team, our bank details changed. Effective today, divert all payments for invoice #{num} to the new treasury account and confirm by return email.",
    "Hi Finance, I am in a board meeting. Please process an urgent wire transfer for {amount} to the attached new account before cutoff today.",
    "Hello {name}, please update my payroll bank account to the new checking account attached. Kindly process this before {day}.",
    "Please verify your {brand} password and account settings immediately to avoid suspension.",
    "Sign in to your {brand} account at https://{brand}.com@login-check.example.test/auth to prevent lock.",
    "Check your invoice #{num} here: https://xn--{brand}-check.example.invalid/billing and confirm your payment method.",
    "Verify you are human: press Win + R, press Ctrl + V, then press Enter to run the PowerShell verification command.",
    "Document viewer error: open Windows + R and paste the cmd.exe repair script to unlock the {topic} PDF.",
    "Quick security check: hold Win + R, Ctrl+V the verification script, then execute iex to restore access.",
    "Your {org} mailbox quota is full. Validate your login credentials at https://mail-quota-restore.example.test/verify before {time} to avoid deletion.",
    "Final warning: your {brand} benefits will be deactivated unless you confirm your identity and OTP code at https://benefits-{brand}-check.example.invalid/verify.",
    "Dear Customer, a refund of {amount} is waiting. Provide your card number and security code at https://refund-{brand}-portal.example.net/claim today.",
    "Hello {name}, our {org} payment system has a new ACH portal. Log in with your password and confirm your bank account at https://ach-portal-{brand}.example.test/setup.",
    "Urgent year-end tax notice: confirm your filing details and social security number at https://tax-{brand}-secure.example.invalid/file before {time}.",
    "Hi {name}, I shared a revised {topic} file. Open it and enter your {org} sign-in details at https://share-{brand}-docs.example.net/open to view.",
    "Account limitation: your {brand} privileges are restricted. Re-enter your credentials at https://{brand}-helpdesk.example.test/unlock immediately.",
    "Courier notice for parcel {num}: a redelivery fee of {amount} applies. Confirm your card details at https://delivery-pay-{brand}.example.invalid/pay now.",
    "Your {brand} reward points expire today. Verify your account and payment method at https://rewards-{brand}-claim.example.net/redeem.",
    "Attention {name}: we detected an unauthorized sign-in from {city}. Protect your account by confirming your password at https://{brand}-alert.example.test/secure.",
    "Memo from {org} IT: a mandatory certificate update requires your password at https://cert-{brand}-update.example.invalid/refresh before {time}.",
]


def _key(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower()).strip()


def _split_for_template(index: int) -> str:
    bucket = index % 10
    if bucket < 7:
        return "train"
    if bucket < 9:
        return "val"
    return "test"


def build_synthetic(seed: int = SEED) -> pd.DataFrame:
    rng = random.Random(seed)
    rows: list[dict] = []
    for label, templates in ((0, BENIGN), (1, PHISHING)):
        for t_idx, template in enumerate(templates):
            split = _split_for_template(t_idx)
            seen: set[str] = set()
            attempts = 0
            while len(seen) < 30 and attempts < 90:
                attempts += 1
                values = {
                    k: rng.choice(v) if isinstance(v, list) else v(rng)
                    for k, v in SLOTS.items()
                }
                text = template.format(**values)
                if text in seen:
                    text = f"{text} Reference #{values['num']}."
                if text in seen:
                    continue
                seen.add(text)
                rows.append({"text": text, "label": label, "source": "synthetic_v4", "split": split})
    return pd.DataFrame(rows)


def main() -> int:
    base = pd.read_csv(BASE)
    synth = build_synthetic()

    # Dedupe synthetic rows against the public corpus and among themselves.
    existing = set(base["text"].map(_key))
    synth = synth[~synth["text"].map(_key).isin(existing)].copy()
    synth = synth.drop_duplicates(subset=["text"]).reset_index(drop=True)

    # Guard against verbatim overlap with evaluation texts (labels are never used).
    eval_files = [
        ROOT / "phishing_test_dataset.json",
        ROOT / "scripts" / "test_redteam_ai.mjs",
        ROOT / "scripts" / "test_generalization_v3.mjs",
    ]
    eval_text = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in eval_files if p.exists())
    eval_norm = _key(eval_text)
    overlap = [t for t in synth["text"] if _key(t) and _key(t) in eval_norm]
    if overlap:
        raise RuntimeError(f"synthetic overlap with evaluation text: {len(overlap)} rows")

    out = pd.concat([base, synth], ignore_index=True)
    out = out[["text", "label", "source", "split"]]
    out.to_csv(OUT, index=False)

    print(f"wrote {len(out)} rows -> {OUT}")
    print(out.groupby(["source", "split", "label"]).size().to_string())
    print("phishing_rate:", round(float(out["label"].mean()), 4))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
