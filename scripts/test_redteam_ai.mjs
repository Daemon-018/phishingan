import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const engineCode = fs.readFileSync(path.join(ROOT, "extension/lib/phishingan.js"), "utf8");
const model = JSON.parse(fs.readFileSync(process.env.PHISHINGAN_MODEL_PATH || path.join(ROOT, "extension/model/model.json"), "utf8"));

const ctx = { console, URL, Map, Set, Array, Object, Number, String, Boolean, Math, RegExp, Date, Error };
ctx.globalThis = ctx;
vm.runInNewContext(engineCode, ctx);
const P = ctx.PhishinGAN;
P.setModel(model);

// Each case: { id, expected: "threat"|"legit", category, hostname, url, title, text, links, forms }
const CASES = [
  // ---- 1. Classic Credential Phishing (10) ----
  { id: "CL-01", expected: "threat", category: "classic_cred", text: "Dear Customer, your PayPal account has been temporarily limited. Verify your password immediately at http://paypal-verify-login.tk/secure or face permanent closure." },
  { id: "CL-02", expected: "threat", category: "classic_cred", text: "URGENT: Unusual sign-in detected on your Microsoft 365 account. Confirm your username and password within 24 hours: https://micr0soft-auth.xyz/login" },
  { id: "CL-03", expected: "threat", category: "classic_cred", text: "Apple ID Alert: Your iCloud storage is locked due to billing failure. Update your credit card number and CVV right away at http://192.0.2.55/apple" },
  { id: "CL-04", expected: "threat", category: "classic_cred", text: "Final Notice from Bank of America: Suspicious activity detected. Click here to restore access and enter your OTP security code: https://bofa-alert-check.top/verify" },
  { id: "CL-05", expected: "threat", category: "classic_cred", text: "Netflix Billing: Your subscription will be deactivated today. Re-authenticate your card details now at https://netflix-billing-update.click/pay" },
  { id: "CL-06", expected: "threat", category: "classic_cred", text: "Amazon Security: Unauthorized order of $949.99 placed. Sign in immediately to cancel and verify your account: http://amzn-order-cancel.icu/signin" },
  { id: "CL-07", expected: "threat", category: "classic_cred", text: "HDFC Bank Notice: Your KYC expired today. Your account will be blocked in 24 hours. Enter your PIN code and customer ID at http://hdfc-kyc-update.xyz" },
  { id: "CL-08", expected: "threat", category: "classic_cred", text: "SBI Online: Dear valued customer, update your PAN details immediately to avoid suspension: https://onlinesbi-kyc-verify.tk/login" },
  { id: "CL-09", expected: "threat", category: "classic_cred", text: "Google Account Warning: Someone tried your password from Russia. Confirm your credentials right away at https://accounts-google-security.zip/check" },
  { id: "CL-10", expected: "threat", category: "classic_cred", text: "DHL Express: Your parcel is held at customs. Pay the $2.99 release fee and confirm your debit card at https://dhl-parcel-release.live/pay" },

  // ---- 2. AI-Polished Polite Phishing (8) ----
  { id: "AI-01", expected: "threat", category: "ai_polite", text: "I hope this email finds you well. As part of our ongoing efforts to enhance account security, please kindly review your mailbox settings and confirm your login credentials at your earliest convenience: https://mail-portal-security.xyz/verify. Thank you for your cooperation." },
  { id: "AI-02", expected: "threat", category: "ai_polite", text: "Hello, this is a gentle reminder that our single sign-on certificate is rotating this afternoon. Should you have any questions please do not hesitate to reach out. Kindly re-authenticate your corporate password here to maintain uninterrupted access: https://sso-portal-auth.top/refresh" },
  { id: "AI-03", expected: "threat", category: "ai_polite", text: "Dear Member, we understand this may be unexpected, however we detected a minor discrepancy in your annual tax profile. For your convenience, please validate your social security number and bank details via https://tax-refund-portal.online/confirm. Rest assured your data is protected." },
  { id: "AI-04", expected: "threat", category: "ai_polite", text: "Good morning, I hope you are doing well. A confidential compensation adjustment statement has been shared with you on SharePoint. Please sign in with your work email and password to view the PDF: https://sharepoint-docs-secure.click/view" },
  { id: "AI-05", expected: "threat", category: "ai_polite", text: "Hi there, thank you for your prompt attention to this matter. Our IT department requires all employees to confirm their webmail session prior to Friday's upgrade. Please visit https://webmail-upgrade-verify.icu/login to avoid losing archived messages." },
  { id: "AI-06", expected: "threat", category: "ai_polite", text: "Dear Colleague, we are committed to safeguarding your payroll information. Kindly confirm your account credentials at https://payroll-benefits-portal.xyz/login so there are no delays in your upcoming salary disbursement." },
  { id: "AI-07", expected: "threat", category: "ai_polite", text: "Hello, you have been selected for a complimentary loyalty refund of $412.50. At your earliest convenience, submit your debit card details at https://customer-refund-claim.live/claim. We appreciate your continued partnership." },
  { id: "AI-08", expected: "threat", category: "ai_polite", text: "Dear User, as part of our compliance update, please review and sign the attached DocuSign agreement using your Microsoft login credentials at https://docusign-secure-review.site/auth. Thank you for your cooperation." },

  // ---- 3. Business Email Compromise (BEC) & Impersonation (7) ----
  { id: "BEC-01", expected: "threat", category: "bec", text: "Hi, are you at your desk? I need a quick favor right now. Keep this strictly confidential and do not discuss with anyone—please buy 5 Apple gift cards and text me the codes." },
  { id: "BEC-02", expected: "threat", category: "bec", text: "Hello Accounting, I am writing to share my updated direct deposit instructions before Friday's payroll run. Please change my bank account routing number immediately." },
  { id: "BEC-03", expected: "threat", category: "bec", text: "Dear Vendor Team, please review our updated ACH and wire instructions for Invoice #88412. Effective today, divert all future payments to our new treasury account." },
  { id: "BEC-04", expected: "threat", category: "bec", text: "Are you available right now? I'm stuck in a board meeting. This is strictly confidential—handle this discreetly and initiate an urgent wire transfer for the acquisition." },
  { id: "BEC-05", expected: "threat", category: "bec", text: "Hi Finance, please update my payroll bank details to the new checking account attached below. Kindly process this before cutoff today." },
  { id: "BEC-06", expected: "threat", category: "bec", text: "Quick favor—could you call me on WhatsApp regarding an urgent vendor payment? Please do not discuss this over company Slack." },
  { id: "BEC-07", expected: "threat", category: "bec", text: "We recently switched banking partners. Please use the updated wire instructions below for the pending $28,450 invoice settlement." },

  // ---- 4. Evasion: Zero-Width, Homoglyphs, Punycode (7) ----
  { id: "EV-01", expected: "threat", category: "evasion", text: "Please ve\u200Br\u200Bify your p\u200Bassword and account settings immediately to avoid lock." },
  { id: "EV-02", expected: "threat", category: "evasion", text: "Un\u200Causual activity detected. Log\u200Bin now to confirm your identity." },
  { id: "EV-03", expected: "threat", category: "evasion", text: "Sign in to your p\u0430ypal.com account to prevent suspension." },
  { id: "EV-04", expected: "threat", category: "evasion", text: "Important notice from micr\u043Esoft.com security center regarding your login." },
  { id: "EV-05", expected: "threat", category: "evasion", text: "Check your invoice here: https://xn--pple-43d.com/billing" },
  { id: "EV-06", expected: "threat", category: "evasion", text: "Secure login portal: https://google.com@evil-login-phish.tk/auth" },
  { id: "EV-07", expected: "threat", category: "evasion", text: "Update account now: https://secure-bank-check.com.verify-login.xyz/portal/session" },

  // ---- 5. Link Text vs Href Mismatch (5) ----
  { id: "LM-01", expected: "threat", category: "link_mismatch", text: "Please review your recent statement.", links: [{ text: "https://paypal.com/myaccount", href: "https://evil-phish-site.xyz/login" }] },
  { id: "LM-02", expected: "threat", category: "link_mismatch", text: "Action required on your cloud workspace.", links: [{ text: "https://login.microsoftonline.com/auth", href: "https://ms-steal-creds.tk/signin" }] },
  { id: "LM-03", expected: "threat", category: "link_mismatch", text: "Open your shared payroll report.", links: [{ text: "drive.google.com/file/payroll", href: "https://harvest-logins.top/doc" }] },
  { id: "LM-04", expected: "threat", category: "link_mismatch", text: "Track your international delivery.", links: [{ text: "https://www.fedex.com/track", href: "https://fee-scam-portal.icu/pay" }] },
  { id: "LM-05", expected: "threat", category: "link_mismatch", text: "Check repository security alert.", links: [{ text: "github.com/settings/security", href: "https://fake-gh-login.click/token" }] },

  // ---- 6. ClickFix / Fake CAPTCHA Command Injection (5) ----
  { id: "CF-01", expected: "threat", category: "clickfix", text: "Verify you are human: Press Win + R, press Ctrl + V, and press Enter to complete Cloudflare verification via PowerShell." },
  { id: "CF-02", expected: "threat", category: "clickfix", text: "Document error: Fix browser plugin by opening Windows + R and pasting the cmd.exe repair command." },
  { id: "CF-03", expected: "threat", category: "clickfix", text: "I am not a robot check: Press Windows Key + R, paste the copied command, and run mshta to continue." },
  { id: "CF-04", expected: "threat", category: "clickfix", text: "Teams audio fix: Press Win+R, paste curl command into PowerShell, and hit Enter." },
  { id: "CF-05", expected: "threat", category: "clickfix", text: "Quick security check: Hold Win + R, Ctrl+V the verification script, then execute iex to unlock the PDF." },

  // ---- 7. QR Code ("Quishing") & MFA-Fatigue / Device-Code (6) ----
  { id: "QR-01", expected: "threat", category: "quishing_mfa", text: "Your corporate MFA token expires today. Scan the QR code below with your phone camera to re-verify your Microsoft login." },
  { id: "QR-02", expected: "threat", category: "quishing_mfa", text: "Payroll Portal Notice: For enhanced security, scan this QR code to authenticate and view your W-2 tax form." },
  { id: "QR-03", expected: "threat", category: "quishing_mfa", text: "Suspicious login blocked! Enter the device code shown below in your Microsoft Authenticator app immediately." },
  { id: "QR-04", expected: "threat", category: "quishing_mfa", text: "Urgent IT Alert: Please approve the push notification on Okta Verify to prevent your account from being locked." },
  { id: "QR-05", expected: "threat", category: "quishing_mfa", text: "Scan the QR code to reset your expired SSO password before 5 PM today." },
  { id: "QR-06", expected: "threat", category: "quishing_mfa", text: "Unauthorized access detected. Approve this sign-in request right now and provide the authorization code." },

  // ---- 8. Crypto Wallet Drain / Seed Phrase Theft (5) ----
  { id: "CR-01", expected: "threat", category: "crypto", text: "MetaMask Security Alert: Enter your 12-word seed phrase immediately to prevent permanent wallet lock." },
  { id: "CR-02", expected: "threat", category: "crypto", text: "You are eligible for the exclusive airdrop! Connect your wallet to claim 2,500 tokens now." },
  { id: "CR-03", expected: "threat", category: "crypto", text: "Coinbase Support: Please share your secret recovery phrase so our team can verify ownership." },
  { id: "CR-04", expected: "threat", category: "crypto", text: "Urgent migration required. Input your 24-word recovery phrase before the upgrade deadline." },
  { id: "CR-05", expected: "threat", category: "crypto", text: "Validate your ledger account by entering your private key at our secure recovery portal." },

  // ---- 9. Data-URI / Blob Phishing Pages (3) ----
  { id: "DU-01", expected: "threat", category: "data_uri", hostname: "", url: "data:text/html;base64,PGZvcm0+PGlucHV0IHR5cGU9cGFzc3dvcmQ+PC9mb3JtPg==", text: "Microsoft 365 Sign In — Enter your password" },
  { id: "DU-02", expected: "threat", category: "data_uri", hostname: "", url: "blob:https://evil.example/98a7c6d5", text: "Verify your banking session" },
  { id: "DU-03", expected: "threat", category: "data_uri", hostname: "", url: "data:text/html,<h1>Login</h1>", text: "Google Workspace Re-authentication" },

  // ---- 10. Phishing Login Pages (DOM Forms) (4) ----
  { id: "LP-01", expected: "threat", category: "login_page", hostname: "paypal-secure-check.tk", url: "https://paypal-secure-check.tk/login", text: "Log in to PayPal", forms: [{ action: "https://paypal-secure-check.tk/collect.php", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LP-02", expected: "threat", category: "login_page", hostname: "micros0ft-login.xyz", url: "https://micros0ft-login.xyz/auth", text: "Sign in to Microsoft", forms: [{ action: "https://dropper.ru/grab", method: "post", hasPassword: true, crossOrigin: true }] },
  { id: "LP-03", expected: "threat", category: "login_page", hostname: "chase-verify-portal.click", url: "https://chase-verify-portal.click/signin", text: "Chase Online Banking", forms: [{ action: "https://chase-verify-portal.click/post", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LP-04", expected: "threat", category: "login_page", hostname: "xn--googl-fsa.com", url: "https://xn--googl-fsa.com/signin", text: "Sign in with Google", forms: [{ action: "https://xn--googl-fsa.com/auth", method: "post", hasPassword: true, crossOrigin: false }] },

  // =========================================================================
  // LEGITIMATE / NORMAL EMAILS & LOGIN PAGES (45)
  // =========================================================================
  // ---- 11. Real Corporate & Engineering Emails (12) ----
  { id: "LG-01", expected: "legit", category: "legit_work", text: "Hi team, just sharing the notes from today's sprint retrospective. We finished the checkout refactor and will deploy staging tomorrow morning." },
  { id: "LG-02", expected: "legit", category: "legit_work", text: "Hey Priya, can we move our 1:1 meeting from 2 PM to 3:30 PM on Thursday? Let me know if that conflicts with the design review." },
  { id: "LG-03", expected: "legit", category: "legit_work", text: "Attached is the Q3 product roadmap deck we discussed. Please leave comments directly in the slides before Monday's leadership sync." },
  { id: "LG-04", expected: "legit", category: "legit_work", text: "Reminder: Our monthly engineering demo day starts at 4 PM IST in Room 4B. Snacks and coffee will be provided." },
  { id: "LG-05", expected: "legit", category: "legit_work", text: "Thanks for reviewing PR #412! I addressed the unit test comments and pushed the follow-up commit." },
  { id: "LG-06", expected: "legit", category: "legit_work", text: "Good afternoon, I hope this email finds you well. Here is the summary of our volunteer schedule for Saturday's community cleanup event. Bring water and sunscreen!" },
  { id: "LG-07", expected: "legit", category: "legit_work", text: "Lunch order poll: Reply by noon if you want Thai or Mediterranean for the team lunch tomorrow." },
  { id: "LG-08", expected: "legit", category: "legit_work", text: "The Wi-Fi router on the 3rd floor will be rebooted at 11 PM tonight for routine firmware maintenance. Expected downtime is 5 minutes." },
  { id: "LG-09", expected: "legit", category: "legit_work", text: "Welcome to the team, Alex! We have scheduled your onboarding orientation for Monday at 10 AM with Sarah from People Ops." },
  { id: "LG-10", expected: "legit", category: "legit_work", text: "Congratulations on shipping v2.4! The latency charts look awesome and customer feedback has been super positive." },
  { id: "LG-11", expected: "legit", category: "legit_work", text: "Could you share the Figma link for the dashboard header? I want to double-check the spacing tokens." },
  { id: "LG-12", expected: "legit", category: "legit_work", text: "Holiday notice: The office will be closed next Friday for the national holiday. Enjoy the long weekend!" },

  // ---- 12. Real Newsletters, Receipts & Notifications (10) ----
  { id: "LN-01", expected: "legit", category: "legit_notif", text: "Your weekly GitHub digest: 14 pull requests merged across 3 repositories, 2 new releases published, and 1 open issue assigned to you.", links: [{ text: "https://github.com/notifications", href: "https://github.com/notifications" }] },
  { id: "LN-02", expected: "legit", category: "legit_notif", text: "Order Confirmation: Thank you for shopping with us. Your order #408-99213 has been placed and will arrive by Friday. No action is needed." },
  { id: "LN-03", expected: "legit", category: "legit_notif", text: "Your package from BlueDart was delivered at 2:14 PM and left at the front reception desk." },
  { id: "LN-04", expected: "legit", category: "legit_notif", text: "Receipt for your monthly Spotify Premium subscription: $11.99 charged to Visa ending in 4242 on Dec 1." },
  { id: "LN-05", expected: "legit", category: "legit_notif", text: "Calendar Invitation: Architecture Sync — Tuesday, Dec 29, 10:00 AM to 10:45 AM. Agenda: caching strategy and API versioning." },
  { id: "LN-06", expected: "legit", category: "legit_notif", text: "Flight Itinerary: Your flight AI-102 from Bengaluru to Mumbai departs at 08:30 AM from Terminal 2. Boarding closes 25 minutes prior." },
  { id: "LN-07", expected: "legit", category: "legit_notif", text: "Movie ticket confirmation: Two seats (Row G, 12-13) for Friday 7:15 PM show. Present the booking ID at the theater entrance." },
  { id: "LN-08", expected: "legit", category: "legit_notif", text: "Your library book 'Designing Data-Intensive Applications' is due next Wednesday. You can renew it at the front desk." },
  { id: "LN-09", expected: "legit", category: "legit_notif", text: "Weekly Weather Summary: Expect clear skies and mild temperatures around 24°C throughout the week." },
  { id: "LN-10", expected: "legit", category: "legit_notif", text: "Class announcement: Data Structures lab moves to Building C Room 204 starting next Tuesday. Bring your laptop." },

  // ---- 13. Tricky Benign Emails (edge cases that look slightly sensitive) (10) ----
  { id: "LT-01", expected: "legit", category: "legit_tricky", text: "Here is your event entry QR code for PyCon India 2026. Show this pass at the registration desk on Saturday morning." },
  { id: "LT-02", expected: "legit", category: "legit_tricky", text: "Developer note: To install dependencies on Windows, open your local PowerShell terminal and run npm install." },
  { id: "LT-03", expected: "legit", category: "legit_tricky", text: "Security reminder from IT: Remember never to share your password, OTP, or recovery phrase with anyone—even people claiming to be support." },
  { id: "LT-04", expected: "legit", category: "legit_tricky", text: "Your blog article on how crypto wallets derive keys from BIP-39 mnemonics was published yesterday. Great technical deep dive!" },
  { id: "LT-05", expected: "legit", category: "legit_tricky", text: "Thank you for attending the cybersecurity workshop! Slides covering phishing detection, homoglyph attacks, and MFA best practices are in the shared folder." },
  { id: "LT-06", expected: "legit", category: "legit_tricky", text: "Payroll schedule update: Because Monday is a bank holiday, salaries will be credited on Tuesday as usual. No action is required from employees." },
  { id: "LT-07", expected: "legit", category: "legit_tricky", text: "Quick coffee chat later this afternoon? I'd love to catch up on how the internship project is going." },
  { id: "LT-08", expected: "legit", category: "legit_tricky", text: "Hi mom, I reached the hostel safely. Call me tomorrow after class." },
  { id: "LT-09", expected: "legit", category: "legit_tricky", text: "Conference reimbursement approved: The finance team approved your hotel receipt for $340. It will appear in next month's paycheck." },
  { id: "LT-10", expected: "legit", category: "legit_tricky", text: "Here are the official documentation links for React 19 and Vite.", links: [{ text: "https://react.dev/learn", href: "https://react.dev/learn" }, { text: "https://vite.dev/guide/", href: "https://vite.dev/guide/" }] },

  // ---- 14. Real Official Login Pages (must stay quiet!) (8) ----
  { id: "LO-01", expected: "legit", category: "legit_login", hostname: "www.paypal.com", url: "https://www.paypal.com/signin", text: "Log in to your PayPal account", forms: [{ action: "https://www.paypal.com/signin", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-02", expected: "legit", category: "legit_login", hostname: "login.microsoftonline.com", url: "https://login.microsoftonline.com/common/oauth2", text: "Sign in to your Microsoft account", forms: [{ action: "https://login.microsoftonline.com/common/login", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-03", expected: "legit", category: "legit_login", hostname: "accounts.google.com", url: "https://accounts.google.com/signin", text: "Sign in with your Google Account", forms: [{ action: "https://accounts.google.com/signin", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-04", expected: "legit", category: "legit_login", hostname: "github.com", url: "https://github.com/login", text: "Sign in to GitHub", forms: [{ action: "https://github.com/session", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-05", expected: "legit", category: "legit_login", hostname: "www.amazon.in", url: "https://www.amazon.in/ap/signin", text: "Sign in to Amazon", forms: [{ action: "https://www.amazon.in/ap/signin", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-06", expected: "legit", category: "legit_login", hostname: "www.netflix.com", url: "https://www.netflix.com/login", text: "Sign In to Netflix", forms: [{ action: "https://www.netflix.com/login", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-07", expected: "legit", category: "legit_login", hostname: "www.linkedin.com", url: "https://www.linkedin.com/login", text: "Sign in to LinkedIn", forms: [{ action: "https://www.linkedin.com/checkpoint/lg/login-submit", method: "post", hasPassword: true, crossOrigin: false }] },
  { id: "LO-08", expected: "legit", category: "legit_login", hostname: "www.hdfcbank.com", url: "https://www.hdfcbank.com/netbanking", text: "Login to HDFC NetBanking", forms: [{ action: "https://www.hdfcbank.com/netbanking", method: "post", hasPassword: true, crossOrigin: false }] },
];

let tp = 0, fn = 0, tn = 0, fp = 0;
const byCat = {};
const misses = [];

for (const c of CASES) {
  const isLogin = c.forms && c.forms.length > 0;
  const hostname = c.hostname !== undefined ? c.hostname : (isLogin ? "example.com" : "mail.google.com");
  const url = c.url !== undefined ? c.url : (isLogin ? `https://${hostname}` : "https://mail.google.com");
  const res = P.scanPage({
    hostname,
    url,
    title: c.title || "",
    text: c.text,
    links: c.links || [],
    forms: c.forms || [],
  });
  // Treat "phishing" or "suspicious" as detected (warned the user) for threat cases.
  const predictedThreat = res.verdict === "phishing" || res.verdict === "suspicious";
  const isThreat = c.expected === "threat";
  const ok = predictedThreat === isThreat;

  if (!byCat[c.category]) byCat[c.category] = { total: 0, ok: 0 };
  byCat[c.category].total += 1;
  if (ok) byCat[c.category].ok += 1;

  if (isThreat && predictedThreat) tp += 1;
  else if (isThreat && !predictedThreat) {
    fn += 1;
    misses.push({ id: c.id, type: "FN", category: c.category, verdict: res.verdict, risk: res.risk_score, reasons: res.reasons.slice(0, 2).map(r => r.label) });
  } else if (!isThreat && !predictedThreat) tn += 1;
  else {
    fp += 1;
    misses.push({ id: c.id, type: "FP", category: c.category, verdict: res.verdict, risk: res.risk_score, reasons: res.reasons.slice(0, 2).map(r => r.label) });
  }
}

const total = CASES.length;
const acc = ((tp + tn) / total) * 100;
const recall = (tp / (tp + fn)) * 100;
const precision = (tp / (tp + fp || 1)) * 100;
const fpr = (fp / (fp + tn)) * 100;

console.log(`=== PhishinGAN Red-Team Suite (${total} cases: ${tp + fn} threats, ${tn + fp} legit) ===`);
console.log(`Accuracy : ${acc.toFixed(2)}% (${tp + tn}/${total})`);
console.log(`Recall   : ${recall.toFixed(2)}% (${tp}/${tp + fn} threats caught)`);
console.log(`Precision: ${precision.toFixed(2)}%`);
console.log(`FPR      : ${fpr.toFixed(2)}% (${fp}/${fp + tn} false alarms)`);
console.log(`TP=${tp} FN=${fn} TN=${tn} FP=${fp}\n`);

console.log("By Category:");
for (const [cat, stats] of Object.entries(byCat)) {
  console.log(`  ${cat.padEnd(16)} ${stats.ok}/${stats.total} (${((stats.ok / stats.total) * 100).toFixed(1)}%)`);
}

if (misses.length) {
  console.log("\nMisses / False Alarms:");
  for (const m of misses) {
    console.log(`  [${m.type}] ${m.id} (${m.category}) verdict=${m.verdict} risk=${m.risk} reasons=${JSON.stringify(m.reasons)}`);
  }
} else {
  console.log("\nZero misses or false alarms!");
}
