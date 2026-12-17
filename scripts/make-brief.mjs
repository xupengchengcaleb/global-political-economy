// Builds the daily brief from the two most recent snapshots and asks Claude to write it from ONLY those facts.
//   ANTHROPIC_API_KEY=... (or OPENAI_API_KEY=...) node scripts/make-brief.mjs [--dry-run] [--date YYYY-MM-DD]
// Outputs: data/briefs/<date>.json (brief + checks + usage), js/brief.js (latest, for the site),
//          data/briefs/log.csv (one row per brief: cost, source diversity, automatic checks, blank manual-review columns).
import { WATCHLIST, READER, aliasRegex } from "./sources.mjs";
import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";

// Provider: OpenAI if OPENAI_API_KEY is set (or BRIEF_PROVIDER=openai), otherwise Anthropic.
const PROVIDER = process.env.BRIEF_PROVIDER || ((process.env.OPENAI_API_KEY || process.env.OPENAI_BASE_URL) && !process.env.ANTHROPIC_API_KEY ? "openai" : "anthropic");
const MODEL = process.env.BRIEF_MODEL || (PROVIDER === "openai" ? "gpt-4.1-mini" : "claude-sonnet-5-5");
// USD per million tokens. These are placeholders for cost tracking: set them to the current price of your model.
const PRICE_IN = +(process.env.PRICE_IN_PER_MTOK || 3), PRICE_OUT = +(process.env.PRICE_OUT_PER_MTOK || 15);
const dry = process.argv.includes("--dry-run");
const dateArg = process.argv.includes("--date") ? process.argv[process.argv.indexOf("--date") + 1] : null;

const dir = new URL("../data/snapshots/", import.meta.url);
const dates = readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 10)).sort();
const date = dateArg || dates.at(-1);
if (!dates.includes(date)) throw new Error("no snapshot for " + date + " (run scripts/fetch-snapshot.mjs first)");
const prevDate = dates.filter(d => d < date).at(-1);
const snap = JSON.parse(readFileSync(new URL(date + ".json", dir)));
const prev = prevDate ? JSON.parse(readFileSync(new URL(prevDate + ".json", dir))) : null;

// ---- facts: every claim in the brief must trace to one of these ids ----
const facts = {};                       // id -> { text, url?, source? }
const lines = [];
lines.push(`## Markets (last close and 1-day change; "vs prev snapshot" is change since ${prevDate || "n/a"})`);
for (const [sym, m] of Object.entries(snap.markets)) {
  const p = prev && prev.markets[sym];
  const since = p && p.v ? ((m.v - p.v) / p.v * 100) : null;
  const id = "M:" + sym;
  const text = `${m.name}: ${m.v} (${m.chg >= 0 ? "+" : ""}${m.chg}% 1-day)` + (since != null ? `, ${since >= 0 ? "+" : ""}${since.toFixed(2)}% vs prev snapshot` : "");
  facts[id] = { text, source: "Yahoo Finance" };
  lines.push(`[${id}] ${text}`);
}
for (const [cid, c] of Object.entries(snap.countries)) {
  lines.push(`\n## ${c.name} (${cid})`);
  const pc = prev && prev.countries[cid];
  const seenPrev = new Set(pc ? pc.news.map(n => n.head) : []);
  for (const n of c.news) {
    facts[n.id] = { text: n.head, full: n.head + " " + (n.summary || ""), url: n.url, source: n.source };
    lines.push(`[${n.id}] ${n.source}${n.paywall ? " (paywalled: headline only)" : ""}${n.date ? ", " + n.date.slice(0, 16).replace("T", " ") + "Z" : ""}${seenPrev.has(n.head) ? " [already in previous snapshot]" : ""}\n   ${n.head}${n.summary ? " — " + n.summary : ""}`);
  }
  c.odds.forEach((e, i) => {
    const id = `${cid}-odds${i + 1}`;
    const pe = pc && pc.odds.find(x => x.title === e.title);
    const outs = e.outcomes.map(o => {
      const po = pe && pe.outcomes.find(x => x.label === o.label);
      return `${o.label} ${Math.round(o.p * 100)}%` + (po ? ` (was ${Math.round(po.p * 100)}%)` : "");
    }).join("; ");
    facts[id] = { text: `${e.title}: ${outs}`, url: e.url, source: "Polymarket" };
    lines.push(`[${id}] Polymarket: ${e.title} — ${outs}`);
  });
  if (!c.news.length && !c.odds.length) lines.push("(no items today)");
}
const factsText = lines.join("\n");

const SYSTEM = `You write a daily political-economy brief for one reader who follows a fixed watchlist of countries. Reader profile: ${READER}
Put what matters to this reader first, but still obey every rule below.
Hard rules:
1. Use ONLY the facts in the user's FACTS block. No outside knowledge, no guessing, no background you were not given.
2. Every sentence that states a fact ends with citations in the form [id], using the exact ids from the FACTS block (e.g. [india-2] or [M:^GSPC]). Cite every id that supports it.
3. Never claim that one thing CAUSED another unless a single cited item says so explicitly. If markets moved and a headline is merely nearby, say "coincided with" or leave the link out.
4. Copy numbers exactly as given. Do not compute new numbers except simple differences you show.
5. Prefer items not marked [already in previous snapshot]; say what is new. Mention paywalled items only as headline signal.
6. If a country has no meaningful items, write exactly: "Nothing material in today's sources."
7. If only one outlet supports a claim, say "per <outlet>" in the sentence.
Return ONLY JSON in exactly this shape (example values):
{"headline": "one line", "overview": [{"text": "S&P 500 rose 1.17% [M:^GSPC] while the DAX fell 1.27% [M:^GDAXI]."}], "countries": {"china": [{"text": "Per SCMP, ... [china-3]"}], "usa": [{"text": "... [usa-1][usa-2]"}]}, "gaps": ["what the sources could not tell you"]}
Requirements: "overview" has 3-5 bullets. "countries" MUST contain EVERY country id listed in the FACTS block (${Object.keys(snap.countries).join(", ")}), each with 1-3 bullets; never skip a country. EVERY bullet, including each overview bullet, ends with at least one [id] citation. Never use "former", "ex-" or any title or status that is not stated in a cited item. Do not repeat a bullet.`;
const USER = `Today is ${date}. Previous snapshot: ${prevDate || "none (first run: do not describe changes over time)"}.\n\nFACTS\n${factsText}`;

// Spend guard: one paid call per date. Re-running needs --force.
if (!dry && !process.argv.includes("--force") && existsSync(new URL(`../data/briefs/${date}.json`, import.meta.url))) {
  console.log(`brief for ${date} already exists; not calling the API again (use --force to regenerate)`); process.exit(0);
}
if (dry) { console.log(SYSTEM + "\n\n" + USER); console.log(`\n--- dry run: ${USER.length} chars, ${Object.keys(facts).length} facts`); process.exit(0); }
const KEY = process.argv.includes("--from-file") ? "n/a" : PROVIDER === "openai" ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
if (!KEY) throw new Error((PROVIDER === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY") + " is not set (use --dry-run to inspect the prompt)");

const t0 = Date.now();
// --from-file <brief.json>: run the same checks and outputs on a brief written elsewhere (no API call, no cost).
const fromFile = process.argv.includes("--from-file") ? process.argv[process.argv.indexOf("--from-file") + 1] : null;
let raw, usage;
if (fromFile) {
  raw = readFileSync(fromFile, "utf8"); usage = {};
} else if (PROVIDER === "openai") {
  // Works with OpenAI and any OpenAI-compatible endpoint (e.g. a school/university gateway):
  //   OPENAI_BASE_URL=https://gateway.example.edu/v1   BRIEF_MODEL=<model name>   BRIEF_AUTH_HEADER=api-key (if it wants "api-key: KEY" instead of "Authorization: Bearer KEY")
  //   BRIEF_JSON_MODE=0 if the gateway rejects response_format.
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const custom = !!process.env.OPENAI_BASE_URL;
  const auth = process.env.BRIEF_AUTH_HEADER ? { [process.env.BRIEF_AUTH_HEADER]: KEY } : { Authorization: "Bearer " + KEY };
  const body = { model: MODEL, [custom ? "max_tokens" : "max_completion_tokens"]: 4000,
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: USER }] };
  if (process.env.BRIEF_JSON_MODE !== "0") body.response_format = { type: "json_object" };
  const res = await fetch(base + "/chat/completions", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("OpenAI API " + res.status + ": " + (await res.text()).slice(0, 500));
  const api = await res.json();
  raw = api.choices[0].message.content;
  usage = { input_tokens: api.usage?.prompt_tokens, output_tokens: api.usage?.completion_tokens };
} else {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, system: SYSTEM, messages: [{ role: "user", content: USER }] })
  });
  if (!res.ok) throw new Error("Claude API " + res.status + ": " + (await res.text()).slice(0, 500));
  const api = await res.json();
  raw = api.content.filter(b => b.type === "text").map(b => b.text).join("");
  usage = api.usage || {};
}
// keep the raw model output: it is evaluation evidence, and a parse failure then never wastes a paid call
mkdirSync(new URL("../data/briefs/raw/", import.meta.url), { recursive: true });
if (!fromFile) writeFileSync(new URL(`../data/briefs/raw/${date}.txt`, import.meta.url), raw);
const json = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
// Smaller models drift from the schema: accept strings or {text} and single objects, and fill missing parts.
const asBullets = v => (Array.isArray(v) ? v : v == null ? [] : [v]).map(b => (typeof b === "string" ? { text: b } : { text: String(b.text ?? b.summary ?? b.bullet ?? "") })).filter(b => b.text);
json.overview = asBullets(json.overview);
json.countries = Object.fromEntries(Object.entries(json.countries || {}).map(([k, v]) => [k, asBullets(v)]));
json.gaps = (Array.isArray(json.gaps) ? json.gaps : json.gaps ? [json.gaps] : []).map(String);
json.headline = String(json.headline || "");
const secs = (Date.now() - t0) / 1000;

// ---- automatic checks (the manual review columns in log.csv are for you) ----
const bullets = [...json.overview.map(b => ({ ...b, ref: b, where: "overview" })), ...Object.entries(json.countries).flatMap(([id, bs]) => bs.map(b => ({ ...b, ref: b, where: id })))];
const factNums = new Set((factsText.match(/-?\d+(?:\.\d+)?/g) || []).map(Number));
const missingCountries = Object.keys(snap.countries).filter(id => !(json.countries[id] || []).length);
let badCites = 0, uncited = 0, unsupportedNums = 0, singleSource = 0, countryMismatch = 0, statusMismatch = 0;
const dropped = new Set(), dropReasons = new Map();
const COUNTRY_RE = Object.entries(WATCHLIST).map(([id, c]) => ({ id, re: aliasRegex(c.aliases) }));
const outlets = new Set();
for (const b of bullets) {
  const cites = [...b.text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]);
  b.cites = [...new Set(cites)];
  if (!cites.length && !/^Nothing material/.test(b.text)) uncited++;
  for (const c of b.cites) { if (!facts[c]) badCites++; else outlets.add(facts[c].source); }
  const srcs = new Set(b.cites.filter(c => facts[c]).map(c => facts[c].source));
  if (srcs.size === 1 && b.where !== "overview") singleSource++;
  const nums = (b.text.replace(/\[[^\]]+\]/g, "").match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => !(n >= 1900 && n <= 2100));
  let badNums = 0;
  for (const n of nums) if (!factNums.has(n) && !factNums.has(-n) && ![...factNums].some(f => Math.abs(Math.abs(f) - n) < 0.011)) badNums++;
  unsupportedNums += badNums;
  // Country check: every watchlist country named in the bullet must also appear in a cited item's own text
  // (catches swaps such as "China signed an EU trade deal" when the source says India).
  const plain = b.text.replace(/\[[^\]]+\]/g, ""), srcText = b.cites.filter(c => facts[c]).map(c => facts[c].full || facts[c].text).join(" ");
  const named = COUNTRY_RE.filter(c => c.re.test(plain)), mismatch = named.filter(c => !c.re.test(srcText));
  const hasMarketCite = b.cites.some(c => c.startsWith("M:"));
  const mism = !hasMarketCite && mismatch.length > 0;
  if (mism) countryMismatch++;
  // Status words ("former", "ex-") must come from the cited text, not the model's memory.
  const statusWords = plain.match(/\b(former|ex-|acting|interim)\b/gi) || [], badStatus = statusWords.some(w => !new RegExp("\\b" + w.replace("-", "\\-") + "\\b", "i").test(srcText));
  if (badStatus) statusMismatch++;
  const badCite = b.cites.some(c => !facts[c]);
  const why = [badCite && "citation id does not exist", !cites.length && !/^Nothing material/.test(b.text) && "no citation", badNums && "number not in sources", mism && "country not named in cited source", badStatus && "title/status word (e.g. 'former') not in cited source"].filter(Boolean);
  if (why.length) { dropped.add(b.ref); dropReasons.set(b.ref, why.join("; ")); }
}
// Quality gate: bullets that fail an automatic check are not published (they stay counted in the checks and in data/briefs/raw).
json.overview = json.overview.filter(b => !dropped.has(b));
json.countries = Object.fromEntries(Object.entries(json.countries).map(([k, v]) => [k, v.filter(b => !dropped.has(b))]));
const cost = ((usage.input_tokens || 0) * PRICE_IN + (usage.output_tokens || 0) * PRICE_OUT) / 1e6;
const checks = { bullets: bullets.length, dropped: dropped.size, countryMismatch, statusMismatch, missingCountries: missingCountries.length, uncited, badCites, unsupportedNums, singleSource, distinctSources: outlets.size,
  newsOutlets: new Set(Object.values(snap.countries).flatMap(c => c.news.map(n => n.source))).size };

const used = new Set(bullets.filter(b => !dropped.has(b.ref)).flatMap(b => b.cites));
const out = { date, prevDate, provider: fromFile ? "manual" : PROVIDER, model: fromFile ? (json.model || "manual") : MODEL, generatedAt: new Date().toISOString(), usage: { ...usage, costUSD: +cost.toFixed(4), seconds: +secs.toFixed(1) },
  checks, ...json, droppedBullets: [...dropped].map(b => ({ text: b.text, reason: dropReasons.get(b) })), sources: Object.fromEntries([...used].filter(i => facts[i]).map(i => [i, facts[i]])) };
mkdirSync(new URL("../data/briefs/", import.meta.url), { recursive: true });
writeFileSync(new URL(`../data/briefs/${date}.json`, import.meta.url), JSON.stringify(out, null, 1) + "\n");
writeFileSync(new URL("../js/brief.js", import.meta.url), "window.BRIEF = " + JSON.stringify(out) + ";\n");

const logUrl = new URL("../data/briefs/log.csv", import.meta.url);
if (!existsSync(logUrl)) writeFileSync(logUrl, "date,model,input_tokens,output_tokens,cost_usd,seconds,bullets,dropped,country_mismatch,missing_countries,uncited,bad_cites,unsupported_numbers,single_source,outlets_in_inputs,outlets_cited,manual_reviewed,manual_errors_found,manual_notes\n");
appendFileSync(logUrl, [date, MODEL, usage.input_tokens, usage.output_tokens, cost.toFixed(4), secs.toFixed(1), checks.bullets, dropped.size, countryMismatch, missingCountries.length, uncited, badCites, unsupportedNums, singleSource, checks.newsOutlets, checks.distinctSources, "", "", ""].join(",") + "\n");
console.log(`brief ${date}:`, checks, `cost $${cost.toFixed(4)} in ${secs.toFixed(1)}s`);
