// Cross-language parity test: the browser backtesting engine must produce the
// same trades, equity curve and metrics as the python research engine for the
// shared golden fixture (tests/fixtures/ema_parity.json).
//
// The same fixture is asserted from python in tests/backend/test_research_engine.py,
// so the two engines cannot drift apart without a failing test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runEmaCrossoverBacktest } from '../../frontend/lib/quant/ema-crossover.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/ema_parity.json', import.meta.url)));
const { candles, params, expected } = fixture;

const result = runEmaCrossoverBacktest(candles, {
  fast: params.fast,
  slow: params.slow,
  stopLoss: params.stopLoss,
  takeProfit: params.takeProfit,
  positionSize: params.positionSize,
  initialCapital: params.initialCapital,
  feeBps: params.feeBps,
  slippageBps: params.slippageBps,
  annualization: params.annualization,
  dataMode: 'historical',
});

const closeTo = (actual, reference, epsilon = 1e-6) =>
  assert.ok(Math.abs(actual - reference) <= epsilon, `expected ${reference}, got ${actual}`);

test('the browser engine reproduces the golden trade ledger', () => {
  assert.equal(result.trades.length, expected.trades.length);
  result.trades.forEach((trade, index) => {
    const reference = expected.trades[index];
    assert.equal(trade.entryIndex, reference.entryIndex);
    assert.equal(trade.exitIndex, reference.exitIndex);
    assert.equal(trade.exitReason, reference.exitReason);
    closeTo(trade.entryPrice, reference.entryPrice, 1e-9);
    closeTo(trade.exitPrice, reference.exitPrice, 1e-9);
    closeTo(trade.netPnl, reference.netPnl, 1e-6);
    closeTo(trade.return, reference.return, 1e-9);
  });
});

test('the browser engine reproduces the golden equity curve', () => {
  assert.equal(result.equity.length, expected.equity.length);
  result.equity.forEach((point, index) => closeTo(point.value, expected.equity[index], 1e-6));
});

test('the browser engine reproduces the golden metrics', () => {
  for (const [key, reference] of Object.entries(expected.metrics)) {
    if (reference === null || reference === undefined) continue;
    closeTo(result[key], reference, 1e-9);
  }
});

test('the golden fixture exercises every exit path', () => {
  const reasons = new Set(result.trades.map(trade => trade.exitReason));
  for (const reason of ['stop-loss', 'take-profit', 'crossover', 'end-of-data']) {
    assert.ok(reasons.has(reason), `missing exit path: ${reason}`);
  }
});
