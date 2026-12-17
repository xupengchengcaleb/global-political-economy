// Builds js/headlines.js: recent headlines for ALL tracked countries from the curated outlets in sources.mjs.
// The site reads this file directly, so news no longer depends on the Cloudflare Worker.
// Run: node scripts/fetch-headlines.mjs   (the daily workflow does this)
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { FEEDS, WATCHLIST, feedsFor, parseFeed, matchesCountry, aliasRegex } from "./sources.mjs";

const MAX_AGE_MS = 7 * 24 * 3600 * 1000, PER_COUNTRY = 8, PER_SOURCE = 3;

// country list = the site's own world.js
const ctx = { }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../js/world.js", import.meta.url), "utf8"), ctx);
const WORLD = ctx.WORLD;

// Names that are also common words/places/people: only match the safer aliases.
const ALIASES = {
  georgia: ["Tbilisi", "Georgian government", "Georgia's government"], jor: ["Jordanian", "Amman"], tcd: ["N'Djamena", "Chadian"],
  gin: ["Conakry", "Guinean"], png: ["Papua New Guinea"], cog: ["Brazzaville", "Republic of the Congo"],
  cod: ["Democratic Republic of the Congo", "DR Congo", "Kinshasa", "Congolese"], kor: ["South Korea", "South Korean", "Seoul"],
  prk: ["North Korea", "North Korean", "Pyongyang"], usa: WATCHLIST.usa.aliases
};
const EXTRA = { cze: ["Czech Republic", "Czechia", "Prague"], mmr: ["Myanmar", "Burma"], tur: ["Turkey", "Türkiye", "Ankara"], are: ["UAE", "United Arab Emirates", "Dubai", "Abu Dhabi"], sau: ["Saudi Arabia", "Saudi", "Riyadh"] };

function classify(title) {
  const t = title.toLowerCase();
  if (/(war|attack|strike|missile|troops|military|sanction|tension|clash|invasion|ceasefire|nuclear)/.test(t)) return "Geopolitics";
  if (/(breakthrough|launch|discover|first-ever|innovation|wins|approves|milestone|surge in exports)/.test(t)) return "Breakthrough";
  if (/(crisis|protest|crash|collapse|flood|famine|shortage|recession|default|unrest|killed|scandal|slump|layoffs)/.test(t)) return "Problem";
  if (/(election|vote|parliament|minister|president|coalition|government|court|law|bill)/.test(t)) return "Politics";
  return "Economy";
}

const countries = WORLD.map(w => {
  const watch = WATCHLIST[w.id];
  const aliases = watch ? watch.aliases : (ALIASES[w.iso3.toLowerCase()] || ALIASES[w.id] || [w.name, ...(EXTRA[w.iso3.toLowerCase()] || [])]);
  return { id: w.id, name: w.name, region: w.region, aliases, re: aliasRegex(aliases) };
});

const need = new Set(countries.flatMap(c => feedsFor(c.id, c.region)));
const data = {}, errors = {}, now = Date.now();
await Promise.all([...need].map(async id => {
  try {
    const r = await fetch(FEEDS[id].url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; gpe-headlines/1.0)" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    data[id] = parseFeed(await r.text()).map(i => ({ ...i, source: FEEDS[id].name, feed: id, date: i.date && !isNaN(i.date) ? i.date : FEEDS[id].nodate ? new Date() : null }))
      .filter(i => i.date && now - i.date < MAX_AGE_MS && i.date - now < 3600e3);
  } catch (e) { errors[id] = e.message; data[id] = []; }
}));

const items = {};
for (const c of countries) {
  const hits = feedsFor(c.id, c.region).flatMap(f => data[f] || []).filter(i => c.re.test(i.head + " " + i.summary));
  const inHead = i => (c.re.test(i.head) ? 0 : 1);
  hits.sort((a, b) => (!!FEEDS[a.feed].nodate - !!FEEDS[b.feed].nodate) || inHead(a) - inHead(b) || b.date - a.date);
  const seen = new Set(), per = {}, out = [];
  for (const i of hits) {
    const k = i.head.toLowerCase().replace(/[^a-z0-9 ]/g, "").slice(0, 60);
    if (seen.has(k) || (per[i.source] = (per[i.source] || 0) + 1) > PER_SOURCE) continue;
    seen.add(k);
    out.push({ head: i.head, url: i.url, source: i.source, date: FEEDS[i.feed].nodate ? undefined : i.date.toISOString(), type: classify(i.head), sum: i.summary ? i.summary.slice(0, 180) : undefined });
    if (out.length >= PER_COUNTRY) break;
  }
  out.sort((a, b) => (b.date ? +new Date(b.date) : 0) - (a.date ? +new Date(a.date) : 0));
  if (out.length) items[c.id] = out;
}

const outObj = { asof: new Date().toISOString(), feeds: [...need].filter(f => !errors[f]).map(f => FEEDS[f].name), items };
writeFileSync(new URL("../js/headlines.js", import.meta.url), "window.HEADLINES = " + JSON.stringify(outObj) + ";\n");
const withNews = Object.keys(items).length, srcs = new Set(Object.values(items).flat().map(n => n.source));
console.log(`headlines: ${withNews}/${countries.length} countries have news, ${Object.values(items).flat().length} items from ${srcs.size} outlets`, Object.keys(errors).length ? errors : "");
