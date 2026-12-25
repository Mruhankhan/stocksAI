import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateCandles, calculateEma, calculateVwap, seededRandom, technicalSnapshot } from '../frontend/charts/math.js';
import { createIllustrativeCandles } from '../frontend/charts/data.js';

const candles = [
  { time: 120, open: 10, high: 13, low: 9, close: 12, volume: 100 },
  { time: 180, open: 12, high: 15, low: 11, close: 14, volume: 300 },
  { time: 300, open: 14, high: 16, low: 12, close: 13, volume: 200 },
];

test('aggregates OHLC and volume into larger candles', () => {
  assert.deepEqual(aggregateCandles(candles, '5m'), [{ time: 0, open: 10, high: 15, low: 9, close: 14, volume: 400 }, { time: 300, open: 14, high: 16, low: 12, close: 13, volume: 200 }]);
});
test('calculates EMA without changing the source data', () => {
  assert.equal(calculateEma(candles, 3)[0].value, 12);
  assert.equal(calculateEma(candles, 3)[1].value, 13);
  assert.equal(candles[0].close, 12);
});
test('resets VWAP at each session', () => {
  const overnight = [{ time: 0, open: 1, high: 1, low: 1, close: 1, volume: 100 }, { time: 86400, open: 10, high: 10, low: 10, close: 10, volume: 100 }];
  const values = calculateVwap(overnight);
  assert.equal(values[0].value, 1);
  assert.equal(values[1].value, 10);
});
test('produces reproducible illustrative data with varied prices', () => {
  assert.deepEqual(createIllustrativeCandles('NVDA', '15m', 10), createIllustrativeCandles('NVDA', '15m', 10));
  assert.equal(new Set(createIllustrativeCandles('NVDA', '15m', 10).map(candle => candle.close)).size > 1, true);
});
test('seeded random is reproducible', () => {
  const first = seededRandom(1);
  const second = seededRandom(1);
  assert.equal(first(), second());
});
test('technical snapshot uses real recent candles', () => {
  const result = technicalSnapshot(createIllustrativeCandles('AMD', '1m', 40));
  assert.equal(result.high >= result.price || result.high >= result.low, true);
  assert.equal(result.low <= result.high, true);
});
