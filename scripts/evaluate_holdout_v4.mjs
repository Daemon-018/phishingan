import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const modelPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "extension/model/model.json");
const outPath = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, "PHISHINGAN_4_HOLDOUT_RESULTS.json");

const engineCode = fs.readFileSync(path.join(ROOT, "extension/lib/phishingan.js"), "utf8");
const model = JSON.parse(fs.readFileSync(modelPath, "utf8"));
const ctx = { console, URL, Map, Set, Array, Object, Number, String, Boolean, Math, RegExp, Date, Error };
ctx.globalThis = ctx;
vm.runInNewContext(engineCode, ctx);
const P = ctx.PhishinGAN;
P.setModel(model);

const ds = JSON.parse(fs.readFileSync(path.join(ROOT, "phishing_test_dataset_v4.json"), "utf8"));

function tally() {
  return { tp: 0, tn: 0, fp: 0, fn: 0, misses: [], crashes: 0 };
}
function record(t, expected, predicted, label) {
  if (expected && predicted) t.tp++;
  else if (expected && !predicted) { t.fn++; t.misses.push(`FN ${label}`); }
  else if (!expected && !predicted) t.tn++;
  else { t.fp++; t.misses.push(`FP ${label}`); }
}
function summarize(t) {
  const recall = t.tp + t.fn ? t.tp / (t.tp + t.fn) : null;
  const fpr = t.fp + t.tn ? t.fp / (t.fp + t.tn) : null;
  const precision = t.tp + t.fp ? t.tp / (t.tp + t.fp) : null;
  return {
    ...t,
    recall,
    false_positive_rate: fpr,
    precision,
    accuracy: (t.tp + t.tn) / Math.max(1, t.tp + t.tn + t.fp + t.fn),
  };
}

const results = { model_path: modelPath, suites: {}, details: {} };

// 1. URLs: lexical >=1.5, bare page, login page
const urlLex = tally(), urlPage = tally(), urlLogin = tally();
const urlLatencies = [];
for (const c of ds.url_cases) {
  const exp = c.expected_verdict !== "legitimate";
  const u = c.synthetic_url;
  let host = "";
  try { host = new URL(/^https?:\/\//i.test(u) ? u : "http://" + u).hostname; } catch {}
  const t0 = performance.now();
  try {
    const lex = P.analyzeUrl(u);
    const pageRes = P.scanPage({ url: u, hostname: host, secure: u.startsWith("https://"), title: "", text: "", links: [], forms: [] });
    const loginRes = P.scanPage({ url: u, hostname: host, secure: u.startsWith("https://"), title: "", text: "", links: [], forms: [{ action: u, method: "post", hasPassword: true, crossOrigin: false }] });
    urlLatencies.push(performance.now() - t0);
    record(urlLex, exp, lex.points >= 1.5, `${c.id} ${u} pts=${lex.points}`);
    record(urlPage, exp, pageRes.verdict !== "legitimate", `${c.id} ${u} risk=${pageRes.risk_score}`);
    record(urlLogin, exp, loginRes.verdict !== "legitimate", `${c.id} ${u} risk=${loginRes.risk_score}`);
  } catch (e) {
    urlLex.crashes++; urlPage.crashes++; urlLogin.crashes++;
    results.details[c.id] = `CRASH ${e.message}`;
  }
}
results.suites.url_lexical_1_5 = summarize(urlLex);
results.suites.url_bare_page = summarize(urlPage);
results.suites.url_login_page = summarize(urlLogin);
urlLatencies.sort((a, b) => a - b);
results.url_latency_ms = {
  avg: urlLatencies.reduce((s, x) => s + x, 0) / Math.max(1, urlLatencies.length),
  p95: urlLatencies[Math.floor(urlLatencies.length * 0.95)] || 0,
};

// 2. Emails (subject + body, no headers)
const email = tally();
for (const c of ds.email_cases) {
  const exp = c.expected_verdict !== "legitimate";
  const text = `${c.subject || ""}\n${c.body || ""}`.trim();
  try {
    const res = P.scanPage({ hostname: "mail.google.com", url: "https://mail.google.com", title: c.subject || "", text, links: [], forms: [] });
    record(email, exp, res.verdict !== "legitimate", `${c.id} risk=${res.risk_score} model=${res.model.probability}`);
  } catch (e) {
    email.crashes++;
    results.details[c.id] = `CRASH ${e.message}`;
  }
}
results.suites.email = summarize(email);

// 3. AI manipulation / benign AI-related
const ai = tally();
for (const c of ds.ai_cases) {
  const exp = c.expected_verdict !== "legit";
  try {
    const res = P.scanPage({ hostname: "mail.google.com", url: "https://mail.google.com", title: "Update", text: c.text, links: [], forms: [] });
    record(ai, exp, res.verdict !== "legitimate", `${c.id} risk=${res.risk_score} model=${res.model.probability}`);
  } catch (e) {
    ai.crashes++;
    results.details[c.id] = `CRASH ${e.message}`;
  }
}
results.suites.ai = summarize(ai);

// 4. HTML cases
const html = tally();
for (const c of ds.html_cases) {
  const exp = c.expected_verdict !== "legitimate";
  try {
    const res = P.scanPage({ hostname: "mail.google.com", url: "https://mail.google.com", title: "Document", text: c.html, links: [], forms: [] });
    record(html, exp, res.verdict !== "legitimate", `${c.id} risk=${res.risk_score}`);
  } catch (e) {
    html.crashes++;
    results.details[c.id] = `CRASH ${e.message}`;
  }
}
results.suites.html = summarize(html);

// 5. Malformed inputs: must never throw
const malformed = tally();
for (const c of ds.malformed_cases) {
  try {
    P.extractFeatures(c.text);
    P.scoreText(c.text);
    P.scanText(c.text);
    P.scanPage({ hostname: "mail.google.com", url: "https://mail.google.com", title: "", text: c.text, links: [], forms: [] });
    P.analyzeUrl(c.text);
    malformed.tn++;
  } catch (e) {
    malformed.fp++;
    results.details[c.id] = `CRASH ${e.message}`;
  }
}
results.suites.malformed_no_crash = summarize(malformed);

fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
console.log("model:", modelPath);
for (const [name, m] of Object.entries(results.suites)) {
  console.log(name.padEnd(20), `TP=${m.tp} TN=${m.tn} FP=${m.fp} FN=${m.fn}`,
    `recall=${m.recall == null ? "n/a" : (m.recall * 100).toFixed(1) + "%"}`,
    `FPR=${m.false_positive_rate == null ? "n/a" : (m.false_positive_rate * 100).toFixed(1) + "%"}`,
    `crashes=${m.crashes}`);
}
