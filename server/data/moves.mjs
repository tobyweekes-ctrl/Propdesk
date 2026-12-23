// Line moves: what DraftKings expects for each player and stat in the day's first saved snapshot against now.
// Sharp books move first after injury news; a bookie still on the old number is where the value is.
import { noVig } from '../model/odds.mjs';

// two-sided lines by player and stat: { 'id|stat': Map(line -> { line, over, under, pOver }) }
function boards(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.kind === 'ms' || !r.over || !r.under || !r.playerId) continue;
    const f = noVig(r.over, r.under);
    if (!f) continue;
    const k = `${r.playerId}|${r.stat}`;
    (out.get(k) || out.set(k, new Map()).get(k)).set(r.line, { line: r.line, over: r.over, under: r.under, pOver: f.over });
  }
  return out;
}
const mainOf = (board) => [...board.values()].reduce((b, x) => (!b || Math.abs(x.pOver - 0.5) < Math.abs(b.pOver - 0.5) ? x : b), null);
// what the market expects, roughly: the line plus how far its over is from evens, times the stat's usual spread (about
// 2.5 standard deviations of a typical starter's game). DraftKings switching its main line from 0.5 at 66% to 1.5 at
// 34% leaves this where it was; a real move shifts it.
const SPREAD = { pts: 15, reb: 7, ast: 6, fg3m: 4, pra: 20, pr: 17, pa: 17, ra: 9 };
const expected = (x, stat) => x.line + (x.pOver - 0.5) * (SPREAD[stat] || 10);

/**
 * A move: the market's expectation shifted by minShift of the stat's spread (0.15 = about 2.25 points for points,
 * a rebound, half a three): smaller shifts are often DraftKings changing which line it lists, not news.
 * Read at the same line where the board still has it, else at its new main line.
 * @returns [{ playerId, stat, from, to, dir: 'up'|'down', size }] biggest first; size in spreads
 */
export function lineMoves(earlyRows, nowRows, { minShift = 0.15 } = {}) {
  const a = boards(earlyRows), b = boards(nowRows);
  const out = [];
  for (const [k, nowBoard] of b) {
    const early = a.get(k);
    if (!early) continue;
    const stat = k.split('|')[1];
    const from = mainOf(early);
    const to = nowBoard.get(from.line) || mainOf(nowBoard);
    const shift = (expected(to, stat) - expected(from, stat)) / (SPREAD[stat] || 10);
    if (Math.abs(shift) >= minShift) out.push({ k, from, to, dir: shift > 0 ? 'up' : 'down', size: Math.abs(shift) });
  }
  return out.sort((x, y) => y.size - x.size).map(({ k, ...m }) => { const [playerId, stat] = k.split('|'); return { playerId, stat, ...m }; });
}
