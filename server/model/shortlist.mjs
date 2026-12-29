// Shortlists from DraftKings' "k or more" ladders: likely picks and long shots of the day.
// These follow a record-led rule: a pick has to be backed by what the player has actually done this season
// and lately, not only by the model, and the model must not be clearly against it. (The public record showed
// the model alone overrates long shots; real hit rates are the steadier guide.) Pure: no Node built-ins.

export const SHORTLIST = {
  // likely: short prices the player clears most nights
  likely: { minPrice: 1.3, maxPrice: 1.75, minSeason: 0.6, minLast10: 7, modelVsNeed: 1 },
  // long shots: his season hit rate beats the price's chance by 30%+, the model is at least close (90%) and he
  // has done it at least twice in his last 10
  long: { minPrice: 3.5, maxPrice: 11, seasonVsNeed: 1.3, modelVsNeed: 0.9, minLast10: 2 },
  minGames: 12, // this season
  minMinutes: 18, // fewest minutes in any of his last 10 (bench players' minutes swing too much)
  margin: 1.05, // one-sided ladder prices carry about 5% of margin
  // a long shot is dropped when tonight's minutes are projected well under his usual (back from injury,
  // eased in): his season rate came from full minutes
  longMinRatio: 0.85,
};

const at = (pmf, k) => pmf.slice(k).reduce((s, v) => s + v, 0);

/**
 * Candidates for one player + stat.
 * values: his stat values this season in date order; mins: his minutes, same order;
 * a: the model analysis (projection.pmf, projection.minutes, projection.factors, context.absence).
 */
export function shortlistFor({ ladder, values, mins, a, modelWeight = 0.25, cfg = SHORTLIST }) {
  if (!ladder?.length || values.length < cfg.minGames) return [];
  const last10 = values.slice(-10), last10m = mins.slice(-10);
  if (Math.min(...last10m) < cfg.minMinutes) return [];
  const pmf = a.projection.pmf;
  const usual = last10m.reduce((s, m) => s + m, 0) / last10m.length;
  const minRatio = a.projection.minutes.proj / usual;
  const out = [];
  for (const x of ladder) {
    if (x.stale) continue;
    const need = 1 / x.price;
    const model = at(pmf, x.k);
    const hits = values.filter((v) => v >= x.k).length;
    const season = hits / values.length;
    const h10 = last10.filter((v) => v >= x.k).length;
    const L = cfg.likely, G = cfg.long;
    let kind = null;
    if (x.price >= L.minPrice && x.price <= L.maxPrice && season >= L.minSeason && h10 >= L.minLast10 && model >= need * L.modelVsNeed) kind = 'likely';
    else if (x.price >= G.minPrice && x.price <= G.maxPrice && season >= need * G.seasonVsNeed && model >= need * G.modelVsNeed && h10 >= G.minLast10 && minRatio >= cfg.longMinRatio) kind = 'long';
    if (!kind) continue;
    const market = need / cfg.margin;
    out.push({
      kind, k: x.k, price: x.price, need, model, chance: modelWeight * model + (1 - modelWeight) * market,
      hits, games: values.length, season, last10: h10, recent: values.slice(-5),
      why: reasons(a, minRatio), warn: warnings(a, minRatio),
    });
  }
  return out;
}

// the model's adjustments worth a sentence: anything moving his rate by 4% or more
function reasons(a, minRatio) {
  const r = [];
  for (const f of a.projection.factors || []) {
    if (Math.abs(f.value - 1) < 0.04) continue;
    if (f.key === 'venue') continue; // home or away: true of every pick, not a reason
    const pc = `${f.value > 1 ? '+' : '−'}${Math.round(Math.abs(f.value - 1) * 100)}%`;
    const m = f.key === 'defence' && /^(\w+) vs (\w+)$/.exec(f.label);
    r.push(m ? `${m[1]} ${f.value > 1 ? 'give' : 'allow fewer to'} ${m[2]}: ${pc}` : f.key === 'pace' ? `${f.value > 1 ? 'fast' : 'slow'} game ${pc}` : `${f.label} ${pc}`);
  }
  if (minRatio >= 1.08) r.push(`more minutes than usual (${Math.round(a.projection.minutes.proj)})`);
  return r.slice(0, 3);
}

function warnings(a, minRatio) {
  const w = [];
  const ab = a.context?.absence;
  if (ab?.status === 'absent' && ab.gamesMissed) w.push(`back after ${ab.gamesMissed} game${ab.gamesMissed === 1 ? '' : 's'} out: check for a minutes limit`);
  else if ((a.projection.minutes.flags || []).includes('returning')) w.push('still being eased back from injury');
  if (minRatio < 0.9) w.push(`fewer minutes than usual projected (${Math.round(a.projection.minutes.proj)})`);
  return w;
}

/**
 * Pick the lists: best first, one per player, at most perGame per game.
 * likely ranked by model chance over the price's; long shots by season hit rate over the price's.
 */
export function pickShortlists(rows, { likely = 8, long = 6, perGame = 2 } = {}) {
  const take = (xs, n, score) => {
    const seen = new Set(), games = new Map(), out = [];
    for (const x of [...xs].sort((a, b) => score(b) - score(a))) {
      if (seen.has(x.playerId) || (games.get(x.gameId) || 0) >= perGame) continue;
      seen.add(x.playerId); games.set(x.gameId, (games.get(x.gameId) || 0) + 1);
      out.push(x);
      if (out.length >= n) break;
    }
    return out;
  };
  const L = take(rows.filter((x) => x.kind === 'likely'), likely, (x) => x.model * x.price + x.season * 0.1);
  const G = take(rows.filter((x) => x.kind === 'long'), long, (x) => x.season * x.price);
  return { likely: L, long: G, treble: treble(L) };
}

/** Three likely picks from three different games: legs from one game win or lose together. */
export function treble(likely) {
  const legs = [], games = new Set();
  for (const x of likely) {
    if (games.has(x.gameId)) continue;
    games.add(x.gameId); legs.push(x);
    if (legs.length === 3) break;
  }
  if (legs.length < 3) return null;
  return { legs, price: legs.reduce((p, x) => p * x.price, 1), chance: legs.reduce((p, x) => p * x.chance, 1) };
}
