# Global Political Economy

Static site tracking markets, commodities, conflict, trade tensions and GDP, politics and prediction markets for 173 countries.

- `index.html` – macro home page; `country.html?c=<id>` – country article
- `js/data.js` – country content; `js/conflicts.js` – hand-curated conflict tracker (review regularly)
- `js/live.js` – IMF WEO macro data, `js/markets.js` – market snapshot (both auto-generated)
- `scripts/` – `node scripts/fetch-imf.mjs`, `node scripts/fetch-markets.mjs`
- `.github/workflows/refresh-data.yml` – daily refresh (template: `.github/workflows/refresh-data.yml`)

Notes: GDP are an illustrative editorial index. Market data uses an unofficial Yahoo endpoint (prototype only). News items marked "sample" are placeholders.

## Daily brief (Gen AI)

`scripts/sources.mjs` (curated RSS outlets per region, watchlist) → `scripts/fetch-snapshot.mjs` (saves `data/snapshots/<date>.json`: quotes, Polymarket odds, headlines + RSS summaries) → `scripts/make-brief.mjs` (diffs against the previous snapshot, asks Claude to write from only those facts with `[id]` citations, runs automatic citation/number checks) → `data/briefs/<date>.json`, `js/brief.js` (shown on the home page) and `data/briefs/log.csv` (cost, tokens, source diversity, checks, plus blank manual-review columns to fill in for the assessment).

```
node scripts/fetch-snapshot.mjs
ANTHROPIC_API_KEY=... node scripts/make-brief.mjs      # --dry-run prints the prompt without calling the API
```
Market sparklines and change are now 1-day (15-minute bars).

Site headlines: `node scripts/fetch-headlines.mjs` writes `js/headlines.js` (all countries, ~20 outlets, rebuilt daily). The Worker's news is only a fallback for countries with no curated headlines.

News ranking: `node scripts/rank-news.mjs` asks the LLM to score each new headline 1-5 for importance and categorise it (cached per URL in `data/news-scores.json`); the site shows importance 4-5 first and folds the rest. The brief generator drops any bullet whose citations, numbers, country names or status words ("former") are not supported by the cited sources.
