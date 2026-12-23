// Line moves: DraftKings' main line for each player and stat, first price of the day against now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineMoves } from '../server/data/moves.mjs';

const r = (playerId, stat, line, over, under, extra = {}) => ({ playerId, stat, kind: 'ou', line, over, under, book: 'draftkings', ...extra });

test('a clear move in the line (3 points on a points line) is a move; small price wobbles are not', () => {
  const early = [r('1', 'pts', 20.5, 1.91, 1.91), r('2', 'reb', 8.5, 1.91, 1.91)];
  const now = [r('1', 'pts', 23.5, 1.91, 1.91), r('2', 'reb', 8.5, 1.95, 1.87)];
  const m = lineMoves(early, now);
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].playerId, m[0].stat, m[0].from.line, m[0].to.line, m[0].dir], ['1', 'pts', 20.5, 23.5, 'up']);
});

test('the same line with a big price swing is a move too (15+ points of no-vig chance)', () => {
  assert.equal(lineMoves([r('3', 'ast', 5.5, 1.91, 1.91)], [r('3', 'ast', 5.5, 1.6, 2.35)]).length, 0); // ~10 points: no
  const m = lineMoves([r('3', 'ast', 5.5, 1.91, 1.91)], [r('3', 'ast', 5.5, 1.35, 3.2)]);
  assert.equal(m.length, 1);
  assert.equal(m[0].dir, 'up'); // the over got shorter: the market expects more
  assert.ok(m[0].to.pOver - m[0].from.pOver > 0.15);
});

test('the main line is the two-sided one closest to evens; milestones and one-sided prices are ignored', () => {
  const early = [r('4', 'pts', 18.5, 1.6, 2.4), r('4', 'pts', 19.5, 1.9, 1.9), { playerId: '4', stat: 'pts', kind: 'ms', line: 20, over: 2.1 }];
  const now = [r('4', 'pts', 19.5, 1.9, 1.9), r('4', 'pts', 20.5, 2.3, 1.65)];
  assert.equal(lineMoves(early, now).length, 0);
  assert.equal(lineMoves(early, []).length, 0); // gone from the board: not a move
});

test('alternative lines swapping places as the "main" one is not a move: the same line is compared', () => {
  const early = [r('5', 'fg3m', 0.5, 1.45, 2.8), r('5', 'fg3m', 1.5, 2.8, 1.45)];
  // small changes make 1.5 the line closest to evens now: still no real move at either line
  const now = [r('5', 'fg3m', 0.5, 1.5, 2.6), r('5', 'fg3m', 1.5, 2.5, 1.55)];
  assert.equal(lineMoves(early, now).length, 0);
  // the same board but the 1.5 over shortened a lot: a real move, read at the same line
  const moved = lineMoves(early, [r('5', 'fg3m', 0.5, 1.15, 5.5), r('5', 'fg3m', 1.5, 1.9, 1.9)]);
  assert.equal(moved.length, 1);
  assert.equal(moved[0].dir, 'up');
});

test('DraftKings switching its main line without changing the expectation is not a move', () => {
  // 0.5 at 66% early, only 1.5 at 34% now: the market still expects about one three
  assert.equal(lineMoves([r('6', 'fg3m', 0.5, 1.45, 2.8)], [r('6', 'fg3m', 1.5, 2.8, 1.45)]).length, 0);
  // 3.5 at 58% -> 4.5 at 45%: about the same expectation too
  assert.equal(lineMoves([r('7', 'fg3m', 3.5, 1.62, 2.25)], [r('7', 'fg3m', 4.5, 2.09, 1.72)]).length, 0);
});
