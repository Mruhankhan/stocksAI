import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDrawdown,
  calculateMetrics,
  dailyPeriodicEquity,
  estimateRiskOfRuin,
  historicalTailRisk,
  periodicReturns,
} from '../../frontend/lib/quant/metrics.js';

const closeTo = (actual, expected, epsilon = 1e-9, message = '') =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);

test('dailyPeriodicEquity keeps only the last mark of each UTC day', () => {
  const equity = [
    { time: 0, value: 100 },
    { time: 3600, value: 101 },
    { time: 86400, value: 110 },
    { time: 90000, value: 111 },
  ];
  const daily = dailyPeriodicEquity(equity);
  assert.deepEqual(daily.map(point => point.value), [101, 111]);
  assert.deepEqual(daily.map(point => point.day), [0, 86400]);
});

test('periodicReturns anchor the first return to initial capital', () => {
  const returns = periodicReturns([{ time: 0, value: 1000 }, { time: 86400, value: 1100 }, { time: 172800, value: 990 }], 1000);
  closeTo(returns[0], 0, 1e-12, 'first return is flat against the anchor');
  closeTo(returns[1], 0.1, 1e-12, 'second return');
  closeTo(returns[2], -0.1, 1e-12, 'third return');
  assert.equal(returns.length, 3);
});

test('calculateDrawdown reports the deepest peak-to-trough decline', () => {
  const equity = [
    { time: 0, value: 100 },
    { time: 86400, value: 120 },
    { time: 172800, value: 90 },
    { time: 259200, value: 110 },
  ];
  const drawdown = calculateDrawdown(equity, 100);
  closeTo(drawdown.maxDrawdown, 0.25, 1e-12, 'max drawdown');
  assert.equal(drawdown.maxDrawdownStart, 86400);
  assert.equal(drawdown.maxDrawdownEnd, 172800);
});

test('historicalTailRisk matches the historical quantile and tail mean', () => {
  const returns = [-0.3, 0.1, -0.2, 0.05, -0.1, 0.2, -0.05, 0.15, 0.25, -0.15, 0.1, -0.25, 0.05, -0.05, 0.1, 0.2, -0.1, 0.05, 0.15, -0.2];
  const at95 = historicalTailRisk(returns, 0.95);
  closeTo(at95.valueAtRisk, 0.3, 1e-12, 'VaR 95');
  closeTo(at95.conditionalValueAtRisk, 0.3, 1e-12, 'CVaR 95');
  const at80 = historicalTailRisk(returns, 0.8);
  closeTo(at80.valueAtRisk, 0.2, 1e-12, 'VaR 80');
  closeTo(at80.conditionalValueAtRisk, 0.2375, 1e-12, 'CVaR 80');
  assert.deepEqual(historicalTailRisk([], 0.95), { valueAtRisk: 0, conditionalValueAtRisk: 0 });
});

test('estimateRiskOfRuin handles degenerate inputs and the positive-edge formula', () => {
  const noTrades = estimateRiskOfRuin({ winRate: 0, averageWin: 0, averageLoss: 0, totalTrades: 0, riskPerTrade: 0.01 });
  assert.equal(noTrades.riskOfRuin.estimate, null);
  assert.equal(noTrades.riskOfRuin.isEstimate, true);
  assert.equal(noTrades.riskOfRuin.guarantee, false);
  const noLosses = estimateRiskOfRuin({ winRate: 1, averageWin: 5, averageLoss: 0, totalTrades: 10, riskPerTrade: 0.01 });
  assert.equal(noLosses.riskOfRuin.estimate, 0);
  const negativeEdge = estimateRiskOfRuin({ winRate: 0.2, averageWin: 1, averageLoss: 2, totalTrades: 10, riskPerTrade: 0.01 });
  assert.equal(negativeEdge.riskOfRuin.estimate, 1);
  const positive = estimateRiskOfRuin({ winRate: 0.6, averageWin: 2, averageLoss: 1, totalTrades: 100, riskPerTrade: 0.02 });
  const edge = 0.6 - 0.4 / 2;
  closeTo(positive.riskOfRuin.estimate, Math.min(1, ((1 - edge) / (1 + edge)) ** 50), 1e-12, 'formula');
});

test('recovery factor and dollar drawdown match hand-computed values', () => {
  const equity = [
    { time: 0, value: 1000 },
    { time: 86400, value: 1200 },
    { time: 172800, value: 900 },
    { time: 259200, value: 1080 },
  ];
  const metrics = calculateMetrics({ equity, dailyEquity: equity, trades: [], initialCapital: 1000, startTime: 0, endTime: 259200, exposure: 0 });
  closeTo(metrics.maxDrawdown, 0.25, 1e-12, 'fractional drawdown');
  closeTo(metrics.maxDollarDrawdown, 300, 1e-9, 'dollar drawdown');
  closeTo(metrics.recoveryFactor, 80 / 300, 1e-12, 'net profit over dollar drawdown');
  assert.equal(metrics.maxDrawdownStart, 86400);
  assert.equal(metrics.maxDrawdownEnd, 172800);
});

test('volatility is risk-free-rate independent while Sharpe is not', () => {
  const moving = [{ time: 0, value: 1000 }, { time: 86400, value: 1100 }, { time: 172800, value: 990 }];
  const base = { equity: moving, dailyEquity: moving, trades: [], initialCapital: 1000, startTime: 0, endTime: 172800, exposure: 0 };
  const atZero = calculateMetrics(base);
  const atFive = calculateMetrics({ ...base, riskFreeRate: 0.05 });
  closeTo(atZero.volatility, atFive.volatility, 1e-12, 'volatility invariance');
  assert.ok(atFive.sharpe < atZero.sharpe, 'positive risk-free rate must lower Sharpe');
});

test('calculateMetrics reports null, never fabricated zeros, without trades', () => {
  const flat = [{ time: 0, value: 1000 }, { time: 86400, value: 1000 }];
  const metrics = calculateMetrics({ equity: flat, dailyEquity: flat, trades: [], initialCapital: 1000, startTime: 0, endTime: 86400, exposure: 0 });
  assert.equal(metrics.winRate, null);
  assert.equal(metrics.profitFactor, null);
  assert.equal(metrics.expectancy, null);
  assert.equal(metrics.expectancyReturn, null);
  assert.equal(metrics.averageWin, null);
  assert.equal(metrics.averageLoss, null);
  assert.equal(metrics.averageWinReturn, null);
  assert.equal(metrics.averageLossReturn, null);
  assert.equal(metrics.recoveryFactor, null);
  assert.equal(metrics.maxConsecutiveLosses, 0);
  assert.equal(metrics.riskOfRuin.estimate, null);
});

test('calculateMetrics reproduces hand-computed trade and risk statistics', () => {
  const dailyEquity = [
    { time: 0, value: 1000 },
    { time: 86400, value: 1100 },
    { time: 172800, value: 990 },
    { time: 259200, value: 1089 },
  ];
  const trades = [
    { netPnl: 100, return: 0.1 },
    { netPnl: -110, return: -0.1 },
    { netPnl: 209, return: 0.19 },
  ];
  const metrics = calculateMetrics({
    equity: dailyEquity,
    dailyEquity,
    trades,
    initialCapital: 1000,
    startTime: 0,
    endTime: 259200,
    exposure: 0.5,
  });
  assert.equal(metrics.finalCapital, 1089);
  closeTo(metrics.totalReturn, 0.089, 1e-12, 'total return');
  closeTo(metrics.winRate, 2 / 3, 1e-12, 'win rate');
  closeTo(metrics.profitFactor, 309 / 110, 1e-12, 'profit factor');
  closeTo(metrics.expectancy, 199 / 3, 1e-12, 'dollar expectancy');
  closeTo(metrics.expectancyReturn, 0.19 / 3, 1e-12, 'percent expectancy');
  closeTo(metrics.averageWin, 154.5, 1e-12, 'average win');
  closeTo(metrics.averageLoss, 110, 1e-12, 'average loss');
  closeTo(metrics.averageWinReturn, 0.145, 1e-12, 'average win return');
  closeTo(metrics.averageLossReturn, 0.1, 1e-12, 'average loss return');
  assert.equal(metrics.maxConsecutiveLosses, 1);
  assert.equal(metrics.consecutiveLosses, 0);
  assert.equal(metrics.totalTrades, 3);
  closeTo(metrics.maxDrawdown, 0.1, 1e-12, 'drawdown');
  closeTo(metrics.maxDollarDrawdown, 110, 1e-9, 'dollar drawdown');
  closeTo(metrics.recoveryFactor, 89 / 110, 1e-9, 'recovery factor');
  assert.equal(metrics.maxDrawdownStart, 86400);
  assert.equal(metrics.maxDrawdownEnd, 172800);
  closeTo(metrics.valueAtRisk, 0.1, 1e-12, 'VaR');
  closeTo(metrics.conditionalValueAtRisk, 0.1, 1e-12, 'CVaR');
  assert.equal(metrics.var, metrics.valueAtRisk);
  assert.equal(metrics.cvar, metrics.conditionalValueAtRisk);
  assert.equal(metrics.exposure, 0.5);
  // Excess-return Sharpe/Sortino against a zero risk-free rate, annualized by sqrt(252).
  // Returns are [0, 0.1, -0.1, 0.1]: the first equity mark equals initial capital.
  const mean = 0.1 / 4;
  const returns = [0, 0.1, -0.1, 0.1];
  const deviation = Math.sqrt(returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1));
  closeTo(metrics.sharpe, mean / deviation * Math.sqrt(252), 1e-9, 'sharpe');
  const downside = Math.sqrt(returns.reduce((sum, value) => sum + Math.min(0, value) ** 2, 0) / (returns.length - 1));
  closeTo(metrics.sortino, mean / downside * Math.sqrt(252), 1e-9, 'sortino');
  closeTo(metrics.volatility, deviation * Math.sqrt(252), 1e-9, 'volatility');
  assert.ok(metrics.riskOfRuin.isEstimate);
});

test('calculateMetrics keeps CAGR null-safe and risk-free-rate aware', () => {
  const flat = [{ time: 0, value: 1000 }, { time: 86400, value: 1000 }];
  const metrics = calculateMetrics({ equity: flat, dailyEquity: flat, trades: [], initialCapital: 1000, startTime: 0, endTime: 86400, exposure: 0 });
  assert.equal(metrics.sharpe, null);
  assert.equal(metrics.sortino, null);
  assert.equal(metrics.cagr, 0);
  assert.equal(metrics.profitFactor, null);
  const moving = [{ time: 0, value: 1000 }, { time: 86400, value: 1100 }, { time: 172800, value: 990 }];
  const withRate = calculateMetrics({
    equity: moving,
    dailyEquity: moving,
    trades: [],
    initialCapital: 1000,
    startTime: 0,
    endTime: 172800,
    exposure: 0,
    riskFreeRate: 0.05,
  });
  const periodicRate = 1.05 ** (1 / 252) - 1;
  closeTo(withRate.sharpe, -periodicRate / 0.1 * Math.sqrt(252), 1e-9, 'risk-free rate shifts Sharpe down');
});
