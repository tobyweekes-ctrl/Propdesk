// Market consensus, the way a careful bettor builds it (see the DCRACKS guide): every book's two-sided price on the
// exact same line with its margin removed, then the median across books, so one odd price counts for little.
// Only fresh prices with both sides count, and under minBooks the consensus is shown but marked not reliable.
// Each book's own price is judged against the other books only: including it would pull the yardstick toward it.
import { noVig } from './odds.mjs';

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * @param lines  bookmaker lines for one player and stat: { book, bookTitle, line, over, under, rawOver?, rawUnder?, stale? }
 * @returns null, or { line, n, reliable, over, under, books: [title], byBook: [{ book, over, under, others,
 *   othersOver, evOver, evUnder }] } for the line most books price (ties: the one priced closest to evens)
 */
export function marketConsensus(lines, { minBooks = 3 } = {}) {
  const usable = lines.filter((l) => !l.stale && l.over && l.under && l.source !== 'preview' && l.source !== 'manual')
    .map((l) => ({ ...l, fair: noVig(l.rawOver ?? l.over, l.rawUnder ?? l.under) }));
  if (!usable.length) return null;
  const byLine = new Map();
  for (const l of usable) (byLine.get(l.line) || byLine.set(l.line, []).get(l.line)).push(l);
  const [line, group] = [...byLine.entries()].sort(([, a], [, b]) => b.length - a.length
    || Math.abs(median(a.map((x) => x.fair.over)) - 0.5) - Math.abs(median(b.map((x) => x.fair.over)) - 0.5))[0];
  const over = median(group.map((l) => l.fair.over));
  const byBook = group.map((l) => {
    const rest = group.filter((x) => x !== l);
    const othersOver = rest.length ? median(rest.map((x) => x.fair.over)) : null;
    return {
      book: l.bookTitle || l.book, over: l.over, under: l.under, others: rest.length, othersOver,
      // expected return of this book's price if the other books are right
      evOver: othersOver == null ? null : othersOver * l.over - 1,
      evUnder: othersOver == null ? null : (1 - othersOver) * l.under - 1,
    };
  });
  return { line, n: group.length, reliable: group.length >= minBooks, over, under: 1 - over, books: group.map((l) => l.bookTitle || l.book), byBook };
}
