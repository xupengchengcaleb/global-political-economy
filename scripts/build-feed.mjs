// Builds feed.xml (RSS 2.0) from the last 14 daily briefs, so the brief can be read in any RSS reader (Feedly, Inoreader, Apple News...).
// Run: node scripts/build-feed.mjs      Site base URL: SITE_URL env (default below).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const SITE = (process.env.SITE_URL || "https://xupengchengcaleb.github.io/global-political-economy/").replace(/\/?$/, "/");
const dir = new URL("../data/briefs/", import.meta.url);
const files = readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().slice(0, 14);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const items = files.map(f => {
  const b = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
  const html = t => esc(t).replace(/\[([^\]]+)\]/g, (m, id) => { const s = b.sources[id.replace(/&#39;/g, "'")]; return s ? ` (<a href="${esc(s.url || SITE)}">${esc(s.source)}</a>)` : ""; });
  const list = bs => "<ul>" + bs.map(x => "<li>" + html(x.text) + "</li>").join("") + "</ul>";
  const body = `<p><i>AI-written from the cited sources; unsupported bullets are removed automatically. Verify before relying on it.</i></p>${list(b.overview)}`
    + Object.entries(b.countries).filter(([, v]) => v.length).map(([id, v]) => `<h4>${esc(id.toUpperCase())}</h4>${list(v)}`).join("");
  return `<item><title>${esc(b.date + ": " + b.headline)}</title><link>${SITE}#overview</link><guid isPermaLink="false">gpe-brief-${b.date}</guid><pubDate>${new Date(b.generatedAt || b.date).toUTCString()}</pubDate><description><![CDATA[${body}]]></description></item>`;
});
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Global Political Economy: daily brief</title><link>${SITE}</link><description>AI-written, source-cited daily political-economy brief</description><language>en</language>\n${items.join("\n")}\n</channel></rss>\n`;
writeFileSync(new URL("../feed.xml", import.meta.url), xml);
console.log(`feed.xml: ${items.length} item(s)`);
