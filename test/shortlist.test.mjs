import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortlistFor, pickShortlists, treble } from '../server/model/shortlist.mjs';

// a pmf where P(X >= k) is easy to read: mass spread evenly over 0..19 (P(X >= k) = (20 - k) / 20)
const flat = Array.from({ length: 20 }, () => 0.05);
const analysis = (extra = {}) => ({
  projection: { pmf: flat, minutes: { proj: 32, flags: [] }, factors: [{ key: 'mates', label: 'Teammates out', value: 1.1 }, { key: 'venue', label: 'Home', value: 1.05 }] },
  context: { absence: null }, ...extra,
});
const mins = Array(20).fill(32);

test('long shot: season record beats the price, model close, done it lately', () => {
  // 17+ at 5.0 needs 20%; model P(>=17) = 15%, under 90% of 20%: the model is against it
  const values = [...Array(12).fill(10), 17, 18, 17, 17, 17, 10, 18, 10].concat([]);
  const ladder = [{ k: 17, price: 5.0 }];
  const out = shortlistFor({ ladder, values, mins, a: analysis() });
  // model 15% < 0.9 x 20% = 18%: the model is against it, so no pick
  assert.equal(out.length, 0);
  const out2 = shortlistFor({ ladder: [{ k: 16, price: 5.0 }], values, mins, a: analysis() });
  assert.equal(out2.length, 1);
  assert.equal(out2[0].kind, 'long');
  assert.equal(out2[0].hits, 6);
  assert.deepEqual(out2[0].why, ['Teammates out +10%']);
  // our chance blends a quarter model with the price's chance less its margin
  assert.ok(Math.abs(out2[0].chance - (0.25 * 0.2 + 0.75 * (0.2 / 1.05))) < 1e-9);
});

test('likely: short price he clears most nights', () => {
  const values = Array(20).fill(8).map((v, i) => (i % 4 === 0 ? 3 : v)); // 15 of 20 at 4+
  const out = shortlistFor({ ladder: [{ k: 4, price: 1.5 }], values, mins, a: analysis() });
  assert.equal(out[0].kind, 'likely');
});

test('bench minutes, too few games, stale prices and eased-in minutes are left out', () => {
  const values = Array(20).fill(8);
  const ladder = [{ k: 4, price: 1.5 }];
  assert.equal(shortlistFor({ ladder, values, mins: [...mins.slice(1), 12], a: analysis() }).length, 0);
  assert.equal(shortlistFor({ ladder, values: values.slice(0, 8), mins: mins.slice(0, 8), a: analysis() }).length, 0);
  assert.equal(shortlistFor({ ladder: [{ ...ladder[0], stale: true }], values, mins, a: analysis() }).length, 0);
  // a long shot needs his usual minutes: back from injury at 20 of his usual 32 is dropped, with or without a ladder hit
  const big = [15, 15, ...Array(12).fill(5), 15, 16, 15, 5, 16, 5]; // 6 of 20 at 15+ (30%) beats 5.0's 20% by 30%+
  const eased = analysis(); eased.projection.minutes.proj = 20;
  assert.equal(shortlistFor({ ladder: [{ k: 15, price: 5 }], values: big, mins, a: eased }).length, 0);
  assert.equal(shortlistFor({ ladder: [{ k: 15, price: 5 }], values: big, mins, a: analysis() }).length, 1);
});

test('warns when he is back from missed games', () => {
  const values = Array(20).fill(8);
  const a = analysis({ context: { absence: { status: 'absent', gamesMissed: 3 } } });
  const out = shortlistFor({ ladder: [{ k: 4, price: 1.5 }], values, mins, a });
  assert.match(out[0].warn[0], /back after 3 games out/);
});

test('lists: one per player, two per game; treble needs three games', () => {
  const row = (playerId, gameId, kind, model, price) => ({ playerId, gameId, kind, model, price, season: 0.7, chance: 0.6 });
  const rows = [row('a', 'g1', 'likely', 0.7, 1.5), row('a', 'g1', 'likely', 0.8, 1.4), row('b', 'g1', 'likely', 0.7, 1.5), row('c', 'g1', 'likely', 0.9, 1.5),
    row('d', 'g2', 'likely', 0.6, 1.6), row('e', 'g3', 'likely', 0.6, 1.6)];
  const { likely, treble: t } = pickShortlists(rows);
  assert.deepEqual(likely.map((x) => x.playerId), ['c', 'a', 'd', 'e']);
  assert.deepEqual(t.legs.map((x) => x.playerId), ['c', 'd', 'e']);
  assert.ok(Math.abs(t.price - 1.5 * 1.6 * 1.6) < 1e-9);
  assert.equal(treble(likely.slice(0, 2)), null);
});

import { mergeShortlist, gradeShortlists } from '../server/model/shortlist.mjs';

const pick = (o) => ({ kind: 'long', playerId: 'p1', name: 'A', team: 'AAA', opp: 'BBB', home: true, gameId: 'g1', tipoff: '2026-12-29T00:00:00Z', stat: 'reb', k: 10, price: 5, need: 0.2, model: 0.2, chance: 0.19, hits: 8, games: 20, last10: 3, ...o });

test('shortlist archive: saved once at the first price, nothing added after tip-off', () => {
  let a = mergeShortlist({}, { likely: [], long: [pick()], treble: null }, '2026-12-28T20:00:00Z');
  a = mergeShortlist(a, { likely: [], long: [pick({ price: 7 })], treble: null }, '2026-12-28T22:00:00Z');
  assert.equal(a.picks['p1|reb|10'].price, 5);
  a = mergeShortlist(a, { likely: [], long: [pick({ playerId: 'p2' })], treble: null }, '2026-12-29T01:00:00Z');
  assert.equal(Object.keys(a.picks).length, 1);
});

test('shortlist grading: k or more wins, did-not-play is void, treble needs every leg', () => {
  const logs = { p1: [{ date: '2026-12-28', reb: 11 }], p2: [{ date: '2026-12-28', reb: 3 }], p3: [] };
  const L = { today: '2026-12-29', playerLogs: (id) => logs[id] || [], teamDates: new Map([['AAA', ['2026-12-28']]]) };
  const legs = [pick(), pick({ playerId: 'p2', kind: 'likely', k: 4, price: 1.5 }), pick({ playerId: 'p3' })];
  const days = { '2026-12-28': { picks: Object.fromEntries(legs.map((x) => [x.playerId, x])), treble: { legs: legs.slice(0, 2), price: 7.5, chance: 0.1 } } };
  const r = gradeShortlists(L, days);
  assert.deepEqual([r.long.won, r.long.settled, r.likely.won, r.likely.settled], [1, 1, 0, 1]);
  assert.equal(r.long.roi, 4);
  assert.equal(r.recent.find((g) => g.playerId === 'p3').result, 'void');
  assert.equal(r.trebles[0].result, 'loss');
});
