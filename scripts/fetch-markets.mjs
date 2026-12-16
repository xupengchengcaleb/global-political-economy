// Fetches market snapshots (indices, commodities, FX, rates) and writes js/markets.js.
// Uses Yahoo Finance's unofficial chart endpoint: fine for a prototype, but replace with a licensed
// provider before any commercial use. Run: node scripts/fetch-markets.mjs
import { writeFileSync } from "node:fs";

const GROUPS = {
  "Equity indices": [["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["^DJI", "Dow Jones"], ["^FTSE", "FTSE 100"], ["^GDAXI", "DAX"], ["^FCHI", "CAC 40"], ["^N225", "Nikkei 225"], ["000001.SS", "Shanghai Comp."], ["^NSEI", "Nifty 50"], ["^BVSP", "Bovespa"]],
  "Commodities": [["CL=F", "WTI crude"], ["BZ=F", "Brent crude"], ["NG=F", "Natural gas"], ["GC=F", "Gold"], ["SI=F", "Silver"], ["HG=F", "Copper"], ["ZW=F", "Wheat"]],
  "Currencies": [["DX-Y.NYB", "US Dollar Index"], ["EURUSD=X", "EUR/USD"], ["USDJPY=X", "USD/JPY"], ["USDCNY=X", "USD/CNY"], ["GBPUSD=X", "GBP/USD"]],
  "Rates & risk": [["^TNX", "US 10Y yield"], ["^VIX", "VIX (fear gauge)"], ["BTC-USD", "Bitcoin"]]
};

async function quote(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=15m`, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`${sym}: HTTP ${r.status}`);
  const res = (await r.json()).chart.result[0];
  const closes = res.indicators.quote[0].close.filter(v => v != null);
  // 1-day view: intraday bars for the sparkline; change is vs the previous session's close
  const last = res.meta.regularMarketPrice ?? closes[closes.length - 1], prev = res.meta.chartPreviousClose ?? closes[0];
  return { v: +last.toFixed(4), chg: +(((last - prev) / prev) * 100).toFixed(2), spark: closes.concat(closes.length && closes.at(-1) !== last ? [last] : []).map(v => +v.toFixed(4)) };
}

const out = { asof: new Date().toISOString(), groups: {} };
for (const [g, items] of Object.entries(GROUPS)) {
  out.groups[g] = [];
  for (const [sym, name] of items) {
    try { out.groups[g].push({ sym, name, ...(await quote(sym)) }); }
    catch (e) { console.warn("skip", e.message); out.groups[g].push({ sym, name, v: null }); }
  }
}
writeFileSync(new URL("../js/markets.js", import.meta.url), "window.MARKETS = " + JSON.stringify(out) + ";\n");
console.log("wrote js/markets.js", Object.values(out.groups).flat().filter(x => x.v != null).length, "quotes");
