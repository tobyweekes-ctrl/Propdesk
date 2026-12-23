// Our chance = model blended with the market (cfg.modelWeight): the record showed the books' prices were the better
// guide. The market for a line is the other books' consensus, else that book's own price with its margin removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMarket } from '../server/model/evaluate.mjs';
import { DEFAULTS, mergeConfig } from '../server/model/config.mjs';

// a distribution with exactly 56% over 20.5
const pmf = Array(41).fill(0); pmf[15] = 0.44; pmf[25] = 0.56;
const sp = { pmf, mean: 20.6 };
const q = { score: 1, notes: [] };
const dk = { id: 'dk', book: 'draftkings', bookTitle: 'DraftKings', line: 20.5, over: 1.91, under: 1.91 };

test('a 6-point model edge on DraftKings alone is no longer a bet: blended with the market it is below the price', () => {
  const m = evaluateMarket(sp, [dk], q, DEFAULTS);
  const e = m.evals[0];
  assert.ok(Math.abs(e.model.over - 0.56) < 1e-9);
  const w = DEFAULTS.modelWeight;
  assert.ok(Math.abs(e.bet.over - (w * 0.56 + (1 - w) * 0.5)) < 1e-9, `${e.bet.over}`);
  assert.equal(e.side, null);
  // the old rule (model only) would have bet it
  assert.equal(evaluateMarket(sp, [dk], q, mergeConfig(DEFAULTS, { modelWeight: 1 })).evals[0].side, 'over');
});

test('your bookie paying more than the fair price is value, judged against the other books', () => {
  const sky = { id: 'p', source: 'preview', bookTitle: 'Sky', line: 20.5, over: 2.2, under: 1.67 };
  const m = evaluateMarket(sp, [dk, sky], q, DEFAULTS);
  const e = m.evals.find((x) => x.bookTitle === 'Sky');
  assert.ok(Math.abs(e.ref.over - 0.5) < 1e-9, 'market = DraftKings fair, not Sky');
  assert.equal(e.side, 'over');
  assert.ok(e.ev.over > 0.1);
});

test('no market price at all (one side only): the model alone, as before', () => {
  const m = evaluateMarket(sp, [{ id: 'x', line: 20.5, over: 2.2, under: null }], q, DEFAULTS);
  assert.ok(Math.abs(m.evals[0].bet.over - 0.56) < 1e-9);
});
