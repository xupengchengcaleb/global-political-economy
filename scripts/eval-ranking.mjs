// Ranking experiment: how well does the LLM importance score (and a keyword baseline) match YOUR labels?
//   node scripts/eval-ranking.mjs ~/Downloads/review-2026-12-17.json
// "Predicted important" = imp >= 4. Prints precision / recall / F1 for the LLM vs the keyword baseline.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { heuristic } from "./heuristic.mjs";
const R = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ctx = {}; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(readFileSync(new URL("../js/headlines.js", import.meta.url), "utf8"), ctx);
const ai = new Map(Object.values(ctx.HEADLINES.items).flat().map(n => [n.url, n.imp]));
const rows = R.ranking.filter(r => r.important != null && ai.has(r.url));
if (!rows.length) { console.log("no labelled headlines found in the current js/headlines.js (labels must be for items still in the feed)"); process.exit(0); }
const score = pred => { let tp = 0, fp = 0, fn = 0, tn = 0; for (const r of rows) { const p = pred(r), y = r.important; if (p && y) tp++; else if (p && !y) fp++; else if (!p && y) fn++; else tn++; }
  const prec = tp / (tp + fp || 1), rec = tp / (tp + fn || 1); return { tp, fp, fn, tn, prec, rec, f1: 2 * prec * rec / (prec + rec || 1), acc: (tp + tn) / rows.length }; };
const L = score(r => ai.get(r.url) >= 4), K = score(r => heuristic(r.head).imp >= 4);
const pct = x => (100 * x).toFixed(0) + "%";
console.log(`Labelled headlines: ${rows.length} (you marked ${rows.filter(r => r.important).length} important)\n`);
console.log("| Method | Precision | Recall | F1 | Accuracy |\n|---|---|---|---|---|");
console.log(`| LLM score >= 4 | ${pct(L.prec)} | ${pct(L.rec)} | ${pct(L.f1)} | ${pct(L.acc)} |`);
console.log(`| Keyword baseline >= 4 | ${pct(K.prec)} | ${pct(K.rec)} | ${pct(K.f1)} | ${pct(K.acc)} |`);
console.log(`\nLLM: ${L.fp} unimportant shown on top, ${L.fn} important buried. Baseline: ${K.fp} shown wrongly, ${K.fn} buried.`);
