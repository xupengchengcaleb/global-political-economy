// Cloudflare Worker: live data API for the Global Political Economy site.
//   GET /markets                      quotes for indices, commodities, FX, rates      (cached 60s)
//   GET /news                         headlines for the 10 full-profile countries      (cached 1h)
//   GET /news?id=<id>&name=<Country>  headlines for any single country                 (cached 1h)
//   GET /predictions?q=&must=&n=&to=  prediction-market odds from Polymarket           (cached 60s)
// Browsers can't call these upstream sources directly (no CORS), so this proxies and caches.

import { FEEDS, WATCHLIST, feedsFor, parseFeed, matchesCountry } from "../scripts/sources.mjs";

const MARKET_TTL = 60, NEWS_TTL = 3600, PRED_TTL = 60;
const CACHE_VERSION = "v5";

const GROUPS = {
  "Equity indices": [["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^DJI", "Dow Jones"], ["^FTSE", "FTSE 100"], ["^GDAXI", "DAX"], ["^FCHI", "CAC 40"], ["^N225", "Nikkei 225"], ["000001.SS", "Shanghai Comp."], ["^NSEI", "Nifty 50"], ["^BVSP", "Bovespa"]],
  "Commodities": [["CL=F", "WTI crude"], ["BZ=F", "Brent crude"], ["NG=F", "Natural gas"], ["GC=F", "Gold"], ["SI=F", "Silver"], ["HG=F", "Copper"], ["ZW=F", "Wheat"]],
  "Currencies": [["DX-Y.NYB", "US Dollar Index"], ["EURUSD=X", "EUR/USD"], ["USDJPY=X", "USD/JPY"], ["USDCNY=X", "USD/CNY"], ["GBPUSD=X", "GBP/USD"]],
  "Rates & risk": [["^TNX", "US 10Y yield"], ["^VIX", "VIX (fear gauge)"], ["BTC-USD", "Bitcoin"]]
};

const COUNTRY_QUERIES = {
  china: "China", usa: "United States", russia: "Russia", japan: "Japan", france: "France",
  india: "India", uk: "United Kingdom", brazil: "Brazil", nigeria: "Nigeria", germany: "Germany"
};
const GUARDIAN = {
  china: "world/china", usa: "us-news/us-politics", russia: "world/russia", japan: "world/japan", france: "world/france",
  india: "world/india", uk: "politics", brazil: "world/brazil", nigeria: "world/nigeria", germany: "world/germany"
};
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET", "Content-Type": "application/json; charset=utf-8" };

// ---------- markets ----------
async function quote(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=15m`, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`${sym}: HTTP ${r.status}`);
  const res = (await r.json()).chart.result[0];
  const closes = res.indicators.quote[0].close.filter(v => v != null);
  // regularMarketPrice is the live price; closes[] are today's 15-minute bars for the sparkline
  const last = res.meta.regularMarketPrice ?? closes[closes.length - 1];
  const prev = res.meta.chartPreviousClose ?? closes[0] ?? last;
  return { v: +last.toFixed(4), chg: +(((last - prev) / prev) * 100).toFixed(2), spark: [...closes.slice(0, -1), last].map(v => +v.toFixed(4)) };
}

async function markets() {
  const groups = {};
  await Promise.all(Object.entries(GROUPS).map(async ([g, items]) => {
    groups[g] = await Promise.all(items.map(async ([sym, name]) => {
      try { return { sym, name, ...(await quote(sym)) }; } catch { return { sym, name, v: null }; }
    }));
  }));
  return { asof: new Date().toISOString(), range: "1d", groups };   // range marks 1-day data: the site ignores older Worker versions that returned 1-month changes
}

// ---------- news ----------
const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
const tag = (x, t) => { const m = x.match(new RegExp("<" + t + "[^>]*>([^]*?)</" + t + ">")); return m ? decode(m[1]) : ""; };

function classify(title) {
  const t = title.toLowerCase();
  if (/(war|attack|strike|missile|troops|military|sanction|tension|clash|invasion|ceasefire|nuclear)/.test(t)) return "Geopolitics";
  if (/(breakthrough|launch|discover|first-ever|innovation|wins|approves|milestone|surge in exports)/.test(t)) return "Breakthrough";
  if (/(crisis|protest|crash|collapse|flood|famine|shortage|recession|default|unrest|killed|scandal|slump|layoffs)/.test(t)) return "Problem";
  if (/(election|vote|parliament|minister|president|coalition|government|court|law|bill)/.test(t)) return "Politics";
  return "Economy";
}

async function rss(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, cf: { cacheTtl: 1800, cacheEverything: true } });
  if (!r.ok) throw new Error(url.split("/")[2] + " HTTP " + r.status);
  const xml = await r.text();
  return [...xml.matchAll(/<item>([^]*?)<\/item>/g)].map(m => m[1]);
}

// Bing wraps article links in a tracking redirect; the real URL is in the "url" parameter.
function bingUrl(link) { try { return new URL(link).searchParams.get("url") || link; } catch { return link; } }

async function fromBing(name) {
  const items = await rss("https://www.bing.com/news/search?format=rss&q=" + encodeURIComponent(name + " economy politics"));
  return items.map(it => ({ head: tag(it, "title"), url: bingUrl(tag(it, "link")), source: tag(it, "News:Source"), date: new Date(tag(it, "pubDate")) }));
}
async function fromGuardian(id) {
  const items = await rss("https://www.theguardian.com/" + GUARDIAN[id] + "/rss");
  return items.map(it => ({ head: tag(it, "title"), url: tag(it, "link"), source: "The Guardian", date: new Date(tag(it, "pubDate")) }));
}

// Curated outlets (scripts/sources.mjs): every feed is fetched at most once per invocation and cached at the edge.
const feedMemo = new Map();
function curatedFeed(id) {
  if (!feedMemo.has(id)) feedMemo.set(id, (async () => {
    const r = await fetch(FEEDS[id].url, { headers: { "User-Agent": "Mozilla/5.0" }, cf: { cacheTtl: 1800, cacheEverything: true } });
    if (!r.ok) throw new Error(id + " HTTP " + r.status);
    return parseFeed(await r.text()).map(i => ({ head: i.head, summary: i.summary, url: i.url, source: FEEDS[id].name, date: i.date && !isNaN(i.date) ? i.date : null, nodate: !!FEEDS[id].nodate }));
  })());
  return feedMemo.get(id);
}
async function fromCurated(id, name, region) {
  const w = WATCHLIST[id], aliases = w ? w.aliases : [name], reg = w ? w.region : region;
  const settled = await Promise.allSettled(feedsFor(id, reg).map(curatedFeed));
  return settled.flatMap(r => (r.status === "fulfilled" ? r.value : []))
    .filter(i => matchesCountry(i, aliases))
    .map(i => ({ ...i, date: i.date || new Date() }));   // undated feeds (Nikkei) are stamped now
}

async function countryNews(id, name, region) {
  const curated = await fromCurated(id, name, region);
  // Bing is now only a fallback for thinly covered countries (it is an unofficial endpoint).
  const sources = curated.length >= 8 ? [] : [fromBing(name)];
  if (GUARDIAN[id]) sources.push(fromGuardian(id));
  const results = await Promise.allSettled(sources);
  const all = [...curated, ...results.flatMap(r => (r.status === "fulfilled" ? r.value : []))];
  if (!all.length) throw new Error(results.map(r => r.reason && r.reason.message).join("; ") || "no headlines");
  const seen = new Set(), now = Date.now();
  // Rank by recency, but cap each outlet so no single source (e.g. a regional feed) dominates the list.
  const perSource = {};
  return all
    .filter(n => n.head && n.url && !isNaN(n.date) && now - n.date < MAX_AGE_MS)
    .sort((x, y) => y.date - x.date)
    .filter(n => { const k = n.head.toLowerCase().slice(0, 60); return seen.has(k) ? false : (seen.add(k), true); })
    .filter(n => (perSource[n.source] = (perSource[n.source] || 0) + 1) <= 3)
    .slice(0, 12)
    .map(n => ({ head: n.head, url: n.url, source: n.source, date: n.date.toISOString(), type: classify(n.head) }));
}

async function news() {
  const countries = {}, errors = {};
  await Promise.all(Object.entries(COUNTRY_QUERIES).map(async ([id, name]) => {
    try { countries[id] = await countryNews(id, name, WATCHLIST[id] && WATCHLIST[id].region); } catch (e) { errors[id] = e.message; countries[id] = []; }
  }));
  return { asof: new Date().toISOString(), countries, errors };
}

// ---------- prediction markets (Polymarket public search) ----------
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function toOutcomes(markets) {
  const out = markets.filter(m => m.active && !m.closed).map(m => {
    let prices = m.outcomePrices; if (typeof prices === "string") { try { prices = JSON.parse(prices); } catch { prices = []; } }
    const p = parseFloat((prices || [])[0]);
    return { label: (m.groupItemTitle || m.question || "").slice(0, 90), p: isNaN(p) ? null : p };
  }).filter(o => o.p != null);
  // Single yes/no market: label it clearly
  if (out.length === 1) out[0].label = "Yes";
  return out.sort((a, b) => b.p - a.p).slice(0, 5);
}

// q: search text. must: keyword groups separated by ";", alternatives within a group separated by "|".
// Every group must appear in the event title or one of its market questions (e.g. "france|french;president").
// n: how many events to return, ranked by trading volume. from/to: earliest/latest market end date (YYYY-MM-DD).
async function predictions(q, must, n, to, from) {
  const url = "https://gamma-api.polymarket.com/public-search?" + new URLSearchParams({ q, limit_per_type: "25", events_status: "active" });
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error("polymarket HTTP " + r.status);
  const events = (await r.json()).events || [];
  const groups = (must ? must.split(";") : []).filter(Boolean).map(g => new RegExp(g.split("|").map(esc).join("|"), "i"));
  const now = Date.now(), limit = to ? Date.parse(to) : Infinity, floor = Math.max(now, from ? Date.parse(from) : 0);
  const picked = events
    .filter(e => e.active && !e.closed && e.endDate && Date.parse(e.endDate) > floor && Date.parse(e.endDate) <= limit)
    .filter(e => { const text = e.title + " " + (e.markets || []).map(m => m.question || "").join(" "); return groups.every(g => g.test(text)); })
    .map(e => ({ e, out: toOutcomes(e.markets || []) }))
    .filter(x => x.out.length)
    .sort((a, b) => (b.e.volume || 0) - (a.e.volume || 0))
    .slice(0, n)
    .map(({ e, out }) => ({ title: e.title, url: "https://polymarket.com/event/" + e.slug, volume: Math.round(e.volume || 0), end: e.endDate, outcomes: out }));
  return { asof: new Date().toISOString(), source: "Polymarket", events: picked };
}

// ---------- plumbing ----------
async function cached(request, ctx, ttl, produce) {
  const u = new URL(request.url), cache = caches.default;
  const key = new Request(u.origin + "/" + CACHE_VERSION + u.pathname + u.search);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { ...CORS, "X-Cache": "HIT", "Cache-Control": `public, max-age=${ttl}` } });
  const data = await produce();
  // Don't cache an all-empty news result: it would stick for an hour.
  const empty = (data.countries && Object.values(data.countries).every(a => !a.length)) || (data.items && !data.items.length);
  if (empty) return new Response(JSON.stringify(data), { headers: { ...CORS, "Cache-Control": "no-store" } });
  const res = new Response(JSON.stringify(data), { headers: { ...CORS, "Cache-Control": `public, max-age=${ttl}` } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(request.url), p = u.searchParams;
    try {
      if (u.pathname === "/markets") return await cached(request, ctx, MARKET_TTL, markets);
      if (u.pathname === "/news") {
        const name = (p.get("name") || "").slice(0, 60);
        if (name) return await cached(request, ctx, NEWS_TTL, async () => ({ asof: new Date().toISOString(), items: await countryNews(p.get("id") || "", name, (p.get("region") || "").slice(0, 40)) }));
        return await cached(request, ctx, NEWS_TTL, news);
      }
      if (u.pathname === "/predictions") {
        const q = (p.get("q") || "").slice(0, 100);
        if (!q) return new Response(JSON.stringify({ error: "missing q" }), { status: 400, headers: CORS });
        const n = Math.min(parseInt(p.get("n") || "1", 10) || 1, 10);
        return await cached(request, ctx, PRED_TTL, () => predictions(q, (p.get("must") || "").slice(0, 100), n, p.get("to"), p.get("from")));
      }
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS });
    }
    return new Response(JSON.stringify({ endpoints: ["/markets", "/news", "/news?id=&name=", "/predictions?q=&must=&n=&to="] }), { headers: CORS });
  }
};
