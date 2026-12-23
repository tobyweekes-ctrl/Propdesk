// Market consensus (the DCRACKS method): each book's two-sided price with its margin removed, the median across
// books on the exact same line, at least 3 books, and a book's own price judged against the others only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketConsensus } from '../server/model/consensus.mjs';

const L = (book, line, over, under, extra = {}) => ({ book, bookTitle: book, line, over, under, ...extra });

test('median of the no-vig over chance across books on the same line', () => {
  const c = marketConsensus([L('FanDuel', 20.5, 1.893, 1.847), L('DraftKings', 20.5, 1.833, 1.943), L('Pinnacle', 20.5, 1.885, 1.855)]);
  assert.equal(c.line, 20.5);
  assert.equal(c.n, 3);
  assert.equal(c.reliable, true);
  assert.ok(Math.abs(c.over - 0.496) < 0.001, `${c.over}`); // the guide's LaVine example: 49.60%
  assert.ok(Math.abs(c.over + c.under - 1) < 1e-12);
});

test('stale and one-sided prices are left out; fewer than 3 books is not reliable', () => {
  const c = marketConsensus([L('A', 6.5, 2.1, 1.68), L('B', 6.5, 2.06, null), L('C', 6.5, 2.02, 1.735, { stale: true })]);
  assert.equal(c.n, 1);
  assert.equal(c.reliable, false);
  assert.equal(marketConsensus([]), null);
});

test('the line with the most books wins; other lines are not mixed in', () => {
  const c = marketConsensus([L('A', 13.5, 1.9, 1.9), L('B', 13.5, 1.85, 1.95), L('C', 13.5, 1.95, 1.85), L('D', 14.5, 2.05, 1.75)]);
  assert.equal(c.line, 13.5);
  assert.equal(c.n, 3);
});

test('a book is judged against the others: its edge over the consensus without it', () => {
  const lines = [L('A', 28.5, 1.75, 2.05), L('B', 28.5, 1.71, 2.09), L('C', 28.5, 1.67, 2.13), L('Local', 28.5, 1.85, 1.95)];
  const c = marketConsensus(lines);
  const local = c.byBook.find((b) => b.book === 'Local');
  // without Local the median over chance is B's 55%; at 1.85 that is +1.75% expected value (the guide's example)
  assert.ok(Math.abs(local.othersOver - 0.55) < 0.001, `${local.othersOver}`);
  assert.ok(Math.abs(local.evOver - (0.55 * 1.85 - 1)) < 0.002, `${local.evOver}`);
  assert.equal(local.others, 3);
});
