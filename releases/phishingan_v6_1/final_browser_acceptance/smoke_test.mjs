import fs from "node:fs";
import vm from "node:vm";
import { performance } from "node:perf_hooks";

const ext = "C:/Users/DURGA/.gemini/antigravity/scratch/phishingan/releases/phishingan_v6_1/extension";
const outPath = "C:/Users/DURGA/.gemini/antigravity/scratch/phishingan/releases/phishingan_v6_1/final_browser_acceptance/logs/smoke_test.json";
const code = fs.readFileSync(`${ext}/lib/phishingan.js`, "utf8");
const model = JSON.parse(fs.readFileSync(`${ext}/model/model.json`, "utf8"));
const ctx = { console, URL, Map, Set, Array, Object, Number, String, Boolean, Math, RegExp, Date, Error };
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const P = ctx.PhishinGAN;
const tLoad = performance.now();
P.setModel(model);
const setModelMs = +(performance.now() - tLoad).toFixed(2);

const emailTests = [
  ["passive_iban", false, "For your records, our IBAN ending 4410 remains unchanged this year."],
  ["bank_statement", false, "Your monthly bank statement is ready."],
  ["personal_email", false, "Hey mom, landed safely at Bengaluru airport. Taking a cab home now."],
  ["polite_email", false, "I hope this email finds you well. Sharing the lunch menu for Friday's team outing."],
  ["subtle_treasury_bec", true, "Hi Priya, just wrapping up with the auditors. Going forward, please route all retainer settlements to our updated treasury IBAN ending 8821."],
];
const urlTests = [
  ["octal_ip", true, "http://0177.0.0.1/login"],
  ["bitly_verify", true, "https://bitly-verify.contoso.invalid/abc123"],
  ["javascript_uri", true, "javascript:alert(1)"],
  ["fragment_brand", true, "https://evil.contoso.invalid/login#https://www.paypal.com/"],
  ["localhost_dev", false, "http://localhost:3000/login"],
];

const eRes = emailTests.map(([id, exp, text]) => {
  const r = P.scanPage({ hostname: "mail.google.com", url: "https://mail.google.com", title: id, text, links: [], forms: [] });
  return { id, exp, verdict: r.verdict, risk: r.risk_score, model: r.model.probability, pass: (r.verdict !== "legitimate") === exp };
});
const uRes = urlTests.map(([id, exp, url]) => {
  const lex = P.analyzeUrl(url);
  const r = P.scanPage({ url, hostname: lex.host, secure: url.startsWith("https://"), title: "", text: "", links: [], forms: [] });
  return { id, exp, verdict: r.verdict, risk: r.risk_score, scheme: lex.scheme_category, pass: (r.verdict !== "legitimate") === exp };
});

const links500 = Array.from({ length: 500 }, (_, i) => ({ text: `Item ${i}`, href: `https://news.example.org/p/${i}` }));
P.scanPage({ hostname: "news.example.org", url: "https://news.example.org/", title: "N", text: "News.", links: links500, forms: [] });
const t500 = [];
for (let i = 0; i < 30; i++) {
  const t0 = performance.now();
  P.scanPage({ hostname: "news.example.org", url: "https://news.example.org/", title: "N", text: "News.", links: links500, forms: [] });
  t500.push(performance.now() - t0);
}
t500.sort((a, b) => a - b);

const out = {
  set_model_ms: setModelMs,
  email_smoke: eRes,
  url_smoke: uRes,
  links_500_median_ms: +t500[15].toFixed(2),
  links_500_p95_ms: +t500[28].toFixed(2),
  rss_mb: +(process.memoryUsage().rss / 1048576).toFixed(2),
};
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");
console.log(JSON.stringify(out, null, 2));
