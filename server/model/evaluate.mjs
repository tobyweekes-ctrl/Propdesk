// Turn a stat distribution + a bookmaker line into probabilities, edge, EV and a verdict.
import { lineProbs } from './distributions.mjs';
import { noVig, expectedValue, parsePrice } from './odds.mjs';
import { statValue } from '../stats.mjs';
import { marketConsensus } from './consensus.mjs';

/**
 * Data-quality score in [0, 1] with plain-English notes. Lowers confidence, never flips a side.
 */
export function quality(ctx, minutes) {
  let q = 1;
  const notes = [];
  const n = ctx.logs.length;
  if (minutes.flags.includes('no-history')) { q -= 0.5; notes.push('no game history'); }
  else if (n < 10) { q -= 0.3; notes.push(`only ${n} games in the last two seasons`); }
  else if (n < 30) { q -= 0.15; notes.push(`only ${n} games in the last two seasons`); }
  if (ctx.curRows.length < 5) { q -= 0.1; notes.push(`${ctx.curRows.length} games this season (leaning on last season)`); }
  if (ctx.traded) { q -= 0.1; notes.push('changed team'); }
  if (minutes.restricted) { q -= 0.25; notes.push('minutes restriction risk after absence'); }
  if (ctx.teammatesOut.length >= 2) { q -= 0.1; notes.push(`${ctx.teammatesOut.length} rotation teammates out`); }
  if (minutes.sd / Math.max(1, minutes.proj) > 0.3) { q -= 0.15; notes.push('volatile minutes'); }
  return { score: Math.max(0, Math.round(q * 100) / 100), notes };
}

/**
 * @param sp  output of projectStat
 * @param l   { line, over, under, book?, bookTitle? } prices in any format parsePrice accepts
 * @param q   quality() output
 * @param ref the market's no-vig chance of the over for this line ({ over }), from the other books; defaults to this
 *            line's own two-sided price with the margin removed
 */
export function evaluateLine(sp, l, q, cfg, ref = null) {
  const over = parsePrice(l.over), under = parsePrice(l.under);
  const line = Number(l.line);
  const p = lineProbs(sp.pmf, line);
  // the market prices exclude pushes, so compare against the model's no-push probabilities
  const noPush = p.over + p.under;
  const cond = { over: p.over / noPush, under: p.under / noPush };
  const fair = noVig(over, under, { method: cfg.devig, assumedMargin: cfg.assumedMargin });
  // the market's view of this line: the other books if we have them, else this price itself with its margin removed
  const mkt = ref?.over != null ? { over: ref.over, under: 1 - ref.over } : fair && !fair.estimated ? fair : null;
  // edge: the model against the market
  const edge = {
    over: mkt ? cond.over - mkt.over : fair?.over != null ? cond.over - fair.over : null,
    under: mkt ? cond.under - mkt.under : fair?.under != null ? cond.under - fair.under : null,
  };
  // our chance: the model blended with the market (cfg.modelWeight), the market having been the better guide
  const w = cfg.modelWeight ?? 1;
  const bet = mkt && w < 1 ? { over: w * cond.over + (1 - w) * mkt.over } : { over: cond.over };
  bet.under = 1 - bet.over;
  const ev = { over: expectedValue(bet.over * noPush, p.push, over), under: expectedValue(bet.under * noPush, p.push, under) };

  const sides = ['over', 'under'].filter((s) => edge[s] != null);
  const best = sides.sort((a, b) => edge[b] - edge[a])[0] || null;
  // a price that hasn't changed for hours can't be trusted as tonight's price, so it can't be the pick
  const passes = best && !l.stale && edge[best] >= cfg.threshold && ev[best] >= cfg.minEv;
  const disagree = Boolean(best && mkt && edge[best] > cfg.marketDisagreement);
  const side = passes && !disagree ? best : null;
  let confidence = null;
  if (side) {
    const r = edge[side] / cfg.threshold;
    confidence = r >= 2.5 && q.score >= 0.7 ? 'HIGH' : r >= 1.5 && q.score >= 0.5 ? 'MEDIUM' : 'LOW';
  }
  return {
    id: l.id ?? null, book: l.book || null, bookTitle: l.bookTitle || l.book || null, source: l.source || null,
    bestOver: Boolean(l.bestOver), bestUnder: Boolean(l.bestUnder),
    line, over, under,
    model: { over: p.over, under: p.under, push: p.push },
    bet, ref: mkt, fair, edge, ev,
    verdict: side ? side.toUpperCase() : disagree ? 'CHECK' : 'PASS',
    stale: Boolean(l.stale), ageMin: l.ageMin ?? null,
    side, confidence, disagree,
    leanSide: best, leanEdge: best ? edge[best] : null,
  };
}

/** Evaluate every line; the headline is the recommended line with the highest EV. */
export function evaluateMarket(sp, lines, q, cfg) {
  // market consensus: the median no-vig chance across books on the most-priced line (server/model/consensus.mjs)
  const consensus = marketConsensus(lines, { minBooks: cfg.consensusMinBooks });
  // each line's market: the other books at that line (a book in the consensus is judged without itself; your own
  // line against all of them), else nothing (its own price stands in)
  const refFor = (l) => {
    if (!consensus || l.line !== consensus.line) return null;
    const own = l.source !== 'manual' && l.source !== 'preview' && consensus.byBook.find((b) => b.book === (l.bookTitle || l.book));
    if (own) return own.others ? { over: own.othersOver } : null;
    return { over: consensus.over };
  };
  const evals = lines.map((l) => evaluateLine(sp, l, q, cfg, refFor(l)));
  // a line being typed in (preview) is shown on its own; it never becomes the headline
  const real = evals.filter((e) => e.source !== 'preview');
  const recs = real.filter((e) => e.side);
  // headline: the best genuine pick; otherwise the closest line (a CHECK line is shown as a warning)
  const headline = recs.sort((a, b) => b.ev[b.side] - a.ev[a.side])[0]
    || real.filter((e) => !e.stale).sort((a, b) => (b.leanEdge ?? -1) - (a.leanEdge ?? -1))[0]
    || real[0] || null;
  return { evals, headline, consensus };
}

/** Hit rate against an exact line over recent windows and this season. */
export function hitRates(logs, stat, line, currentSeason) {
  const calc = (rows) => {
    const vals = rows.map((r) => statValue(r, stat));
    const over = vals.filter((v) => v > line).length;
    const under = vals.filter((v) => v < line).length;
    return { n: rows.length, over, under, push: rows.length - over - under, rate: rows.length ? over / rows.length : null, avg: rows.length ? vals.reduce((a, b) => a + b, 0) / rows.length : null };
  };
  const season = logs.filter((r) => r.season === currentSeason);
  const prev = logs.filter((r) => r.season !== currentSeason);
  return {
    last5: calc(logs.slice(-5)),
    last10: calc(logs.slice(-10)),
    last20: calc(logs.slice(-20)),
    season: calc(season),
    lastSeason: calc(prev.filter((r) => r.season === prev.at(-1)?.season)),
  };
}
