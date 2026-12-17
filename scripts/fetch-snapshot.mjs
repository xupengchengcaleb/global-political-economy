// Saves one dated snapshot of everything the daily brief is built from:
//   data/snapshots/YYYY-MM-DD.json  = market quotes, prediction-market odds, and headlines + RSS summaries
// for the watchlist countries (see sources.mjs). Run: node scripts/fetch-snapshot.mjs
// Snapshots are the project's "database": they live in git, so any brief can be replayed from its inputs.
import { writeFileSync, mkdirSync } from "node:fs";
import { FEEDS, WATCHLIST, feedsFor, parseFeed, matchesCountry, aliasRegex, PAYWALL } from "./sources.mjs";

const UA = { "User-Agent": "Mozilla/5.0 (compatible; gpe-snapshot/1.0)" };
const MAX_AGE_MS = 48 * 3600 * 1000;      // the brief is about "what changed", so only the last 2 days
const PER_COUNTRY = 12;
const today = new Date().toISOString().slice(0, 10);

const GROUPS = {
  "Equity indices": [["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^DJI", "Dow Jones"], ["^FTSE", "FTSE 100"], ["^GDAXI", "DAX"], ["^FCHI", "CAC 40"], ["^N225", "Nikkei 225"], ["000001.SS", "Shanghai Comp."], ["^NSEI", "Nifty 50"], ["^BVSP", "Bovespa"]],
  "Commodities": [["CL=F", "WTI crude"], ["BZ=F", "Brent crude"], ["NG=F", "Natural gas"], ["GC=F", "Gold"], ["SI=F", "Silver"], ["HG=F", "Copper"], ["ZW=F", "Wheat"]],
  "Currencies": [["DX-Y.NYB", "US Dollar Index"], ["EURUSD=X", "EUR/USD"], ["USDJPY=X", "USD/JPY"], ["USDCNY=X", "USD/CNY"], ["GBPUSD=X", "GBP/USD"]],
  "Rates & risk": [["^TNX", "US 10Y yield"], ["^VIX", "VIX (fear gauge)"], ["BTC-USD", "Bitcoin"]]
};

async function get(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(new URL(url).host + " HTTP " + r.status);
  return r;
}

// ---- markets: last close and 1-day change from daily bars ----
async function quote(sym) {
  const r = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5d&interval=1d`);
  const res = (await r.json()).chart.result[0];
  const closes = res.indicators.quote[0].close.filter(v => v != null);
  const last = res.meta.regularMarketPrice ?? closes.at(-1), prev = closes.length > 1 ? closes.at(-2) : res.meta.chartPreviousClose;
  return { v: +last.toFixed(4), chg: +(((last - prev) / prev) * 100).toFixed(2) };
}
async function markets() {
  const out = {};
  for (const [g, items] of Object.entries(GROUPS)) {
    for (const [sym, name] of items) {
      try { out[sym] = { name, group: g, ...(await quote(sym)) }; } catch (e) { console.warn("market skip", sym, e.message); }
    }
  }
  return out;
}

// ---- news: every feed once, then filtered per country ----
async function loadFeeds(ids) {
  const out = {}, errors = {};
  await Promise.all([...ids].map(async id => {
    try {
      const items = parseFeed(await (await get(FEEDS[id].url)).text());
      const now = Date.now();
      out[id] = items.map(i => ({ ...i, source: FEEDS[id].name, feed: id, date: i.date && !isNaN(i.date) ? i.date : FEEDS[id].nodate ? new Date() : null }))
        .filter(i => i.date && now - i.date < MAX_AGE_MS && i.date - now < 3600e3);
    } catch (e) { errors[id] = e.message; out[id] = []; }
  }));
  return { out, errors };
}

function pickFor(id, c, feedData) {
  const seen = new Set(), picked = [];
  const all = feedsFor(id, c.region).flatMap(f => feedData[f] || []).filter(i => matchesCountry(i, c.aliases));
  // Feeds without dates (Nikkei) are stamped "now"; rank them after dated items and cap them so they cannot crowd out the rest.
  // Headlines that name the country rank above ones that only mention it in passing.
  const inHead = i => (aliasRegex(c.aliases).test(i.head) ? 0 : 1);
  all.sort((a, b) => (!!FEEDS[a.feed].nodate - !!FEEDS[b.feed].nodate) || inHead(a) - inHead(b) || b.date - a.date);
  let undated = 0;
  for (const i of all) {
    if (FEEDS[i.feed].nodate && ++undated > 3) continue;
    const k = i.head.toLowerCase().replace(/[^a-z0-9 ]/g, "").slice(0, 60);
    if (seen.has(k)) continue;
    seen.add(k); picked.push(i);
  }
  return picked.slice(0, PER_COUNTRY).map((i, n) => ({
    id: id + "-" + (n + 1), head: i.head, summary: i.summary, url: i.url, source: i.source,
    date: FEEDS[i.feed].nodate ? undefined : i.date.toISOString(), paywall: PAYWALL(i.feed) || undefined
  }));
}

// ---- prediction markets (Polymarket public search): top 3 open events by volume per country ----
async function odds(c) {
  const url = "https://gamma-api.polymarket.com/public-search?" + new URLSearchParams({ q: c.name, limit_per_type: "25", events_status: "active" });
  const events = (await (await get(url)).json()).events || [];
  const word = aliasRegex(c.aliases);
  return events.filter(e => e.active && !e.closed && word.test(e.title))
    .map(e => ({
      title: e.title, url: "https://polymarket.com/event/" + e.slug, volume: Math.round(e.volume || 0), end: e.endDate,
      outcomes: (e.markets || []).filter(m => m.active && !m.closed).map(m => {
        let p = m.outcomePrices; if (typeof p === "string") { try { p = JSON.parse(p); } catch { p = []; } }
        return { label: (m.groupItemTitle || m.question || "").slice(0, 80), p: parseFloat((p || [])[0]) };
      }).filter(o => !isNaN(o.p)).sort((a, b) => b.p - a.p).slice(0, 4)
    })).filter(e => e.outcomes.length).sort((a, b) => b.volume - a.volume).slice(0, 3);
}

const feedIds = new Set(Object.entries(WATCHLIST).flatMap(([id, c]) => feedsFor(id, c.region)));
const [mk, { out: feedData, errors }] = await Promise.all([markets(), loadFeeds(feedIds)]);
const countries = {};
for (const [id, c] of Object.entries(WATCHLIST)) {
  let pm = []; try { pm = await odds(c); } catch (e) { console.warn("odds skip", id, e.message); }
  const news = pickFor(id, c, feedData);
  countries[id] = { name: c.name, news, odds: pm };
}

const snap = { date: today, asof: new Date().toISOString(), markets: mk, countries, feedErrors: errors,
  feedsOk: Object.keys(feedData).filter(k => !errors[k]) };
mkdirSync(new URL("../data/snapshots/", import.meta.url), { recursive: true });
writeFileSync(new URL(`../data/snapshots/${today}.json`, import.meta.url), JSON.stringify(snap, null, 1) + "\n");
const n = Object.values(countries).map(c => c.news.length);
console.log(`snapshot ${today}: ${Object.keys(mk).length} quotes, ${n.reduce((a, b) => a + b, 0)} headlines (${n.join("/")}), ${snap.feedsOk.length}/${feedIds.size} feeds ok`, Object.keys(errors).length ? errors : "");
