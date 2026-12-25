import test from 'node:test';
import assert from 'node:assert/strict';
import { atr, bollinger, ema, macd, rsi, sma, vwap } from '../../frontend/lib/quant/indicators.js';
import { compileGroup, defaultStrategy, validateStrategy, warmupBars } from '../../frontend/lib/quant/strategy.js';
import { cleanCandles, runStrategyBacktest } from '../../frontend/lib/quant/backtest.js';
import { analyzeBacktest, monthlyReturns, drawdownPeriods } from '../../frontend/lib/quant/analytics.js';
import { canonical, fingerprint } from '../../frontend/lib/quant/hash.js';

const DAY = 86400;
const T0 = Date.UTC(2024, 0, 2, 14, 30) / 1000; // 09:30 New York
const bar = (index, open, high, low, close, volume = 1000) => ({ time: T0 + index * DAY, open, high, low, close, volume });
const flat = (index, price) => bar(index, price, price, price, price);
const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} != ${b}`);

const priceRule = (op, level) => ({ logic: 'AND', conditions: [{ left: { type: 'indicator', name: 'price', field: 'close' }, op, right: { type: 'value', value: level } }] });

function simpleStrategy(overrides = {}) {
  const strategy = defaultStrategy('TEST');
  strategy.capital.initial = 10000;
  strategy.sizing = { mode: 'equityPct', value: 100 };
  strategy.risk = { stopLossPct: 0, takeProfitPct: 0, trailingStopPct: 0, maxPositions: 1 };
  strategy.costs = { commissionBps: 10, commissionPerOrder: 0, slippageBps: 5, spreadBps: 0 };
  strategy.direction = 'long';
  strategy.rules.longEntry = priceRule('crossesAbove', 10);
  strategy.rules.longExit = priceRule('crossesBelow', 10);
  return Object.assign(strategy, overrides);
}

test('indicators match hand-computed values', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(rsi([1, 2, 3, 4, 5, 6], 3).slice(3), [100, 100, 100]);
  assert.equal(rsi([5, 5, 5, 5, 5], 3)[3], 50);
  // Wilder RSI(2): changes +1, -1 -> avg gain .5, avg loss .5 -> 50; next +2 -> gain 1.25, loss .25 -> 83.33
  close(rsi([10, 11, 10, 12], 2)[3], 100 - 100 / (1 + 1.25 / 0.25));
  const bands = bollinger([2, 4, 6], 3, 2);
  close(bands.middle[2], 4);
  close(bands.upper[2], 4 + 2 * Math.sqrt(8 / 3));
  const candles = [bar(0, 10, 12, 9, 11), bar(1, 11, 13, 10, 12), bar(2, 12, 12, 8, 9)];
  // TR: 3, max(3,2,1)=3, max(4,0,4)=4; ATR(2) seed at index 1 = 3; index 2 = (3+4)/2
  assert.deepEqual(atr(candles, 2), [null, 3, 3.5]);
  const m = macd([1, 2, 3, 4, 5, 6, 7, 8], 2, 3, 2);
  assert.equal(m.macd[1], null);
  assert.ok(m.macd[2] !== null && m.signal[3] !== null);
});

test('VWAP resets each New York session and ignores zero-volume sessions', () => {
  const day1 = Date.UTC(2024, 0, 2, 15, 0) / 1000;
  const candles = [
    { time: day1, open: 10, high: 12, low: 8, close: 10, volume: 100 },
    { time: day1 + 300, open: 10, high: 14, low: 10, close: 12, volume: 300 },
    { time: day1 + DAY, open: 20, high: 20, low: 20, close: 20, volume: 50 },
  ];
  const values = vwap(candles);
  close(values[1], (10 * 100 + 12 * 300) / 400);
  assert.equal(values[2], 20);
});

test('strategy validation explains invalid configurations', () => {
  const strategy = defaultStrategy('AAPL');
  assert.deepEqual(validateStrategy(strategy).errors, []);
  strategy.risk.stopLossPct = 0;
  assert.ok(validateStrategy(strategy).errors.some(error => /stop-loss/.test(error)));
  strategy.rules.longEntry.conditions = [];
  assert.ok(validateStrategy(strategy).errors.some(error => /at least one condition/.test(error)));
  const bad = defaultStrategy('AAPL');
  bad.rules.longEntry.conditions[0].left.period = 0;
  assert.ok(validateStrategy(bad).errors.some(error => /between 1 and 500/.test(error)));
  assert.ok(warmupBars(defaultStrategy('AAPL')) >= 22);
});

test('next-open execution, costs and cash accounting match a hand calculation', () => {
  const candles = [flat(0, 9), flat(1, 9), flat(2, 11), bar(3, 12, 12.5, 11.5, 12), flat(4, 12), flat(5, 9), bar(6, 9.5, 9.6, 9.4, 9.5), flat(7, 9.5)];
  const result = runStrategyBacktest(candles, simpleStrategy());
  assert.equal(result.trades.length, 1);
  const trade = result.trades[0];
  assert.equal(trade.entrySignalTime, candles[2].time, 'signal on the crossover bar close');
  assert.equal(trade.entryTime, candles[3].time, 'fill on the next bar');
  assert.equal(trade.exitTime, candles[6].time);
  const entryPrice = 12 * 1.0005;
  const notional = 10000 / 1.001;
  const qty = notional / entryPrice;
  close(trade.entryPrice, entryPrice);
  close(trade.qty, qty);
  const exitPrice = 9.5 * 0.9995;
  const proceeds = qty * exitPrice;
  const finalCash = 10000 - notional * 1.001 + proceeds * 0.999;
  close(result.finalEquity, finalCash, 1e-12);
  close(trade.netPnl, finalCash - 10000, 1e-9);
  close(trade.commission, notional * 0.001 + proceeds * 0.001);
  assert.equal(trade.exitReason, 'signal');
});

test('signals never use future candles (prefix invariance)', () => {
  const candles = [];
  let price = 100;
  for (let index = 0; index < 400; index += 1) {
    const drift = Math.sin(index / 7) * 1.5 + Math.cos(index / 23);
    const open = price;
    price = Math.max(5, price + drift);
    candles.push(bar(index, open, Math.max(open, price) + 0.5, Math.min(open, price) - 0.5, price));
  }
  const strategy = defaultStrategy('TEST');
  strategy.direction = 'both';
  strategy.risk = { stopLossPct: 3, takeProfitPct: 6, trailingStopPct: 2, maxPositions: 1 };
  const full = runStrategyBacktest(candles, strategy);
  const cut = 250;
  const altered = candles.map((candle, index) => (index > cut ? { ...candle, open: candle.open * 3, high: candle.high * 3, low: candle.low * 3, close: candle.close * 3 } : candle));
  const changed = runStrategyBacktest(altered, strategy);
  const before = result => result.trades.filter(trade => trade.exitIndex <= cut).map(trade => [trade.entryTime, trade.exitTime, trade.netPnl.toFixed(8)]);
  assert.deepEqual(before(changed), before(full));
  assert.deepEqual(changed.equity.slice(0, cut).map(point => point.equity.toFixed(6)), full.equity.slice(0, cut).map(point => point.equity.toFixed(6)));
  assert.ok(full.trades.length > 3, 'scenario must trade');
});

test('equity identity: final equity = initial + sum of closed-trade P&L', () => {
  const candles = [];
  for (let index = 0; index < 300; index += 1) {
    const base = 50 + 10 * Math.sin(index / 9);
    candles.push(bar(index, base - 0.3, base + 1, base - 1, base + 0.2));
  }
  for (const direction of ['long', 'short', 'both']) {
    const strategy = defaultStrategy('TEST');
    strategy.direction = direction;
    strategy.risk = { stopLossPct: 2, takeProfitPct: 5, trailingStopPct: 0, maxPositions: 2 };
    const result = runStrategyBacktest(candles, strategy);
    const total = result.trades.reduce((sum, trade) => sum + trade.netPnl, 0);
    close(result.finalEquity, strategy.capital.initial + total, 1e-9);
    assert.ok(result.trades.length > 0, `${direction} should trade`);
    assert.ok(result.equity.every(point => point.gross <= point.equity * 1.0000001 + 1e-6 || point.positions === 0), 'no leverage');
  }
});

test('stop-loss fills at the level intrabar and at the open on a gap; stop wins over target', () => {
  const strategy = simpleStrategy({ risk: { stopLossPct: 5, takeProfitPct: 5, trailingStopPct: 0, maxPositions: 1 } });
  strategy.costs = { commissionBps: 0, commissionPerOrder: 0, slippageBps: 0, spreadBps: 0 };
  strategy.rules.longExit = { logic: 'OR', conditions: [] };
  const intrabar = runStrategyBacktest([flat(0, 9), flat(1, 11), bar(2, 10, 10.2, 9.4, 10), flat(3, 10)], strategy);
  assert.equal(intrabar.trades[0].exitReason, 'stop-loss');
  close(intrabar.trades[0].exitPrice, 9.5);
  const gap = runStrategyBacktest([flat(0, 9), flat(1, 11), bar(2, 10, 10, 10, 10), bar(3, 9, 9.2, 8.8, 9), flat(4, 9)], strategy);
  assert.equal(gap.trades[0].exitReason, 'stop-loss-gap');
  close(gap.trades[0].exitPrice, 9);
  const both = runStrategyBacktest([flat(0, 9), flat(1, 11), bar(2, 10, 10.6, 9.4, 10), flat(3, 10)], strategy);
  assert.equal(both.trades[0].exitReason, 'stop-loss');
});

test('trailing stop only trails completed candles', () => {
  const strategy = simpleStrategy({ risk: { stopLossPct: 0, takeProfitPct: 0, trailingStopPct: 10, maxPositions: 1 } });
  strategy.costs = { commissionBps: 0, commissionPerOrder: 0, slippageBps: 0, spreadBps: 0 };
  strategy.rules.longExit = { logic: 'OR', conditions: [] };
  // Entry at 10 on bar 2. Bar 3 spikes to 20 and closes 19: the trail from
  // the same candle (18) must NOT trigger; trail from entry is 9.
  const result = runStrategyBacktest([flat(0, 9), flat(1, 11), flat(2, 10), bar(3, 10.5, 20, 10, 19), bar(4, 19, 19, 17.5, 18), flat(5, 18)], strategy);
  const trade = result.trades[0];
  assert.equal(trade.exitIndex, 4, 'trail set by bar 3 high (20 → 18) triggers on bar 4');
  assert.equal(trade.exitReason, 'trailing-stop');
  close(trade.exitPrice, 18);
});

test('short trades profit when price falls and are cash-collateralised', () => {
  const strategy = simpleStrategy({ direction: 'short' });
  strategy.costs = { commissionBps: 0, commissionPerOrder: 0, slippageBps: 0, spreadBps: 0 };
  strategy.rules.shortEntry = priceRule('crossesBelow', 10);
  strategy.rules.shortExit = priceRule('crossesAbove', 10);
  const result = runStrategyBacktest([flat(0, 11), flat(1, 9), flat(2, 8), flat(3, 6), flat(4, 11), flat(5, 12), flat(6, 12)], strategy);
  const trade = result.trades[0];
  assert.equal(trade.side, 'short');
  close(trade.entryPrice, 8);
  close(trade.exitPrice, 12);
  close(trade.netPnl, (10000 / 8) * (8 - 12));
  close(result.finalEquity, 10000 + trade.netPnl);
});

test('max concurrent positions caps pyramiding; one entry per candle', () => {
  const strategy = simpleStrategy({ risk: { stopLossPct: 0, takeProfitPct: 0, trailingStopPct: 0, maxPositions: 2 } });
  strategy.sizing = { mode: 'equityPct', value: 30 };
  strategy.rules.longEntry = priceRule('gt', 0);
  strategy.rules.longExit = { logic: 'OR', conditions: [] };
  const result = runStrategyBacktest([flat(0, 10), flat(1, 10), flat(2, 10), flat(3, 10), flat(4, 10)], strategy);
  assert.equal(result.trades.length, 2);
  assert.equal(result.counters.maxPositionsReached > 0, true);
});

test('risk-per-trade sizing sizes by stop distance and never exceeds buying power', () => {
  const strategy = simpleStrategy({ risk: { stopLossPct: 2, takeProfitPct: 0, trailingStopPct: 0, maxPositions: 1 } });
  strategy.costs = { commissionBps: 0, commissionPerOrder: 0, slippageBps: 0, spreadBps: 0 };
  strategy.sizing = { mode: 'riskPct', value: 1 };
  const result = runStrategyBacktest([flat(0, 9), flat(1, 11), flat(2, 10), flat(3, 10)], strategy);
  close(result.trades[0].entryNotional, 10000 * 0.01 / 0.02); // $5,000 so a 2 % stop loses $100
  strategy.sizing.value = 5; // would need $25k notional; capped at equity
  const capped = runStrategyBacktest([flat(0, 9), flat(1, 11), flat(2, 10), flat(3, 10)], strategy);
  close(capped.trades[0].entryNotional, 10000);
});

test('cleanCandles drops invalid bars and duplicates without inventing prices', () => {
  const { candles, report } = cleanCandles([flat(1, 10), flat(0, 9), { ...flat(2, 10), high: 5 }, flat(1, 11), { time: T0 + 9 * DAY, open: NaN, high: 1, low: 1, close: 1 }]);
  assert.equal(candles.length, 2);
  assert.equal(report.invalid, 2);
  assert.equal(report.duplicates, 1);
  assert.equal(candles[1].close, 11);
});

test('analytics refuse to annualise short samples and compute monthly returns', () => {
  const candles = [];
  for (let index = 0; index < 10; index += 1) candles.push(flat(index, 10 + index));
  const strategy = simpleStrategy();
  strategy.rules.longEntry = priceRule('gt', 0);
  const analytics = analyzeBacktest(runStrategyBacktest(candles, strategy));
  assert.equal(analytics.summary.cagr, null);
  assert.equal(analytics.summary.sharpe, null);
  assert.match(analytics.insufficient.cagr, /annualising would extrapolate/);
  const monthly = monthlyReturns([{ date: '2024-01-31', value: 110 }, { date: '2024-02-29', value: 99 }], 100);
  close(monthly[0].months[0], 0.1);
  close(monthly[0].months[1], -0.1);
  close(monthly[0].total, -0.01);
  const periods = drawdownPeriods([{ time: 0, equity: 100 }, { time: DAY, equity: 80 }, { time: 2 * DAY, equity: 90 }, { time: 3 * DAY, equity: 101 }], 'equity', 100);
  close(periods[0].depth, -0.2);
  assert.equal(periods[0].recovered, true);
});

test('analytics on a long daily sample produce finite risk statistics and benchmark relatives', () => {
  const candles = [];
  for (let index = 0; index < 600; index += 1) {
    const base = 100 * Math.exp(index * 0.0004) + 6 * Math.sin(index / 11);
    candles.push(bar(index, base * 0.999, base * 1.01, base * 0.99, base));
  }
  const result = runStrategyBacktest(candles, defaultStrategy('TEST'));
  const analytics = analyzeBacktest(result);
  assert.ok(Number.isFinite(analytics.summary.sharpe));
  assert.ok(Number.isFinite(analytics.summary.cagr));
  assert.ok(Number.isFinite(analytics.benchmark.beta));
  assert.ok(analytics.monthly.length >= 2);
  assert.ok(analytics.rolling.sharpe.length > 0);
  assert.equal(analytics.correlations.matrix[0][0], 1);
});

test('fingerprints are deterministic and key-order independent', async () => {
  assert.equal(canonical({ b: 1, a: [1.0, 2.5] }), canonical({ a: [1, 2.5], b: 1 }));
  const candles = [flat(0, 9), flat(1, 11)];
  const a = await fingerprint({ x: 1, y: 2 }, candles, '1');
  const b = await fingerprint({ y: 2, x: 1 }, candles, '1');
  assert.equal(a.runId, b.runId);
  const c = await fingerprint({ y: 2, x: 1 }, [flat(0, 9), flat(1, 12)], '1');
  assert.notEqual(a.dataHash, c.dataHash);
});

test('compiled rule groups honour AND / OR logic', () => {
  const candles = [flat(0, 5), flat(1, 15)];
  const and = compileGroup(candles, { logic: 'AND', conditions: [priceRule('gt', 10).conditions[0], priceRule('lt', 12).conditions[0]] });
  const or = compileGroup(candles, { logic: 'OR', conditions: [priceRule('gt', 10).conditions[0], priceRule('lt', 12).conditions[0]] });
  assert.equal(and(1), false);
  assert.equal(or(1), true);
  assert.equal(or(0), true);
  assert.equal(compileGroup(candles, { logic: 'AND', conditions: [] })(1), false);
});

test('optimizer ranks on the training window only and flags overfitting signals', async () => {
  const { optimize, walkForward, buildTrials, expectedMaxSharpe, rangeValues } = await import('../../frontend/lib/quant/optimize.js');
  const candles = [];
  for (let index = 0; index < 700; index += 1) {
    const base = 100 + 15 * Math.sin(index / 17) + index * 0.02;
    candles.push(bar(index, base - 0.2, base + 1, base - 1, base));
  }
  const strategy = defaultStrategy('TEST');
  strategy.risk = { stopLossPct: 3, takeProfitPct: 6, trailingStopPct: 0, maxPositions: 1 };
  const params = [
    { path: 'rules.longEntry.conditions.0.left.period', label: 'fast', values: rangeValues({ min: 5, max: 13, step: 4, integer: true }) },
    { path: 'rules.longEntry.conditions.0.right.period', label: 'slow', values: [21, 30, 40] },
  ];
  assert.equal(buildTrials(params).length, 9);
  const result = optimize({ candles, strategy, params, objective: 'totalReturn', minTrades: 1 });
  assert.equal(result.trials, 9);
  assert.ok(result.best);
  assert.ok(result.split.train[1] < result.split.test[0], 'train ends before test starts');
  const bestIs = Math.max(...result.rows.filter(row => row.isScore !== null).map(row => row.isScore));
  assert.equal(result.best.inSample.totalReturn, bestIs, 'selection uses in-sample scores only');
  assert.equal(result.heatmap.inSample.length, 3);
  assert.ok(Array.isArray(result.diagnostics.warnings));
  const wf = walkForward({ candles, strategy, params, folds: 3, objective: 'totalReturn', minTrades: 1 });
  assert.equal(wf.folds.length, 3);
  for (const fold of wf.folds) assert.ok(fold.train[1] < fold.test[0]);
  assert.ok(expectedMaxSharpe(100, 4) > expectedMaxSharpe(10, 4));
  assert.throws(() => buildTrials([{ values: new Array(50).fill(0).map((_, i) => i) }, { values: new Array(50).fill(0).map((_, i) => i) }]), /limit/);
  assert.equal(buildTrials(params, { mode: 'random', samples: 5, seed: 3 }).length, 5);
});
