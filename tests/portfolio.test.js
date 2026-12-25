import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignReturns,
  benchmarkComparison,
  buildPortfolioReport,
  correlationMatrix,
  covarianceMatrix,
  diversificationStats,
  equityCurveMetrics,
  portfolioReturns,
  returnsByTime,
  riskContributions,
} from '../frontend/research/portfolio.js';

const DAY = 86400;
// 40 trading days of deterministic prices, with one sharp down day so the
// return series exercises downside deviation (Sortino) as well as Sharpe.
function series(start, dailyGain, { dipDay = 20, dipPct = 0 } = {}) {
  return Array.from({ length: 40 }, (_, index) => {
    const growth = (1 + dailyGain) ** index * (index > dipDay ? 1 + dipPct : 1);
    return {
      time: (index + 1) * DAY,
      open: start * growth,
      high: start * growth * (1 + dailyGain),
      low: start * growth,
      close: start * growth * (1 + dailyGain),
      volume: 1000,
    };
  });
}
const AAA = series(100, 0.01, { dipDay: 20, dipPct: -0.05 });  // +1%/day, -5% shock on day 21
const BBB = series(200, 0.002);  // +0.2%/day
const CCC = series(50, -0.005);  // -0.5%/day

test('returnsByTime produces close-to-close returns', () => {
  const returns = returnsByTime(AAA);
  assert.equal(returns.size, AAA.length - 1);
  assert.ok(Math.abs(returns.get(AAA[1].time) - 0.01) < 1e-12);
});

test('alignReturns intersects shared timestamps', () => {
  const partial = AAA.slice(0, 30);
  const aligned = alignReturns({ AAA: returnsByTime(partial), BBB: returnsByTime(BBB) });
  assert.equal(aligned.observations, 29);
  assert.equal(aligned.bySymbol.AAA.length, 29);
  assert.equal(aligned.bySymbol.BBB.length, 29);
  assert.ok(aligned.times.every((time, index) => index === 0 || time > aligned.times[index - 1]));
});

test('portfolioReturns weights are normalized', () => {
  const aligned = alignReturns({ AAA: returnsByTime(AAA), BBB: returnsByTime(BBB) });
  const weighted = portfolioReturns(aligned, { AAA: 3, BBB: 1 });
  // 75/25 blend of 1% and 0.2% = 0.8%/day.
  assert.ok(Math.abs(weighted[0] - (0.75 * 0.01 + 0.25 * 0.002)) < 1e-12);
  assert.throws(() => portfolioReturns(aligned, { AAA: 0, BBB: 0 }), /positive/);
});

test('equityCurveMetrics reuses the backtesting metrics engine', () => {
  const aligned = alignReturns({ AAA: returnsByTime(AAA) });
  const returns = portfolioReturns(aligned, { AAA: 1 });
  const { equity, metrics } = equityCurveMetrics(aligned.times, returns, 10000);
  // AAA: +1% daily with a -5% shock after day 20 → final = 10000 * 1.01^39 * 0.95.
  assert.ok(Math.abs(equity.at(-1).value - 10000 * 1.01 ** 39 * 0.95) < 1e-6);
  assert.equal(metrics.totalTrades, 0);
  assert.equal(metrics.winRate, null);           // no fabricated trade stats
  assert.ok(Math.abs(metrics.totalReturn - (1.01 ** 39 * 0.95 - 1)) < 1e-12);
  assert.ok(metrics.maxDrawdown > 0.04);         // the shock creates a real drawdown
  // With a single loss day in 39, the 95% historical quantile is a positive
  // return, so VaR is negative: at this confidence there is no expected loss.
  assert.ok(Number.isFinite(metrics.valueAtRisk) && metrics.valueAtRisk < 0);
  assert.ok(Number.isFinite(metrics.sortino));   // downside days exist in this series
});

test('correlation of a series with itself is 1, and opposite series is -1', () => {
  const returns = returnsByTime(AAA);
  const mirrored = new Map([...returns.entries()].map(([time, value]) => [time, -value]));
  const { correlations } = correlationMatrix({ AAA: [...returns.values()], MIR: [...mirrored.values()] });
  assert.equal(correlations.AAA.AAA, 1);
  assert.ok(Math.abs(correlations.AAA.MIR + 1) < 1e-12);
});

test('covarianceMatrix matches the correlation × sigma identity', () => {
  const aligned = alignReturns({ AAA: returnsByTime(AAA), BBB: returnsByTime(BBB), CCC: returnsByTime(CCC) });
  const { covariances, observations } = covarianceMatrix(aligned.bySymbol);
  const { correlations } = correlationMatrix(aligned.bySymbol);
  assert.equal(observations, 39);
  const sigmaA = Math.sqrt(covariances.AAA.AAA);
  const sigmaB = Math.sqrt(covariances.BBB.BBB);
  assert.ok(Math.abs(covariances.AAA.BBB - correlations.AAA.BBB * sigmaA * sigmaB) < 1e-15);
});

test('riskContributions sum to portfolio share of 1', () => {
  const aligned = alignReturns({ AAA: returnsByTime(AAA), BBB: returnsByTime(BBB), CCC: returnsByTime(CCC) });
  const { covariances } = covarianceMatrix(aligned.bySymbol);
  const weights = { AAA: 0.5, BBB: 0.3, CCC: 0.2 };
  const contributions = riskContributions(weights, covariances, Object.keys(weights));
  const total = contributions.reduce((sum, item) => sum + item.shareOfRisk, 0);
  assert.ok(Math.abs(total - 1) < 1e-12);
  const biggest = contributions.reduce((best, item) => (item.varianceContribution > best.varianceContribution ? item : best));
  // The volatile AAA position should dominate portfolio variance.
  assert.equal(biggest.symbol, 'AAA');
});

test('diversificationStats: equal-weight two uncorrelated assets gives effective N of 2', () => {
  const bySymbol = {
    AAA: Array.from({ length: 30 }, (_, index) => (index % 2 ? 0.05 : -0.05)),
    BBB: Array.from({ length: 30 }, (_, index) => (index % 2 ? -0.05 : 0.05)),
  };
  const { covariances } = covarianceMatrix(bySymbol);
  const { correlations } = correlationMatrix(bySymbol);
  const stats = diversificationStats({ AAA: 1, BBB: 1 }, covariances, correlations, ['AAA', 'BBB']);
  assert.ok(Math.abs(stats.effectivePositions - 2) < 1e-9);
  assert.ok(Math.abs(stats.hhi - 0.5) < 1e-9);
  // Perfectly anti-correlated pair: portfolio variance collapses to exactly 0.
  assert.equal(stats.portfolioVolatility, 0);
  assert.equal(stats.diversificationRatio, Infinity);
});

test('benchmarkComparison recovers beta of 1 against itself and flags alpha null-safety', () => {
  const series1 = [0.01, -0.02, 0.015, 0.005, -0.01, 0.03, -0.005, 0.02, 0.01, -0.015];
  const same = benchmarkComparison(series1, series1);
  assert.ok(Math.abs(same.beta - 1) < 1e-12);
  assert.equal(same.trackingError, 0);
  assert.ok(Number.isFinite(same.alpha));
  assert.equal(benchmarkComparison([0.01], [0.01]).beta, null);
});

test('buildPortfolioReport produces a full multi-asset report on real-shaped candles', () => {
  const report = buildPortfolioReport(
    { AAA: AAA, BBB: BBB, CCC: CCC, SPY: AAA },
    { AAA: 0.5, BBB: 0.3, CCC: 0.2 },
    { benchmarkSymbol: 'SPY' },
  );
  assert.deepEqual(report.symbols, ['AAA', 'BBB', 'CCC', 'SPY']);
  assert.equal(report.observations, 39);
  assert.equal(report.dataMode, 'historical');
  // Metrics reuse: Sharpe and Sortino must exist for this deterministic series.
  assert.ok(Number.isFinite(report.metrics.sharpe));
  assert.ok(Number.isFinite(report.metrics.sortino));
  assert.ok(report.metrics.maxDrawdown >= 0);
  // One loss day in the blend → negative 95% VaR is the honest reading.
  assert.ok(Number.isFinite(report.tailRisk.valueAtRisk));
  assert.ok(report.tailRisk.conditionalValueAtRisk >= report.tailRisk.valueAtRisk);
  // Risk contributions sum to 1.
  const share = report.riskContributions.reduce((sum, item) => sum + item.shareOfRisk, 0);
  assert.ok(Math.abs(share - 1) < 1e-9);
  // Correlation matrix is complete and diagonal = 1.
  for (const a of report.symbols) {
    assert.equal(report.correlationMatrix[a][a], 1);
    for (const b of report.symbols) assert.ok(Number.isFinite(report.correlationMatrix[a][b]));
  }
  // Position table: one row per symbol with contribution metrics.
  assert.equal(report.positions.length, 4);
  assert.ok(report.positions.every(position => Number.isFinite(position.totalReturn)));
  // Benchmark comparison against AAA (beta 1 with itself on shared returns).
  assert.ok(report.benchmark && Number.isFinite(report.benchmark.beta));
  assert.ok(report.caveats.some(caveat => caveat.includes('no trades')));
});

test('buildPortfolioReport rejects thin data instead of producing fake statistics', () => {
  assert.throws(() => buildPortfolioReport({ AAA: AAA.slice(0, 10) }, { AAA: 1 }), /shared daily observations/);
  assert.throws(() => buildPortfolioReport({}, {}), /at least one/);
});
