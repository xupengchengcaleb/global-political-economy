// Shared helpers
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function sparkline(vals, w = 120, h = 36) {
  const min = Math.min(...vals), max = Math.max(...vals), rng = max - min || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / rng) * (h - 6)]);
  const up = vals[vals.length - 1] >= vals[0];
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="spark ${up ? "up" : "down"}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const catTag = n => ({ "War & Security": "t-red", "Trade & Sanctions": "t-amber", "Policy & Politics": "t-blue", "Economy & Markets": "t-green", Other: "t-mute",
  Problem: "t-red", Breakthrough: "t-green", Politics: "t-blue", Economy: "t-amber", Geopolitics: "t-purple" }[n.cat || n.type] || "t-blue");
// Important stories (imp >= 4) first, everything else folded. Used on country pages.
function foldedNews(items, show = 4) {
  if (!items.length) return "";
  const hasRank = items.some(n => n.imp), top = hasRank ? items.filter(n => n.imp >= 4) : items.slice(0, show);
  const shown = top.length ? top.slice(0, 8) : items.slice(0, 2), rest = items.filter(n => !shown.includes(n));
  return shown.map(n => newsCard(n)).join("") + (rest.length ? `<details class="morenews"><summary>Show ${rest.length} more headline${rest.length > 1 ? "s" : ""}</summary>${rest.map(n => newsCard(n)).join("")}</details>` : "");
}
function newsCard(n, c) {
  const tag = catTag(n);
  return `<article class="news-item${n.imp >= 5 ? " imp5" : n.imp === 4 ? " imp4" : ""}">
    <div class="news-meta"><span class="tag ${tag}">${esc(n.cat || n.type)}</span>
      ${c ? `<a class="chip" href="country.html?c=${c.id}">${esc(c.code)} ${esc(c.name)}</a>` : ""}
      ${n.sample ? `<span class="sample" title="Placeholder until a live news feed is connected">sample</span>` : ""}</div>
    <h4><a href="${esc(n.url || "https://www.bing.com/news/search?q=" + encodeURIComponent(n.head))}" target="_blank" rel="noopener noreferrer">${esc(n.head)}</a></h4>
    ${n.sum ? `<p>${esc(n.sum)}</p>` : ""}
    ${n.source ? `<p class="mini">${esc(n.source)}${n.also && n.also.length ? " + also reported by " + esc(n.also.slice(0, 4).join(", ")) : ""}${n.date ? " · " + timeAgo(n.date) : ""}</p>` : ""}</article>`;
}
function timeAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
}

// Live data: poll the Worker API (js/config.js). Markets every 60s, news every hour.
// Pauses while the tab is hidden and refreshes immediately when it becomes visible again.
async function api(path) {
  const r = await fetch(window.API_BASE + path, { cache: "no-store" });
  if (!r.ok) throw new Error(path + " " + r.status);
  return r.json();
}
function poll(fn, ms) {
  if (!window.API_BASE) return;
  let last = 0;
  const tick = async () => {
    if (document.hidden || Date.now() - last < ms - 1000) return;
    last = Date.now();
    try { await fn(); } catch (e) { console.warn("live update failed", e.message); }
  };
  tick(); setInterval(tick, ms);
  document.addEventListener("visibilitychange", tick);
}
const MARKET_MS = 60 * 1000, NEWS_MS = 60 * 60 * 1000;
function liveNews(data) {
  COUNTRIES.forEach(c => {
    const items = data.countries[c.id];
    if (items && items.length && !c.fromSnapshot) c.news = items;
  });
  window.NEWS_LIVE = data.asof;
}
function topbar(active) {
  return `<header class="topbar"><div class="wrap bar">
    <a class="brand" href="index.html"><span class="logo">◈</span> Global Political Economy</a>
    <nav><a href="index.html#overview">Overview</a><a href="index.html#news">News</a><a href="index.html#markets">Markets</a>
    <a href="index.html#conflict">Conflict</a><a href="index.html#countries">Countries</a></nav>
    <input id="search" type="search" placeholder="Search countries…" autocomplete="off" aria-label="Search countries">
    <div id="results" class="results" hidden></div></div></header>`;
}
function wireSearch() {
  const inp = $("#search"), box = $("#results");
  inp.addEventListener("input", () => {
    const q = inp.value.trim().toLowerCase();
    const hits = q ? ALL.filter(c => c.name.toLowerCase().includes(q) || c.region.toLowerCase().includes(q)).slice(0, 12) : [];
    box.hidden = !q;
    box.innerHTML = hits.length ? hits.map(c => `<a href="country.html?c=${c.id}"><b>${esc(c.code)}</b> ${esc(c.name)}<span>${esc(c.region)}</span></a>`).join("") : `<div class="none">No match</div>`;
  });
  document.addEventListener("click", e => { if (!e.target.closest(".bar")) box.hidden = true; });
}
function footer() {
  return `<footer class="wrap foot">Not investment advice. Macro statistics: IMF World Economic Outlook (latest year may be an estimate); other indicators approximate and unverified. Markets: delayed snapshot from an unofficial feed. Items tagged “sample” are placeholders.</footer>`;
}

// Merge live IMF data (js/live.js) over the static fallbacks in data.js
(function mergeLive() {
  if (!window.LIVE || !window.COUNTRIES) return;
  const L = window.LIVE;
  COUNTRIES.forEach(c => {
    const l = L.countries[c.id]; if (!l) return;
    Object.assign(c.stats, l.stats);
    if (l.growth) c.growth = l.growth;
  });
  const n = COUNTRIES[0].growth.length;
  window.GROWTH_YEARS = Array.from({ length: n }, (_, i) => L.year - n + 1 + i);
})();

function marketRow(m) {
  const up = m.chg >= 0, dp = m.v >= 1000 ? 0 : m.v >= 100 ? 1 : 2;
  const val = m.v == null ? "—" : m.v.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `<div class="mrow"><span class="mname">${esc(m.name)}</span>${m.spark ? sparkline(m.spark, 70, 24) : "<span></span>"}<span class="mval">${val}</span><span class="mchg ${m.v == null ? "" : up ? "good" : "bad"}">${m.v == null ? "" : (up ? "+" : "") + m.chg.toFixed(2) + "%"}</span></div>`;
}
function conflictCard(x) {
  const sev = ["", ["Watch", "t-blue"], ["Serious", "t-amber"], ["Severe", "t-red"]][x.sev];
  const chips = x.c.map(id => { const c = COUNTRIES.find(k => k.id === id); return c ? `<a class="chip" href="country.html?c=${c.id}">${esc(c.code)}</a>` : ""; }).join(" ");
  return `<div class="risk-item"><span class="tag ${sev[1]}">${sev[0]}</span><b>${esc(x.t)}</b><div class="mini" style="font-size:14px">${esc(x.d)}</div><div style="margin-top:4px">${chips}</div></div>`;
}

// ---- GDP history chart (nominal US$ trillions, IMF WEO) ----
(function mergeHist() {
  if (!window.LIVE || !window.COUNTRIES) return;
  COUNTRIES.forEach(c => {
    const l = LIVE.countries[c.id];
    if (l && l.gdpHist) { c.gdpHist = l.gdpHist; c.growthHist = l.growthHist; }
  });
})();

function avgGrowth(h, a, b) {
  const v = []; for (let y = a; y <= b; y++) if (h[y] != null) v.push(h[y]);
  return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null;
}
// Average real growth by decade. Reported only if decades differ substantially (>= 1.5 percentage points).
function growthPeriods(c) {
  const P = [[1996, 2005], [2006, 2015], [2016, 2025]];
  const rows = P.map(([a, b]) => ({ a, b, v: avgGrowth(c.growthHist || {}, a, b) })).filter(r => r.v != null);
  const all = avgGrowth(c.growthHist || {}, 1996, 2025);
  const vals = rows.map(r => r.v);
  const spread = vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : 0;
  return { rows, all, spread, different: rows.length > 1 && spread >= 1.5 };
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function gdpChartHTML(c) {
  const g = growthPeriods(c);
  const pct = v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
  const summary = g.all == null ? "" : g.different
    ? `<p class="note"><b>Growth has changed a lot over time</b> (decade averages differ by ${g.spread.toFixed(1)} percentage points). Average real GDP growth:</p>
       <div class="card scroll"><table><thead><tr><th>Period</th>${g.rows.map(r => `<th>${r.a}–${r.b}</th>`).join("")}<th>All years</th></tr></thead>
       <tbody><tr><td>Avg. real GDP growth / yr</td>${g.rows.map(r => `<td class="${r.v >= 0 ? "good" : "bad"}">${pct(r.v)}</td>`).join("")}<td><b>${pct(g.all)}</b></td></tr></tbody></table></div>`
    : `<p class="note">Average real GDP growth has been fairly steady: <b>${pct(g.all)} per year</b> across the years available (decade averages within ${g.spread.toFixed(1)} percentage points of each other).</p>`;
  return `<div class="card">
    <div class="charthead"><div><b>Total GDP, 1996–${LIVE ? LIVE.year : 2025}</b><div class="mini">Nominal, US$ trillions</div></div>
      <div class="seg"><button data-scale="lin" class="on">Linear</button><button data-scale="log">Log</button></div></div>
    <div class="chartwrap"><svg id="gdpsvg" viewBox="0 0 900 340" role="img" aria-label="Total GDP since 1996"></svg><div id="gdptip" class="tip" hidden></div></div>
    <p class="note" style="margin-bottom:0">Nominal GDP in US dollars moves with exchange rates, not just output, so devaluations (Russia 2014 and 2022, Nigeria 2023, Japan since 2012) show up as drops. IMF figures for the latest years may be estimates.</p>
  </div>${summary}`;
}
function drawGdpChart(c, scale) {
  const svg = $("#gdpsvg"), W = 900, H = 340, L = 56, R = 14, T = 14, B = 28;
  const years = Object.keys(c.gdpHist).map(Number).sort((a, b) => a - b), vals = years.map(y => c.gdpHist[y]);
  const log = scale === "log", maxV = niceMax(Math.max(...vals));
  const minV = log ? Math.pow(10, Math.floor(Math.log10(Math.min(...vals)))) : 0;
  const lo = log ? Math.log10(minV) : 0, hi = log ? Math.log10(maxV) : maxV;
  const X = i => L + (i / (years.length - 1)) * (W - L - R);
  const Y = v => T + (1 - ((log ? Math.log10(v) : v) - lo) / (hi - lo)) * (H - T - B);
  let ticks = [];
  if (log) for (let p = Math.log10(minV); p <= Math.log10(maxV) + 1e-9; p++) ticks.push(Math.pow(10, p));
  else for (let i = 0; i <= 4; i++) ticks.push((maxV / 4) * i);
  const fmt = v => v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1).replace(".0", "") : v.toFixed(2).replace(/0+$/, "");
  const line = vals.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join(" ");
  const base = Y(log ? minV : 0);
  svg.innerHTML =
    ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="gl"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">$${fmt(t)}T</text>`).join("") +
    years.map((y, i) => y % 5 === 0 || i === years.length - 1 ? `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" class="ax">${y}</text>` : "").join("") +
    `<path d="${line} L${X(years.length - 1)} ${base} L${X(0)} ${base} Z" class="area"/><path d="${line}" class="ln" vector-effect="non-scaling-stroke"/>` +
    `<line id="gx" y1="${T}" y2="${H - B}" class="cross" hidden/><circle id="gc" r="4" class="dotc" hidden/>`;
  const tip = $("#gdptip"), gx = $("#gx"), gc = $("#gc"), wrap = svg.parentElement;
  svg.onmousemove = e => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(years.length - 1, Math.round(((px - L) / (W - L - R)) * (years.length - 1))));
    const y = years[i], v = vals[i], gr = c.growthHist && c.growthHist[y];
    gx.setAttribute("x1", X(i)); gx.setAttribute("x2", X(i)); gc.setAttribute("cx", X(i)); gc.setAttribute("cy", Y(v));
    gx.removeAttribute("hidden"); gc.removeAttribute("hidden");
    tip.hidden = false;
    tip.innerHTML = `<b>${y}</b><br>GDP $${v >= 1 ? v.toFixed(2) : v.toFixed(3)}T${gr != null ? `<br>Real growth <span class="${gr >= 0 ? "good" : "bad"}">${gr >= 0 ? "+" : ""}${gr}%</span>` : ""}`;
    const left = (X(i) / W) * wrap.clientWidth;
    tip.style.left = Math.min(Math.max(left, 60), wrap.clientWidth - 60) + "px";
  };
  svg.onmouseleave = () => { tip.hidden = true; gx.setAttribute("hidden", ""); gc.setAttribute("hidden", ""); };
}
function initGdpChart(c) {
  if (!c.gdpHist) return;
  drawGdpChart(c, "lin");
  document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".seg button").forEach(x => x.classList.toggle("on", x === b));
    drawGdpChart(c, b.dataset.scale);
  }));
}

// ---- All countries: the full-profile 10 plus a light, data-driven page for the rest ----
window.ALL = WORLD.map(w => {
  const full = COUNTRIES.find(c => c.id === w.id);
  if (full) { full.region = w.region; full.iso3 = w.iso3; full.deep = true; return full; }
  const l = (window.LIVE && LIVE.countries[w.id]) || { stats: {} };
  const p = (window.LITE && LITE[w.id]) || null;
  return {
    id: w.id, iso3: w.iso3, name: w.name, code: w.code, region: w.region, light: !p, deep: false,
    stats: l.stats, growth: l.growth || [], gdpHist: l.gdpHist, growthHist: l.growthHist, news: [],
    ...(p || {}),
    summary: p ? p.summary : `${w.name} is in ${w.region}. This page shows live macro data from the IMF, current headlines and prediction markets.`
  };
});
// Curated headlines (scripts/fetch-headlines.mjs, rebuilt daily from ~20 outlets). The Worker is only a fallback for countries without any.
(function mergeHeadlines() {
  const H = window.HEADLINES; if (!H) return;
  ALL.forEach(c => { const it = H.items[c.id]; if (it && it.length) { c.news = it; c.fromSnapshot = true; } });
  window.NEWS_LIVE = H.asof; window.NEWS_SRC = "snapshot"; window.NEWS_OUTLETS = H.feeds.length;
})();
const byId = id => ALL.find(c => c.id === id);
// stat value or an em dash when the indicator isn't available
const statVal = (c, d) => (c.stats[d.k] == null ? "—" : d.fmt(c.stats[d.k]));

// ---- Party support ----
const PALETTE = ["#4c9aff", "#ff5a5f", "#1fd17a", "#f5b83d", "#a78bfa", "#2dd4bf", "#f472b6"];
function supportHTML(c) {
  const s = window.SUPPORT && SUPPORT[c.id]; if (!s) return "";
  if (s.none) return `<h3>Party support</h3><div class="card"><p class="mini" style="font-size:14px;margin:0">${esc(s.none)}</p></div>`;
  const shown = s.parties.reduce((a, p) => a + p[1], 0), other = Math.max(0, 100 - shown);
  const segs = s.parties.map((p, i) => ({ n: p[0], v: p[1], col: PALETTE[i % PALETTE.length] }));
  if (other >= 0.5) segs.push({ n: "Other / not shown", v: +other.toFixed(1), col: "var(--line)" });
  return `<h3>Approximate party support</h3>
  <div class="card">
    <div class="stack" role="img" aria-label="Party support">${segs.map(x => `<div style="width:${x.v}%;background:${x.col}" title="${esc(x.n)} ${x.v}%"></div>`).join("")}</div>
    <div class="legend">${segs.map(x => `<div><span class="sw" style="background:${x.col}"></span>${esc(x.n)}<b>${x.v}%</b></div>`).join("")}</div>
    <p class="note" style="margin:10px 0 0">${esc(s.basis)}</p>
  </div>`;
}

// ---- Prediction markets (Polymarket via the Worker) ----
const fmtVol = v => v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + v;
const fmtEnd = iso => new Date(iso).toLocaleDateString(undefined, { month: "short", year: "numeric" });
function predCard(e) {
  return `<div class="pmcard"><div class="pmhead"><a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a>
    <span class="mini">${fmtVol(e.volume)} traded · resolves ${fmtEnd(e.end)}</span></div>
    ${e.outcomes.slice(0, 4).map(o => `<div class="pmrow"><span class="pmlab">${esc(o.label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(o.p * 100)}%;background:var(--blue)"></div></div><b>${(o.p * 100).toFixed(o.p < 0.1 ? 1 : 0)}%</b></div>`).join("")}</div>`;
}
const PM_ALIAS = { usa: ["United States", "united states|u.s.|america"], uk: ["United Kingdom UK", "united kingdom|britain|british|u.k."], tur: ["Turkey", "turkey|türkiye|turkiye|turkish"], are: ["UAE", "uae|united arab emirates"], kor: ["South Korea", "korea"], cod: ["Congo", "congo"], cze: ["Czech", "czech"] };
function pmTerms(c) {
  const a = PM_ALIAS[c.id]; if (a) return a;
  const base = c.name.replace(/^The /, "").toLowerCase();
  return [c.name.replace(/^The /, ""), base];
}
const PM_TO = "2027-12-31";
function eventsHTML(c) {
  const ev = (window.EVENTS && EVENTS[c.id]) || [];
  if (!ev.length) return "";
  return `<div class="events">${ev.map((e, i) => `<div class="card evt"><div class="evwhen">${esc(e.when)}</div><b>${esc(e.t)}</b>
    <div class="mini" style="font-size:14px;margin:2px 0 8px">${esc(e.d)}</div><div class="pm" id="pm${i}"><span class="mini">${window.API_BASE ? "Checking prediction markets…" : "Prediction-market feed not connected."}</span></div></div>`).join("")}</div>`;
}
async function loadEventOdds(c) {
  const ev = (window.EVENTS && EVENTS[c.id]) || [];
  await Promise.all(ev.map(async (e, i) => {
    const box = $("#pm" + i); if (!box) return;
    try {
      const j = await api(`/predictions?q=${encodeURIComponent(e.q)}&must=${encodeURIComponent(e.must)}&n=1&from=2027-01-02&to=${PM_TO}`);
      box.innerHTML = j.events.length ? predCard(j.events[0]) : `<span class="mini">No active prediction market found for this event.</span>`;
    } catch { box.innerHTML = `<span class="mini">Prediction-market data unavailable right now.</span>`; }
  }));
}
async function loadCountryMarkets(c) {
  const box = $("#cmarkets"); if (!box) return;
  const [q, must] = pmTerms(c);
  const j = await api(`/predictions?q=${encodeURIComponent(q)}&must=${encodeURIComponent(must)}&n=6&to=${PM_TO}`);
  box.innerHTML = j.events.length ? j.events.map(predCard).join("") : `<p class="mini" style="margin:0">No active prediction markets mention ${esc(c.name)} right now.</p>`;
}

// Country flag image (flagcdn.com). Emoji flags don't render on Windows, so use images.
function flagImg(c) {
  const iso = String(c.code || "").toLowerCase();
  if (!iso) return "<span></span>";
  return `<img class="flag" src="https://flagcdn.com/w80/${iso}.png" srcset="https://flagcdn.com/w160/${iso}.png 2x" width="40" alt="Flag of ${esc(c.name)}" loading="lazy" onerror="this.style.display='none'">`;
}
