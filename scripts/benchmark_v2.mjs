import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const code = fs.readFileSync(path.join(ROOT, "extension/lib/phishingan.js"), "utf8");
const model = JSON.parse(fs.readFileSync(process.env.PHISHINGAN_MODEL_PATH || path.join(ROOT, "extension/model/model.json"), "utf8"));
const ds = JSON.parse(fs.readFileSync(path.join(ROOT, "phishing_test_dataset.json"), "utf8"));

const ctx = { console, URL, Map, Set, Array, Object, Number, String, Boolean, Math, RegExp, Date, Error };
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const P = ctx.PhishinGAN;
P.setModel(model);

function calcMetrics(tp, tn, fp, fn) {
  const total = tp + tn + fp + fn;
  const acc = total ? (tp + tn) / total : 0;
  const prec = tp + fp ? tp / (tp + fp) : 0;
  const rec = tp + fn ? tp / (tp + fn) : 0;
  const f1 = prec + rec ? (2 * prec * rec) / (prec + rec) : 0;
  const fpr = fp + tn ? fp / (fp + tn) : 0;
  const fnr = fn + tp ? fn / (fn + tp) : 0;
  return { tp, tn, fp, fn, total, acc, prec, rec, f1, fpr, fnr };
}

function fmt(m) {
  return `Acc=${(m.acc*100).toFixed(2)}% Prec=${(m.prec*100).toFixed(2)}% Rec=${(m.rec*100).toFixed(2)}% F1=${(m.f1*100).toFixed(2)}% FPR=${(m.fpr*100).toFixed(2)}% (TP=${m.tp} TN=${m.tn} FP=${m.fp} FN=${m.fn})`;
}

const latencies = [];

// 1. URL cases: lexical (both >0 and >=1.5 disclosed), bare-page, login-mode
let l0tp=0,l0tn=0,l0fp=0,l0fn=0;
let ltp=0,ltn=0,lfp=0,lfn=0;
let ptp=0,ptn=0,pfp=0,pfn=0;
let gtp=0,gtn=0,gfp=0,gfn=0;
let sp_tp=0,sp_tn=0,sp_fp=0,sp_fn=0;
const pageMisses = [];
const loginMisses = [];

for (const c of ds.url_cases) {
  const exp = c.expected_verdict !== "legitimate";
  const u = c.synthetic_url;
  let host = "";
  try { host = new URL(/^https?:\/\//i.test(u) ? u : "http://" + u).hostname; } catch {}

  const t0 = performance.now();
  const lex = P.analyzeUrl(u);
  const pageRes = P.scanPage({
    url: u, hostname: host, secure: u.startsWith("https://"),
    title: "", text: "", links: [], forms: []
  });
  const loginRes = P.scanPage({
    url: u, hostname: host, secure: u.startsWith("https://"),
    title: "", text: "", links: [],
    forms: [{ action: u, method: "post", hasPassword: true, crossOrigin: false }]
  });
  latencies.push(performance.now() - t0);

  const l0Pred = lex.points > 0;
  const lPred = lex.points >= 1.5;
  const pPred = pageRes.verdict !== "legitimate";
  const gPred = loginRes.verdict !== "legitimate";
  const expStrict = c.expected_verdict === "phishing";
  const spPred = pageRes.verdict === "phishing";

  if (exp && l0Pred) l0tp++; else if (exp && !l0Pred) l0fn++; else if (!exp && !l0Pred) l0tn++; else l0fp++;
  if (exp && lPred) ltp++; else if (exp && !lPred) lfn++; else if (!exp && !lPred) ltn++; else lfp++;
  if (exp && pPred) ptp++; else if (exp && !pPred) { pfn++; pageMisses.push(`${c.id} FN (${c.attack_category}) ${u} pts=${lex.points}`); } else if (!exp && !pPred) ptn++; else { pfp++; pageMisses.push(`${c.id} FP (${c.attack_category}) ${u} pts=${lex.points} flags=${lex.flags.map(f=>f.code).join(",")}`); }
  if (exp && gPred) gtp++; else if (exp && !gPred) { gfn++; loginMisses.push(`${c.id} FN (${c.attack_category}) ${u} pts=${lex.points}`); } else if (!exp && !gPred) gtn++; else { gfp++; loginMisses.push(`${c.id} FP (${c.attack_category}) ${u} pts=${lex.points} flags=${lex.flags.map(f=>f.code).join(",")}`); }
  if (expStrict && spPred) sp_tp++; else if (expStrict && !spPred) sp_fn++; else if (!expStrict && !spPred) sp_tn++; else sp_fp++;
}

// 2. Email cases
let etp=0,etn=0,efp=0,efn=0;
const emailMisses = [];
for (const c of ds.email_cases) {
  const exp = (c.expected_label || c.expected || c.expected_verdict || (c.actual_expected)) !== "legitimate";
  // Check actual field names in phishing_test_dataset.json
  const text = `${c.subject || ""}\n${c.body || c.text || ""}`.trim();
  const isLegit = c.label === "legitimate" || c.expected_verdict === "legitimate" || c.expected_label === "legitimate" || c.attack_category === "legitimate" || /^legit/i.test(c.category || "");
  const expectedThreat = !isLegit;
  const res = P.scanPage({
    hostname: "mail.google.com",
    url: "https://mail.google.com",
    title: c.subject || "",
    text,
    links: c.links || [],
    forms: []
  });
  const pred = res.verdict !== "legitimate";
  if (expectedThreat && pred) etp++;
  else if (expectedThreat && !pred) { efn++; emailMisses.push(`${c.id} FN risk=${res.risk_score} ${c.subject || ""}`); }
  else if (!expectedThreat && !pred) etn++;
  else { efp++; emailMisses.push(`${c.id} FP risk=${res.risk_score} ${c.subject || ""}`); }
}

latencies.sort((a, b) => a - b);
const avgMs = latencies.reduce((s, x) => s + x, 0) / latencies.length;
const p95Ms = latencies[Math.floor(latencies.length * 0.95)];

const lex0M = calcMetrics(l0tp, l0tn, l0fp, l0fn);
const lexM = calcMetrics(ltp, ltn, lfp, lfn);
const pageM = calcMetrics(ptp, ptn, pfp, pfn);
const loginM = calcMetrics(gtp, gtn, gfp, gfn);
const strictM = calcMetrics(sp_tp, sp_tn, sp_fp, sp_fn);
const emailM = calcMetrics(etp, etn, efp, efn);

console.log("=== PHISHINGAN 3.0 DUAL-THRESHOLD BENCHMARK (phishing_test_dataset.json) ===");
console.log("URL Lex (>0) :", fmt(lex0M));
console.log("URL Lex(>=1.5):", fmt(lexM));
console.log("URL Bare Page:", fmt(pageM));
console.log("URL Login    :", fmt(loginM));
console.log("Bare Strict  :", fmt(strictM));
console.log("Email (raw)  :", fmt(emailM));
console.log(`Latency (3-call bundle/URL): avg=${avgMs.toFixed(2)}ms p95=${p95Ms.toFixed(2)}ms`);

if (pageMisses.length) console.log("\nBare-page misses:\n  " + pageMisses.join("\n  "));
if (loginMisses.length) console.log("\nLogin-mode misses:\n  " + loginMisses.join("\n  "));
