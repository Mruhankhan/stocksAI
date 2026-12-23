import test from 'node:test';
import assert from 'node:assert/strict';
import { runEmaCrossoverBacktest } from '../../frontend/lib/quant/ema-crossover.js';
import { createBacktestCandles, runIllustrativeBacktest, illustrativeBacktest } from '../../frontend/home/illustrative-backtest.js';

const closeTo = (actual, expected, epsilon = 1e-6, message = '') =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);

const daily = index => Date.UTC(2025, 0, 2 + index) / 1000;

function candle(index, open, close, high = Math.max(open, close) + 1, low = Math.min(open, close) - 1, volume = 1000) {
  return { time: daily(index), open, close, high, low, volume };
}

function trendCandles() {
  const list = [];
  for (let index = 0; index < 20; index += 1) list.push(candle(index, 100, 100));
  list.push(candle(20, 100, 50));
  list.push(candle(21, 50, 200));
  for (let index = 22; index < 34; index += 1) list.push(candle(index, 200, 200));
  list.push(candle(34, 200, 50));
  for (let index = 35; index < 45; index += 1) list.push(candle(index, 50, 50));
  return list;
}

test('fees and slippage flow through every trade and the cash ledger closes', () => {
  const candles = trendCandles();
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, stopLoss: null, takeProfit: null });
  const totalNet = result.trades.reduce((sum, trade) => sum + trade.netPnl, 0);
  closeTo(result.finalCapital, result.initialCapital + totalNet, 1e-6, 'ledger closes');
  for (const trade of result.trades) {
    closeTo(trade.grossPnl, trade.exitNotional - trade.entryNotional, 1e-9, 'gross pnl');
    closeTo(trade.fees, trade.entryFee + trade.exitFee, 1e-12, 'fees');
    closeTo(trade.netPnl, trade.exitNotional - trade.exitFee - trade.entryNotional - trade.entryFee, 1e-9, 'net pnl');
    closeTo(trade.return, trade.netPnl / (trade.entryNotional + trade.entryFee), 1e-12, 'return on cost');
    assert.ok(trade.fees > 0);
  }
});

test('zero-cost runs fill exactly at the raw open prices', () => {
  const candles = trendCandles();
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, stopLoss: null, takeProfit: null, feeBps: 0, slippageBps: 0 });
  const trade = result.trades[0];
  assert.equal(trade.entryPrice, candles[22].open);
  assert.equal(trade.exitPrice, candles[35].open);
  assert.equal(trade.fees, 0);
  assert.equal(trade.entryNotional, trade.quantity * candles[22].open);
});

test('position sizing reserves exactly the configured fraction of cash', () => {
  const candles = trendCandles();
  const result = runEmaCrossoverBacktest(candles, {
    fast: 3, slow: 5, stopLoss: null, takeProfit: null, feeBps: 0, slippageBps: 0, positionSize: 0.5, initialCapital: 10000,
  });
  const trade = result.trades[0];
  closeTo(trade.quantity, 5000 / 200, 1e-9, 'quantity');
  assert.equal(result.equity[22].cash, 5000);
  closeTo(result.equity[22].positionValue, 25 * 200, 1e-9, 'position value');
  closeTo(result.equity[22].value, 10000, 1e-9, 'flat entry-candle equity');
});

test('equity marks are cash plus marked position at every close', () => {
  const candles = trendCandles();
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  assert.equal(result.equity.length, candles.length);
  assert.equal(result.equity[0].value, result.initialCapital);
  for (const point of result.equity) {
    closeTo(point.value, point.cash + point.positionValue, 1e-9, `equity identity at ${point.index}`);
  }
  closeTo(result.benchmarkEquity.at(-1).value, result.initialCapital * candles.at(-1).close / candles[0].close, 1e-9, 'benchmark');
  closeTo(result.benchmarkReturn, candles.at(-1).close / candles[0].close - 1, 1e-12, 'benchmark return');
});

test('a position still open at the end is liquidated and flagged as end-of-data', () => {
  const candles = Array.from({ length: 40 }, (_, index) => candle(index, 100 + index, 101 + index, 102 + index, 99 + index));
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, stopLoss: null, takeProfit: null });
  const last = result.trades.at(-1);
  assert.equal(last.exitReason, 'end-of-data');
  assert.equal(last.exitIndex, candles.length - 1);
  assert.deepEqual(result.warnings, ['The final open position was liquidated at the last close for accounting; this is not a strategy-generated exit.']);
  assert.equal(result.equity.at(-1).positionValue, 0);
  closeTo(result.equity.at(-1).value, result.finalCapital, 1e-9, 'final equity is cash');
  closeTo(result.finalCapital, result.initialCapital + result.trades.reduce((sum, trade) => sum + trade.netPnl, 0), 1e-6, 'ledger');
});

test('flat candles never trade and null metrics stay null', () => {
  const candles = Array.from({ length: 40 }, (_, index) => candle(index, 100, 100, 101, 99));
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  assert.equal(result.totalTrades, 0);
  assert.equal(result.hasTrades, false);
  assert.equal(result.winRate, null);
  assert.equal(result.profitFactor, null);
  assert.equal(result.expectancy, null);
  assert.equal(result.expectancyReturn, null);
  assert.equal(result.averageWin, null);
  assert.equal(result.averageLoss, null);
  assert.equal(result.sharpe, null);
  assert.equal(result.sortino, null);
  assert.equal(result.maxDrawdown, 0);
  assert.equal(result.maxDollarDrawdown, 0);
  assert.equal(result.recoveryFactor, null);
  assert.equal(result.totalReturn, 0);
  assert.equal(result.exposure, 0);
  assert.equal(result.dataMode, 'unspecified');
  assert.deepEqual(result.warnings, []);
  closeTo(result.finalCapital, 10000, 1e-9, 'capital preserved');
});

test('runs are fully deterministic for identical inputs', () => {
  const candles = createBacktestCandles();
  assert.equal(JSON.stringify(runEmaCrossoverBacktest(candles)), JSON.stringify(runEmaCrossoverBacktest(candles)));
});

test('invalid options and candles are rejected with clear errors', () => {
  const candles = trendCandles();
  const base = { fast: 3, slow: 5 };
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, fast: 5 }), /fast < slow/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, fast: 2.5 }), /EMA periods/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, initialCapital: 0 }), /initialCapital/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, positionSize: 0 }), /positionSize/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, positionSize: 1.01 }), /positionSize/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, feeBps: -1 }), /feeBps/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, stopLoss: 1 }), /stopLoss/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, confidenceLevel: 1 }), /confidenceLevel/);
  assert.throws(() => runEmaCrossoverBacktest(candles.slice(0, 5), base), /At least 7 candles/);
  const broken = trendCandles();
  broken[10].close = Number.NaN;
  assert.throws(() => runEmaCrossoverBacktest(broken, base), /finite close/);
  const repeated = trendCandles();
  repeated[10].time = repeated[9].time;
  assert.throws(() => runEmaCrossoverBacktest(repeated, base), /strictly increasing/);
  const invalidRange = trendCandles();
  invalidRange[10].high = invalidRange[10].open - 1;
  assert.throws(() => runEmaCrossoverBacktest(invalidRange, base), /contain the open and close/);
  assert.throws(() => runEmaCrossoverBacktest(candles, { ...base, dataMode: 'real-deal' }), /dataMode must be one of/);
});

test('dataMode labels the result and the wrapper always reports synthetic', () => {
  const candles = trendCandles();
  assert.equal(runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, dataMode: 'historical' }).dataMode, 'historical');
  assert.equal(runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, dataMode: 'simulated' }).dataMode, 'simulated');
  assert.equal(runIllustrativeBacktest(createBacktestCandles()).dataMode, 'synthetic');
  assert.equal(runIllustrativeBacktest(createBacktestCandles(), { dataMode: 'unspecified' }).dataMode, 'unspecified');
});

test('calendar gaps wider than three times the median spacing are reported, not errored', () => {
  const candles = trendCandles();
  const spaced = candles.map((c, index) => index >= 30 ? { ...c, time: daily(index + 20) } : c);
  const result = runEmaCrossoverBacktest(spaced, { fast: 3, slow: 5 });
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /timestamp gap/);
  assert.equal(runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 }).warnings.length, 0);
});

test('wrapper keeps the legacy result contract for the cinematic frontend', () => {
  const candles = createBacktestCandles();
  const result = runIllustrativeBacktest(candles);
  for (const key of ['initialCapital', 'finalCapital', 'totalReturn', 'winRate', 'maxDrawdown', 'sharpe', 'totalTrades', 'trades', 'equity', 'benchmarkReturn', 'cagr', 'sortino', 'profitFactor', 'expectancyReturn', 'volatility', 'exposure', 'valueAtRisk', 'conditionalValueAtRisk', 'maxConsecutiveLosses', 'recoveryFactor', 'maxDollarDrawdown']) {
    assert.ok(key in result, `missing ${key}`);
  }
  assert.ok(result.hasTrades, 'deterministic example should trade');
  assert.equal(result.equity.length, candles.length);
  for (const point of result.equity) {
    assert.equal(typeof point.index, 'number');
    assert.equal(typeof point.value, 'number');
  }
  for (const trade of result.trades) {
    for (const key of ['entryIndex', 'entryTime', 'entryPrice', 'exitIndex', 'exitTime', 'exitPrice', 'return']) {
      assert.ok(key in trade, `trade missing ${key}`);
    }
  }
  assert.equal(JSON.stringify(result), JSON.stringify(illustrativeBacktest));
});

test('wrapper forwards execution parameters to the engine', () => {
  const candles = createBacktestCandles();
  const defaults = runIllustrativeBacktest(candles);
  const free = runIllustrativeBacktest(candles, { feeBps: 0, slippageBps: 0 });
  assert.notEqual(free.finalCapital, defaults.finalCapital);
  const tight = runIllustrativeBacktest(candles, { takeProfit: 0.04 });
  assert.ok(tight.trades.length > 0 && defaults.trades.length > 0);
  assert.ok(tight.trades[0].exitPrice < defaults.trades[0].exitPrice, 'tighter take-profit must exit earlier and cheaper');
  const allIn = runIllustrativeBacktest(candles, { positionSize: 1 });
  assert.ok(allIn.finalCapital > 0);
  const scaled = runIllustrativeBacktest(candles, { positionSize: 0.25 });
  assert.notEqual(scaled.finalCapital, defaults.finalCapital);
});
