import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRsi,
  findSwings,
  floorPivots,
  mtfSnapshot,
  supportResistanceLevels,
} from '../../frontend/lib/analysis/levels.js';

function rampCandles(count = 60) {
  // Zig-zag between 100 and 110: known swing structure.
  const candles = [];
  for (let index = 0; index < count; index += 1) {
    const up = Math.floor(index / 5) % 2 === 0;
    const base = up ? 100 + (index % 5) * 2 : 110 - (index % 5) * 2;
    candles.push({
      time: (index + 1) * 3600,
      open: base,
      high: base + 0.5,
      low: base - 0.5,
      close: base + (up ? 0.4 : -0.4),
      volume: 1000 + index * 10,
    });
  }
  return candles;
}

test('findSwings detects alternating highs and lows', () => {
  const candles = rampCandles(30);
  const swings = findSwings(candles, 3);
  assert.ok(swings.length >= 4);
  const highs = swings.filter(swing => swing.type === 'high');
  const lows = swings.filter(swing => swing.type === 'low');
  assert.ok(highs.every(swing => swing.price > 108));
  assert.ok(lows.every(swing => swing.price < 102));
});

test('supportResistanceLevels clusters swings and roles vs last close', () => {
  const candles = rampCandles(60);
  const { levels, nearestSupport, nearestResistance } = supportResistanceLevels(candles, { lookback: 3, tolerance: 0.01 });
  assert.ok(levels.length >= 2);
  assert.ok(levels.every(level => level.touches >= 1));
  const last = candles.at(-1).close;
  if (nearestSupport) assert.ok(nearestSupport.price <= last);
  if (nearestResistance) assert.ok(nearestResistance.price >= last);
});

test('floorPivots reproduces the classic formulas', () => {
  const pivots = floorPivots({ time: 100, high: 30, low: 20, close: 25 });
  assert.ok(Math.abs(pivots.pivot - 25) < 1e-12);
  assert.ok(Math.abs(pivots.r1 - 30) < 1e-12);
  assert.ok(Math.abs(pivots.s1 - 20) < 1e-12);
  assert.ok(Math.abs(pivots.r2 - 35) < 1e-12); // P + range
  assert.ok(Math.abs(pivots.s2 - 15) < 1e-12); // P - range
  assert.ok(Math.abs(pivots.r3 - 40) < 1e-12); // H + 2(P - L)
  assert.ok(Math.abs(pivots.s3 - 10) < 1e-12); // L - 2(H - P)
  assert.equal(floorPivots(null), null);
  assert.equal(floorPivots({ time: 1, high: NaN, low: 1, close: 1 }), null);
});

test('calculateRsi matches a hand-computed constant-gain series', () => {
  // 15 candles rising by exactly 1: RSI must saturate at 100.
  const candles = Array.from({ length: 16 }, (_, index) => ({ time: index * 60, close: 10 + index, high: 11, low: 10, open: 10 }));
  const rsi = calculateRsi(candles, 14);
  assert.equal(rsi[0].value, null);
  assert.equal(rsi[14].value, 100);
  assert.equal(rsi.at(-1).value, 100);
  // Falling series saturates at 0.
  const falling = candles.map(candle => ({ ...candle, close: 30 - candle.close }));
  assert.equal(calculateRsi(falling, 14).at(-1).value, 0);
  // Too few candles -> all null.
  assert.ok(calculateRsi(candles.slice(0, 5), 14).every(point => point.value === null));
});

test('mtfSnapshot aligns trends and reports mixed/bullish alignment', () => {
  const rising = rampCandles(40).map((candle, index) => ({ ...candle, close: 100 + index, high: 101 + index, low: 99 + index, open: 100 + index }));
  const falling = rising.map(candle => ({ ...candle, close: 300 - candle.close, high: 300 - candle.low, low: 300 - candle.high, open: 300 - candle.open }));
  const snapshot = mtfSnapshot({ '5m': rising, '1h': rising, '1D': falling });
  assert.equal(snapshot.frames.length, 3);
  assert.equal(snapshot.alignment, 'mixed');
  assert.equal(snapshot.bullishFrames, 2);
  assert.equal(snapshot.bearishFrames, 1);
  const allBull = mtfSnapshot({ '5m': rising, '1h': rising });
  assert.equal(allBull.alignment, 'bullish');
  const thin = mtfSnapshot({ '5m': rising.slice(0, 5) });
  assert.equal(thin.frames[0].available, false);
  assert.equal(thin.frames[0].reason, 'insufficient candles');
  assert.equal(mtfSnapshot({}).alignment, 'unknown');
});
