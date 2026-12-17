# Deck outline: Track 4 "Build It for Yourself"

5-minute talk, three parts (Introduction, Demo, Discussion). Everything in [brackets] is a result you have not measured yet: fill it in from `node scripts/eval-summary.mjs` and your own review. Do not present placeholder numbers.

## Presented slides

**1. Problem (about 1 min, 1-2 slides)**
- My problem: following politics and markets across [10] countries takes [X] minutes a day across many sites, and each outlet covers a different slice.
- Who else has it: students in political economy / international affairs, analysts, anyone tracking a country watchlist.
- What I built: a site that saves a daily snapshot (market quotes, prediction-market odds, headlines from [N] outlets) and has an LLM write a one-page brief where every claim links to its source.
- What I built first: the data layer (curated feeds + dated snapshots) before any AI, because "what changed" needs history.

**2. Demo (2-3 min, one video, link on the slide, no login)**
- Show: the home page brief for a real day, then click a citation through to the article.
- Show: the pipeline running (snapshot, then brief), including `log.csv` cost and the automatic checks.
- Show: one error you caught (a wrong or unsupported claim) and how the check or your review found it.
- Host the video unlisted (YouTube/Loom/Drive "anyone with link"). Test the link in a private window.

**3. Critical assessment (about 1-2 min, 1-3 slides)**
- How well it works: [errors found / bullets reviewed over N briefs], broken down by type (invented causal link, stale item, misread number, wrong country). Name the worst failure.
- What broke and what I changed: e.g. Guardian-only news was biased and thin, so I moved to [N] curated outlets; headline-only inputs gave shallow briefs, so I added RSS summaries.
- Cost: [$ per brief], [$ per month], model [name]; one small-vs-larger model comparison on [bad cites / unsupported numbers].
- Time saved: [X min manual] vs [Y min reading and spot-checking the brief]. Be honest if the saving is smaller than expected once checking is counted.
- Limits and risks: LLMs can state unsupported causes; unofficial Yahoo endpoint; RSS terms and paywalls; one reader's watchlist; only the sources I chose.
- Where this is heading: [your view, tied to the course: who captures the value in news summarization, why a model API is a commodity and the curated data and workflow is the part worth owning].
- What I would do next.

## Appendix (graders read it, you need not present it)
- Architecture: sources, snapshot, diff, prompt, brief, automatic checks, log.
- Full outlet list and which feeds serve which region (`scripts/sources.mjs`).
- The exact system prompt and its rules (`scripts/make-brief.mjs`).
- The full error log with examples (from `log.csv` `manual_notes`).
- Model comparison table and cost breakdown.
- Data caveats from the README (IMF figures, hand-curated conflict tracker, recalled polling numbers).

## Checklist before submitting
- [ ] At least about 10 days of real briefs, each reviewed against its sources
- [ ] Prices set to your model's real prices before quoting any cost
- [ ] Video link works while logged out
- [ ] Every number on a slide traces to `log.csv` or a stated measurement
