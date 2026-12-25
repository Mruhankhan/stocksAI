import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggressionSummary,
  buildVolumeProfile,
  cumulativeDeltaSeries,
  estimateCandleDelta,
  footprintGrid,
  liquidityNodes,
  volumeImbalance,
} from '../../frontend/lib/analysis/orderflow.js';

// Hand-computable fixture: close sits at 75% of the range -> 75% buy volume.
const candleA = { time: 60, open: 10, high: 14, low: 10, close: 13, volume: 400 };
// Close at 25% of the range -> 25% buy volume.
const candleB = { time: 120, open: 14, high: 16, low: 12, close: 13, volume: 200 };
// Zero-range candle splits evenly.
const candleFlat = { time: 180, open: 13, high: 13, low: 13, close: 13, volume: 100 };

test('estimateCandleDelta splits volume by close position in range', () => {
  const a = estimateCandleDelta(candleA);
  assert.equal(a.buyVolume, 300);
  assert.equal(a.sellVolume, 100);
  assert.equal(a.delta, 200);
  const b = estimateCandleDelta(candleB);
  assert.equal(b.buyVolume, 50);
  assert.equal(b.sellVolume, 150);
  assert.equal(b.delta, -100);
});

test('estimateCandleDelta handles zero range and rejects invalid candles', () => {
  const flat = estimateCandleDelta(candleFlat);
  assert.equal(flat.buyVolume, 50);
  assert.equal(flat.sellVolume, 50);
  assert.equal(estimateCandleDelta({ time: 1, open: 1, high: 2, low: 0.5, close: NaN, volume: 10 }), null);
  assert.equal(estimateCandleDelta({ time: 1, open: 1, high: 2, low: 0.5, close: 1, volume: -5 }), null);
});

test('cumulativeDeltaSeries accumulates running delta', () => {
  const series = cumulativeDeltaSeries([candleA, candleB]);
  assert.equal(series.length, 2);
  assert.equal(series[0].cumulative, 200);
  assert.equal(series[1].cumulative, 100);
});

test('aggressionSummary totals buy/sell volume and streaks', () => {
  const summary = aggressionSummary([candleA, candleB, candleFlat]);
  assert.equal(summary.buyVolume, 400);
  assert.equal(summary.sellVolume, 300);
  assert.equal(summary.totalVolume, 700);
  assert.equal(summary.delta, 100);
  assert.ok(Math.abs(summary.buyRatio - 400 / 700) < 1e-12);
  assert.equal(summary.maxConsecutiveBuyCandles, 1);
  assert.equal(summary.maxConsecutiveSellCandles, 1);
  assert.equal(summary.isEstimate, true);
});

test('buildVolumeProfile spreads candle volume across its range', () => {
  // Two candles spanning 10..16 with 8 buckets of 0.75 each.
  const profile = buildVolumeProfile([candleA, candleB], 8);
  assert.ok(profile);
  assert.equal(profile.bins.length, 8);
  assert.ok(Math.abs(profile.totalVolume - 600) < 1e-9);
  // Total volume must be preserved exactly.
  const summed = profile.bins.reduce((sum, bin) => sum + bin.volume, 0);
  assert.ok(Math.abs(summed - 600) < 1e-9);
  // POC must be the highest-volume bin.
  const maxBin = profile.bins.reduce((best, bin) => (bin.volume > best.volume ? bin : best));
  assert.equal(profile.poc, maxBin);
  // Value area covers at least 70% of volume and contains the POC.
  assert.ok(profile.valueArea.volumeShare >= 0.7 - 1e-9);
  assert.ok(profile.poc.mid >= profile.valueArea.low && profile.poc.mid <= profile.valueArea.high);
});

test('buildVolumeProfile handles flat range and invalid input', () => {
  const flat = buildVolumeProfile([candleFlat], 4);
  assert.equal(flat.bins.length, 1);
  assert.equal(flat.totalVolume, 100);
  assert.equal(buildVolumeProfile([], 8), null);
  assert.equal(buildVolumeProfile([candleA], 0), null);
});

test('volumeImbalance classifies bins by estimated dominance', () => {
  const profile = buildVolumeProfile([candleA], 4);
  const imbalance = volumeImbalance(profile, { strong: 0.9 });
  // Candle A closes at 75% of its own range; every bin shares that ratio.
  for (const bin of imbalance) {
    if (bin.buyVolume + bin.sellVolume > 0) assert.ok(Math.abs(bin.buyRatio - 0.75) < 1e-9);
    assert.equal(bin.classification, 'balanced');
  }
  const strongBuy = volumeImbalance(buildVolumeProfile([{ time: 1, open: 10, high: 10.4, low: 10, close: 10.4, volume: 100 }], 2), { strong: 0.9 });
  assert.ok(strongBuy.every(bin => bin.classification === 'buy-imbalanced'));
});

test('liquidityNodes flags high and low volume nodes', () => {
  const profile = buildVolumeProfile([
    { time: 1, open: 10, high: 20, low: 10, close: 10.5, volume: 500 },
    { time: 2, open: 12, high: 13, low: 11, close: 12.5, volume: 5000 },
    { time: 3, open: 16, high: 20, low: 16, close: 16.5, volume: 100 },
  ], 10);
  const nodes = liquidityNodes(profile);
  assert.ok(nodes.some(node => node.kind === 'high-volume node'));
  assert.ok(nodes.some(node => node.kind === 'low-volume node'));
  assert.ok(nodes.every(node => node.share >= 0 && node.share <= 1));
});

test('footprintGrid returns price rows and per-candle columns', () => {
  const candles = Array.from({ length: 24 }, (_, index) => ({
    time: (index + 1) * 60,
    open: 10 + (index % 5) * 0.2,
    high: 11 + (index % 5) * 0.2,
    low: 10,
    close: 10.8,
    volume: 1000,
  }));
  const grid = footprintGrid(candles, { bucketCount: 6, count: 10 });
  assert.equal(grid.columns.length, 10);
  assert.equal(grid.prices.length, 6);
  assert.ok(grid.columns.every(column => column.cells.length === 6));
  const totalVolume = grid.columns.reduce((sum, column) => sum + column.cells.reduce((s, cell) => s + cell.volume, 0), 0);
  assert.ok(Math.abs(totalVolume - 10 * 1000) < 1e-6);
  assert.equal(grid.isEstimate, true);
});
