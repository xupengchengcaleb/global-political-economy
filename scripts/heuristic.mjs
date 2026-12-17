// Keyword baseline for headline importance (1-5). Used as the fallback when no LLM is available, and as the
// BASELINE in scripts/eval-ranking.mjs: the LLM ranking must beat this to be worth its cost.
export const CATS = ["War & Security", "Trade & Sanctions", "Policy & Politics", "Economy & Markets", "Other"];
export function heuristic(head) {
  const t = head.toLowerCase();
  const has = re => re.test(t);
  if (has(/(war\b|invasion|missile|airstrike|air strike|troops|ceasefire|nuclear|bombing|offensive|killed in|attack on|hostage|coup)/)) return { imp: 5, cat: CATS[0] };
  if (has(/(tariff|trade war|trade deal|free trade|sanction|export control|embargo|trade agreement)/)) return { imp: 5, cat: CATS[1] };
  if (has(/(central bank|interest rate|rate hike|rate cut|inflation|recession|gdp|imf|world bank|bank of (japan|england)|federal reserve|\bfed\b)/)) return { imp: 4, cat: CATS[3] };
  if (has(/(election|parliament|summit|g20|g7|treaty|law|legislation|budget|president|prime minister|minister|supreme court|policy)/)) return { imp: 3, cat: CATS[2] };
  if (has(/(stocks|shares|oil prices|markets|currency|bond|economy|trade|exports|imports|investment)/)) return { imp: 3, cat: CATS[3] };
  if (has(/(football|soccer|cricket|olympic|nba|film|album|celebrity|recipe|fashion|christmas|weather|zoo|festival)/)) return { imp: 1, cat: CATS[4] };
  return { imp: 2, cat: CATS[4] };
}

