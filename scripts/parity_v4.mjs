import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const [inPath, modelPath, outPath] = process.argv.slice(2);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console, URL, Map, Set, Array, Object, Number, String, Boolean, Math, RegExp, Date, Error };
ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "extension/lib/phishingan.js"), "utf8"), ctx);
const P = ctx.PhishinGAN;
P.setModel(JSON.parse(fs.readFileSync(modelPath, "utf8")));

const cases = JSON.parse(fs.readFileSync(inPath, "utf8"));
const out = cases.map((c) => {
  try {
    const prob = P.scoreText(c.text).probability;
    const signals = P.ruleSignals(P.extractFeatures(c.text), c.text).map((s) => ({
      key: s.key,
      weight: s.weight,
    }));
    return { id: c.id, probability: prob, signals, urls: P.extractUrls(c.text), feats: P.extractFeatures(c.text) };
  } catch (e) {
    return { id: c.id, error: String(e.message || e) };
  }
});
fs.writeFileSync(outPath, JSON.stringify(out), "utf8");
console.log(`js parity cases: ${out.length}`);
