// Merges a review file downloaded from review.html into the evaluation log.
//   node scripts/apply-review.mjs ~/Downloads/review-2026-12-17.json
// Writes data/review/<date>.json and fills manual_reviewed / manual_errors_found / manual_notes in data/briefs/log.csv.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const f = process.argv[2]; if (!f) { console.error("usage: node scripts/apply-review.mjs review-YYYY-MM-DD.json"); process.exit(1); }
const R = JSON.parse(readFileSync(f, "utf8"));
const done = R.brief.filter(b => b.verdict), count = v => done.filter(b => b.verdict === v).length;
const errors = count("uns") + count("bad") + count("oth");
const summary = (R.rater ? `[${R.rater}] ` : "") + `${done.length}/${R.brief.length} bullets reviewed: ${count("ok")} correct, ${count("uns")} not in source, ${count("bad")} wrong, ${count("oth")} misleading`;
mkdirSync(new URL("../data/review/", import.meta.url), { recursive: true });
writeFileSync(new URL(`../data/review/${R.date}.json`, import.meta.url), JSON.stringify(R, null, 1) + "\n");
const log = new URL("../data/briefs/log.csv", import.meta.url);
if (existsSync(log)) {
  const lines = readFileSync(log, "utf8").trim().split("\n"), cols = lines[0].split(",");
  const iR = cols.indexOf("manual_reviewed"), iE = cols.indexOf("manual_errors_found"), iN = cols.indexOf("manual_notes"), iD = cols.indexOf("date");
  let hit = false;
  const out = lines.map((l, i) => { if (!i) return l; const c = l.split(","); if (c[iD] !== R.date) return l; hit = true; c[iR] = done.length ? "1" : ""; c[iE] = String(errors); c[iN] = '"' + summary.replace(/"/g, "'") + '"'; return c.join(","); });
  writeFileSync(log, out.join("\n") + "\n");
  console.log(hit ? "updated log.csv" : "no log.csv row for " + R.date);
}
console.log(summary);
const noted = done.filter(b => b.verdict !== "ok" && b.note).map(b => `- [${b.verdict}] ${b.text.slice(0, 90)} :: ${b.note}`);
if (noted.length) console.log("\nNotes:\n" + noted.join("\n"));
