import test from 'node:test';
import assert from 'node:assert/strict';
import { alignedDailyReturns, correlationMatrix, buildPortfolioReport, benchmarkComparison } from '../../frontend/lib/portfolio.js';

const candle = (day, close) => ({ time: day * 86400, close });

test('requires both endpoints and limits the sample after alignment', () => {
  const complete = [1, 2, 3, 4, 5, 6].map(i => candle(i, i + 1));
  const missing = complete.filter((_, i) => i !== 3).reverse();
  const input = new Map([['A', complete], ['B', missing]]);
  const aligned = alignedDailyReturns(input);
  assert.deepEqual(aligned.times, [2, 3, 6].map(day => day * 86400));
  assert.deepEqual(aligned.bySymbol.A, aligned.bySymbol.B);
  const recent = alignedDailyReturns(input, 2);
  assert.equal(recent.observations, 2);
  assert.deepEqual(recent.bySymbol.A, aligned.bySymbol.A.slice(-2));
  assert.equal(recent.startTime, 2 * 86400);
});

test('invalid closes invalidate both adjacent returns and empty series have no sample', () => {
  for (const invalid of [0, -1, NaN, Infinity, null]) {
    const candles = [candle(1, 5), candle(2, invalid), candle(3, 6)];
    assert.equal(alignedDailyReturns([['A', candles]]).observations, 0);
  }
  assert.equal(alignedDailyReturns([]).observations, 0);
});

test('constant, missing and short samples have no fabricated diagonal', () => {
  for (const sample of [[1], [], [0.1, 0.1, 0.1], [1, NaN, 2]]) {
    const { correlations } = correlationMatrix({ A: sample, B: [1, 2, 3] });
    assert.equal(correlations.A.A, null);
    assert.equal(correlations.A.B, null);
    assert.equal(correlations.B.B, 1);
  }
});

test('beta uses relative scale and active risk is centered', () => {
  const returns = [.01, -.02, .03, .01];
  const scaled = benchmarkComparison(returns.map(value => 2 * value), returns);
  assert.equal(scaled.beta, 2);
  assert.equal(scaled.correlation, 1);
  assert.ok(benchmarkComparison(returns.map(value => value + .01), returns).trackingError < 1e-12);
});

test('benchmark compounds only matched intervals even with gaps inside history', () => {
  const all = Array.from({ length: 35 }, (_, day) => candle(day + 1, 100 + day ** 2));
  const partial = all.filter((_, i) => i !== 10);
  const report = buildPortfolioReport({ A: partial, SPY: all }, { A: 1 });
  assert.equal(report.observations, 32);
  assert.equal(report.benchmark.trackingError, 0);
  assert.equal(report.benchmark.benchmarkTotalReturn, report.benchmark.portfolioTotalReturn);
});
