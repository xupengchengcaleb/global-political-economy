// Single source of truth for news feeds, the watchlist and the RSS parser.
// Imported by scripts/fetch-snapshot.mjs (daily snapshot) and worker/index.js (live news).
// Keep this file dependency-free and free of Node-only APIs so the Worker can bundle it.

// open: article text is freely readable. paywall: only headline + RSS blurb is usable (headline signal).
// nodate: feed has no dates, so items are stamped with fetch time.
export const FEEDS = {
  "bbc-world":   { name: "BBC News",         url: "http://feeds.bbci.co.uk/news/world/rss.xml" },
  "bbc-biz":     { name: "BBC Business",     url: "http://feeds.bbci.co.uk/news/business/rss.xml" },
  "aljazeera":   { name: "Al Jazeera",       url: "https://www.aljazeera.com/xml/rss/all.xml" },
  "dw":          { name: "DW",               url: "https://rss.dw.com/rdf/rss-en-all" },
  "france24":    { name: "France 24",        url: "https://www.france24.com/en/rss" },
  "npr":         { name: "NPR",              url: "https://feeds.npr.org/1004/rss.xml" },
  "cnbc":        { name: "CNBC",             url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },
  "marketwatch": { name: "MarketWatch",      url: "https://feeds.marketwatch.com/marketwatch/topstories/" },
  "economist":   { name: "The Economist",    url: "https://www.economist.com/finance-and-economics/rss.xml", paywall: true },
  "guardian":    { name: "The Guardian",     url: "https://www.theguardian.com/world/rss" },
  "euronews":    { name: "Euronews",         url: "https://www.euronews.com/rss" },
  "bbc-uk-pol":  { name: "BBC Politics",     url: "http://feeds.bbci.co.uk/news/politics/rss.xml" },
  "scmp":        { name: "SCMP",             url: "https://www.scmp.com/rss/91/feed" },
  "nikkei":      { name: "Nikkei Asia",      url: "https://asia.nikkei.com/rss/feed/nar", paywall: true, nodate: true },
  "japantimes":  { name: "Japan Times",      url: "https://www.japantimes.co.jp/feed" },
  "toi":         { name: "Times of India",   url: "https://timesofindia.indiatimes.com/rssfeeds/296589292.cms" },
  "hindu":       { name: "The Hindu",        url: "https://www.thehindu.com/news/international/feeder/default.rss" },
  "africanews":  { name: "Africanews",       url: "https://www.africanews.com/feed/rss" },
  "premiumtimes":{ name: "Premium Times",    url: "https://www.premiumtimesng.com/feed" },
  "almonitor":   { name: "Al-Monitor",       url: "https://www.al-monitor.com/rss" },
  "moscowtimes": { name: "The Moscow Times", url: "https://www.themoscowtimes.com/rss/news" },
  "meduza":      { name: "Meduza",           url: "https://meduza.io/rss/en/all" },
  "mercopress":  { name: "MercoPress",       url: "https://en.mercopress.com/rss" }
};

// Read by every country. Items are kept for a country only if they mention it (see matchesCountry).
export const GLOBAL_FEEDS = ["bbc-world", "bbc-biz", "aljazeera", "dw", "france24", "npr", "cnbc", "marketwatch", "economist", "guardian"];

// Extra feeds by app region (the `region` field in data.js). Each feed is also treated as "about the region",
// so a country item still needs its name/alias in the text.
export const REGION_FEEDS = {
  "East Asia":          ["scmp", "nikkei", "japantimes"],
  "South Asia":         ["toi", "hindu", "scmp"],
  "Southeast Asia":     ["scmp", "nikkei"],
  "Central Asia":       ["moscowtimes", "scmp"],
  "Western Europe":     ["euronews", "bbc-uk-pol"],
  "Eastern Europe":     ["moscowtimes", "meduza", "euronews"],
  "MENA":               ["almonitor", "africanews"],
  "Sub-Saharan Africa": ["africanews", "premiumtimes"],
  "South America":      ["mercopress"],
  "Central America":    ["mercopress"],
  "North America":      ["npr", "mercopress"]
};
// Country-specific additions on top of region feeds.
export const COUNTRY_FEEDS = {
  russia: ["moscowtimes", "meduza"], uk: ["bbc-uk-pol"], india: ["toi", "hindu"], nigeria: ["premiumtimes", "africanews"],
  japan: ["japantimes", "nikkei"], china: ["scmp", "nikkei"], brazil: ["mercopress"], france: ["euronews"], germany: ["euronews"]
};

// Countries the daily brief covers. id matches js/data.js. Aliases are matched case-insensitively as whole words.
export const WATCHLIST = {
  china:   { name: "China",          region: "East Asia",          aliases: ["China", "Chinese", "Beijing", "Xi Jinping", "yuan", "renminbi"] },
  usa:     { name: "United States",  region: "North America",      aliases: ["United States", "U.S.", "US economy", "Washington", "White House", "Trump", "Federal Reserve", "Congress", "Pentagon"] },
  russia:  { name: "Russia",         region: "Eastern Europe",     aliases: ["Russia", "Russian", "Moscow", "Putin", "Kremlin"] },
  japan:   { name: "Japan",          region: "East Asia",          aliases: ["Japan", "Japanese", "Tokyo", "Bank of Japan", "yen"] },
  france:  { name: "France",         region: "Western Europe",     aliases: ["France", "French", "Paris", "Macron", "Élysée"] },
  india:   { name: "India",          region: "South Asia",         aliases: ["India", "Indian", "New Delhi", "Modi", "rupee"] },
  uk:      { name: "United Kingdom", region: "Western Europe",     aliases: ["United Kingdom", "UK", "Britain", "British", "London", "Downing Street", "Bank of England", "Starmer"] },
  brazil:  { name: "Brazil",         region: "South America",      aliases: ["Brazil", "Brazilian", "Brasília", "Lula"] },
  nigeria: { name: "Nigeria",        region: "Sub-Saharan Africa", aliases: ["Nigeria", "Nigerian", "Abuja", "Lagos", "Tinubu", "naira"] },
  germany: { name: "Germany",        region: "Western Europe",     aliases: ["Germany", "German", "Berlin", "Bundesbank", "Merz", "Bundestag"] }
};

export function feedsFor(id, region) {
  const ids = new Set([...GLOBAL_FEEDS, ...(REGION_FEEDS[region] || []), ...(COUNTRY_FEEDS[id] || [])]);
  return [...ids].filter(k => FEEDS[k]);
}

// ---------- parsing ----------
const ENT = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&amp;": "&", "&nbsp;": " " };
export function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(lt|gt|quot|apos|amp|nbsp|#39);/g, m => ENT[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
export function stripHtml(s) {
  // decode twice: some feeds entity-encode their HTML (&lt;img ...&gt;) inside the description
  return decode(decode(s)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
function tag(x, names) {
  for (const t of names) {
    const m = x.match(new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">", "i"));
    if (m) return m[1];
  }
  return "";
}
// Returns [{ head, summary, url, date: Date|null }] for RSS 2.0, RDF and (basic) Atom feeds.
export function parseFeed(xml) {
  const blocks = [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)].map(m => m[0]);
  return blocks.map(b => {
    let url = decode(tag(b, ["link"])).trim();
    if (!url) { const a = b.match(/<link[^>]*href="([^"]+)"/); url = a ? a[1] : ""; }
    const d = decode(tag(b, ["pubDate", "dc:date", "published", "updated"])).trim();
    return {
      head: stripHtml(tag(b, ["title"])),
      summary: stripHtml(tag(b, ["description", "summary", "content:encoded"])).slice(0, 400),
      url,
      date: d ? new Date(d) : null
    };
  }).filter(x => x.head && x.url);
}

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whole-word match. Short all-caps aliases (US, UK, U.S.) are case-sensitive to avoid "us"/"uk" noise.
export function aliasRegex(aliases) {
  const short = a => /^[A-Z.]{2,4}$/.test(a);
  const s = aliases.filter(short), w = aliases.filter(a => !short(a));
  const sens = s.length ? new RegExp("(?<![A-Za-z])(?:" + s.map(escRe).join("|") + ")(?![A-Za-z])") : null;
  const insens = w.length ? new RegExp("\\b(?:" + w.map(escRe).join("|") + ")\\b", "i") : null;
  return { test: t => !!((insens && insens.test(t)) || (sens && sens.test(t))) };
}
export function matchesCountry(item, aliases) {
  return aliasRegex(aliases).test(item.head + " " + item.summary);
}

export const PAYWALL = id => !!(FEEDS[id] && FEEDS[id].paywall);
