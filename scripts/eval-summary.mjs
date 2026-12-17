// Summarises data/briefs/log.csv for the assessment slides. Run: node scripts/eval-summary.mjs [path/to/log.csv]
// Automatic checks come from make-brief.mjs; the manual_* columns are yours to fill in after reading the sources.
import { readFileSync, existsSync } from "node:fs";
const f = process.argv[2] || new URL("../data/briefs/log.csv", import.meta.url);
if (!existsSync(f)) { console.log("no log yet: run scripts/make-brief.mjs first"); process.exit(0); }
const [head, ...rows] = readFileSync(f, "utf8").trim().split("\n");
const cols = head.split(","), R = rows.map(r => Object.fromEntries(r.split(",").map((v, i) => [cols[i], v])));
const num = k => R.map(r => parseFloat(r[k])).filter(v => !isNaN(v)), sum = a => a.reduce((x, y) => x + y, 0);
const reviewed = R.filter(r => r.manual_reviewed && r.manual_reviewed !== "0");
const by = {};
for (const r of R) (by[r.model] ||= []).push(r);
const out = [];
out.push(`# Brief evaluation (${R.length} briefs, ${R[0]?.date} to ${R.at(-1)?.date})`, "");
out.push(`- Total cost: $${sum(num("cost_usd")).toFixed(3)} (avg $${(sum(num("cost_usd")) / R.length).toFixed(4)} per brief; only meaningful if PRICE_* were your real prices)`);
out.push(`- Avg latency: ${(sum(num("seconds")) / R.length).toFixed(1)}s; avg tokens in/out: ${Math.round(sum(num("input_tokens")) / R.length)} / ${Math.round(sum(num("output_tokens")) / R.length)}`);
out.push(`- Source diversity: ${(sum(num("outlets_in_inputs")) / R.length).toFixed(1)} outlets in inputs, ${(sum(num("outlets_cited")) / R.length).toFixed(1)} cited per brief`);
out.push(`- Automatic checks over ${sum(num("bullets"))} bullets: uncited ${sum(num("uncited"))}, bad citations ${sum(num("bad_cites"))}, unsupported numbers ${sum(num("unsupported_numbers"))}, single-source ${sum(num("single_source"))}`);
if (reviewed.length) {
  const errs = sum(reviewed.map(r => parseFloat(r.manual_errors_found) || 0)), b = sum(reviewed.map(r => parseFloat(r.bullets) || 0));
  out.push(`- Manual review: ${reviewed.length} briefs, ${errs} errors in ${b} bullets (${(100 * errs / b).toFixed(1)}% of bullets)`);
} else out.push("- Manual review: none yet (fill manual_reviewed / manual_errors_found / manual_notes in log.csv)");
out.push("", "| Model | Briefs | Avg cost | Bad cites | Unsupported nums | Uncited |", "|---|---|---|---|---|---|");
for (const [m, rs] of Object.entries(by)) {
  const n = k => sum(rs.map(r => parseFloat(r[k]) || 0));
  out.push(`| ${m} | ${rs.length} | $${(n("cost_usd") / rs.length).toFixed(4)} | ${n("bad_cites")} | ${n("unsupported_numbers")} | ${n("uncited")} |`);
}
console.log(out.join("\n"));
