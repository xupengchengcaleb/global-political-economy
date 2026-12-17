// AI importance filter for headlines. Reads js/headlines.js, scores each NEW headline 1-5 (5 = war escalation, trade war,
// major policy / central-bank decisions ...) with an LLM, adds `imp` and `cat` to every item, and rewrites js/headlines.js.
// Scores are cached by URL in data/news-scores.json, so every article is only paid for once.
// Without an API key (or if the call fails) a keyword heuristic is used instead, so the site always works.
//   OPENAI_API_KEY=... OPENAI_BASE_URL=https://.../v1 BRIEF_MODEL=gpt-4o-mini node scripts/rank-news.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import vm from "node:vm";

const hUrl = new URL("../js/headlines.js", import.meta.url), cUrl = new URL("../data/news-scores.json", import.meta.url);
const ctx = {}; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(readFileSync(hUrl, "utf8"), ctx);
const H = ctx.HEADLINES;
const cache = existsSync(cUrl) ? JSON.parse(readFileSync(cUrl, "utf8")) : {};
const CATS = ["War & Security", "Trade & Sanctions", "Policy & Politics", "Economy & Markets", "Other"];

// ---- fallback heuristic ----
function heuristic(head) {
  const t = head.toLowerCase();
  const has = re => re.test(t);
  if (has(/(war\b|invasion|missile|airstrike|air strike|troops|ceasefire|nuclear|bombing|offensive|killed in|attack on|hostage|coup)/)) return { imp: 5, cat: CATS[0] };
  if (has(/(tariff|trade war|trade deal|free trade|sanction|export control|embargo|trade agreement)/)) return { imp: 5, cat: CATS[1] };
  if (has(/(central bank|interest rate|rate hike|rate cut|inflation|recession|gdp|imf|world bank|bank of (japan|england)|federal reserve|\bfed\b)/)) return { imp: 4, cat: CATS[3] };
  if (has(/(election|parliament|summit|g20|g7|treaty|law|legislation|budget|president|prime minister|minister|supreme court|policy)/)) return { imp: 3, cat: CATS[2] };
  if (has(/(stocks|shares|oil prices|markets|currency|bond|economy|trade|exports|imports|investment)/)) return { imp: 3, cat: CATS[3] };
  if (has(/(football|soccer|cricket|olympic|nba|film|album|celebrity|recipe|fashion|christmas|weather|zoo|festival)/)) return { imp: 1, cat: CATS[4] };
  return { imp: 2, cat: CATS[4] };
}

const KEY = process.env.OPENAI_API_KEY;
const items = Object.values(H.items).flat();
// heuristic-only cache entries are retried whenever a key is available
const todo = [...new Map(items.filter(n => !cache[n.url] || (KEY && !cache[n.url].ai)).map(n => [n.url, n])).values()];
console.log(`${items.length} items, ${todo.length} new to score`);

const BASE = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""), MODEL = process.env.BRIEF_MODEL || "gpt-4o-mini";
const SYSTEM = `You rank news headlines for a reader who follows global politics and economics.
For each numbered headline give "imp" (1-5) = how important it is for understanding the world today:
5 = war or major armed conflict developments, trade wars / tariffs / sanctions, central-bank or other major economic policy decisions, landmark treaties or laws, market crashes.
4 = significant government policy, elections and political crises, major economic data or corporate/industry shocks, big diplomatic moves.
3 = notable national politics or economy news.
2 = minor or local news.
1 = sports, entertainment, crime, lifestyle, human interest.
And "cat" = exactly one of: ${CATS.map(c => '"' + c + '"').join(", ")}.
Judge only from the headline and summary given. Return ONLY JSON: {"scores":[{"i":0,"imp":3,"cat":"Policy & Politics"}, ...]} with one entry per input number.`;

let used = { in: 0, out: 0 }, aiCount = 0;
async function scoreBatch(batch) {
  const body = { model: MODEL, max_tokens: 4000, messages: [{ role: "system", content: SYSTEM },
    { role: "user", content: batch.map((n, i) => `${i}. ${n.head}${n.sum ? " — " + n.sum.slice(0, 120) : ""}`).join("\n") }] };
  if (process.env.BRIEF_JSON_MODE !== "0") body.response_format = { type: "json_object" };
  const r = await fetch(BASE + "/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + KEY, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("API " + r.status + " " + (await r.text()).slice(0, 200));
  const j = await r.json(); used.in += j.usage?.prompt_tokens || 0; used.out += j.usage?.completion_tokens || 0;
  const txt = j.choices[0].message.content, parsed = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
  return parsed.scores || [];
}

for (let k = 0; k < todo.length; k += 60) {
  const batch = todo.slice(k, k + 60);
  let scores = [];
  if (KEY) { try { scores = await scoreBatch(batch); } catch (e) { console.warn("AI scoring failed, using heuristic for this batch:", e.message); } }
  const byI = new Map(scores.map(s => [s.i, s]));
  batch.forEach((n, i) => {
    const s = byI.get(i), ok = s && s.imp >= 1 && s.imp <= 5 && CATS.includes(s.cat);
    if (ok) aiCount++;
    cache[n.url] = ok ? { imp: Math.round(s.imp), cat: s.cat, ai: true } : { ...heuristic(n.head), ai: false };
  });
}

for (const arr of Object.values(H.items)) for (const n of arr) { const s = cache[n.url] || { ...heuristic(n.head), ai: false }; n.imp = s.imp; n.cat = s.cat; }
// keep each country's list ordered by importance, then recency
for (const arr of Object.values(H.items)) arr.sort((a, b) => b.imp - a.imp || (b.date ? +new Date(b.date) : 0) - (a.date ? +new Date(a.date) : 0));
H.ranked = { model: KEY ? MODEL : "keyword heuristic", at: new Date().toISOString() };

// prune the cache to URLs still in the feed (+ keep recent ones small)
const live = new Set(items.map(n => n.url)); for (const u of Object.keys(cache)) if (!live.has(u)) delete cache[u];
mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
writeFileSync(cUrl, JSON.stringify(cache) + "\n");
writeFileSync(hUrl, "window.HEADLINES = " + JSON.stringify(H) + ";\n");
const dist = [1, 2, 3, 4, 5].map(i => items.filter(n => n.imp === i).length);
console.log(`scored: ${aiCount} by AI of ${todo.length} new; tokens in/out ${used.in}/${used.out}; importance 1..5 = ${dist.join("/")}`);
