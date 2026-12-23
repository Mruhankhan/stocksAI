import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEma } from '../../frontend/lib/chart-math.js';
import { runEmaCrossoverBacktest } from '../../frontend/lib/quant/ema-crossover.js';
import { createBacktestCandles } from '../../frontend/home/illustrative-backtest.js';

const closeTo = (actual, expected, epsilon = 1e-6, message = '') =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);

const daily = index => Date.UTC(2025, 0, 2 + index) / 1000;

function candle(index, open, close, high = Math.max(open, close) + 1, low = Math.min(open, close) - 1, volume = 1000) {
  return { time: daily(index), open, close, high, low, volume };
}

/** Shock-driven series: flat, crash, spike, plateau, crash, trough. */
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

/** Signals from the same close-based rule the engine uses. */
function signalsFor(candles, fast, slow) {
  const fastEma = calculateEma(candles, fast);
  const slowEma = calculateEma(candles, slow);
  return candles.map((_, index) => {
    if (index < 1) return 0;
    const previous = fastEma[index - 1].value - slowEma[index - 1].value;
    const current = fastEma[index].value - slowEma[index].value;
    if (previous <= 0 && current > 0) return 1;
    if (previous >= 0 && current < 0) return -1;
    return 0;
  });
}

test('entries fill at the next open with slippage and fees, never on the signal candle', () => {
  const candles = trendCandles();
  const signals = signalsFor(candles, 3, 5);
  const entrySignal = signals.indexOf(1);
  assert.equal(entrySignal, 21);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, stopLoss: null, takeProfit: null });
  const trade = result.trades[0];
  assert.equal(result.trades.length, 1);
  assert.equal(trade.entrySignalIndex, entrySignal);
  assert.equal(trade.entryIndex, entrySignal + 1);
  closeTo(trade.entryPrice, candles[22].open * 1.0002, 1e-9, 'entry price');
  assert.equal(trade.entryTime, candles[22].time);
  closeTo(trade.entryFee, trade.entryNotional * 0.0005, 1e-9, 'entry fee');
  // No look-ahead: the signal candle itself holds no position.
  assert.equal(result.equity[entrySignal].positionValue, 0);
  assert.equal(result.equity[entrySignal].value, result.equity[entrySignal].cash);
  assert.ok(result.equity[22].positionValue > 0);
});

test('crossover exits fill at the next open after the close signal', () => {
  const candles = trendCandles();
  const signals = signalsFor(candles, 3, 5);
  const exitSignal = signals.indexOf(-1, 22);
  assert.equal(exitSignal, 34);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5, stopLoss: null, takeProfit: null });
  const trade = result.trades[0];
  assert.equal(trade.exitSignalIndex, exitSignal);
  assert.equal(trade.exitIndex, exitSignal + 1);
  assert.equal(trade.exitReason, 'crossover');
  closeTo(trade.exitPrice, candles[35].open * (1 - 0.0002), 1e-9, 'exit price');
  closeTo(trade.exitFee, trade.exitNotional * 0.0005, 1e-9, 'exit fee');
  assert.equal(trade.barsHeld, 13);
});

test('intrabar stop-loss fills exactly at the stop price', () => {
  const candles = trendCandles();
  candles[25] = candle(25, 200, 200, 201, 180);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, 'stop-loss');
  assert.equal(trade.exitIndex, 25);
  const expectedStop = trade.entryPrice * (1 - 0.08) * (1 - 0.0002);
  closeTo(trade.exitPrice, expectedStop, 1e-9, 'stop price');
});

test('an open gapping through the stop fills at the open, not the stop', () => {
  const candles = trendCandles();
  candles[25] = candle(25, 180, 180, 181, 179);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, 'stop-loss-gap');
  assert.equal(trade.exitIndex, 25);
  closeTo(trade.exitPrice, 180 * (1 - 0.0002), 1e-9, 'gap exit price');
});

test('intrabar take-profit fills exactly at the target price', () => {
  const candles = trendCandles();
  candles[25] = candle(25, 200, 235, 236, 199);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, 'take-profit');
  assert.equal(trade.exitIndex, 25);
  closeTo(trade.exitPrice, trade.entryPrice * 1.16 * (1 - 0.0002), 1e-9, 'target price');
});

test('an open gapping through the target fills at the open', () => {
  const candles = trendCandles();
  candles[25] = candle(25, 240, 240, 241, 239);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, 'take-profit-gap');
  closeTo(trade.exitPrice, 240 * (1 - 0.0002), 1e-9, 'gap target price');
});

test('when one candle touches both levels the conservative stop wins', () => {
  const candles = trendCandles();
  candles[25] = candle(25, 200, 200, 240, 180);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  const trade = result.trades[0];
  assert.equal(trade.exitReason, 'stop-loss');
  closeTo(trade.exitPrice, trade.entryPrice * (1 - 0.08) * (1 - 0.0002), 1e-9, 'stop before target');
});

test('protective stops can trigger on the entry candle itself', () => {
  const candles = trendCandles();
  candles[22] = candle(22, 200, 200, 201, 175);
  const result = runEmaCrossoverBacktest(candles, { fast: 3, slow: 5 });
  assert.equal(result.trades.length, 1);
  const trade = result.trades[0];
  assert.equal(trade.entryIndex, 22);
  assert.equal(trade.exitIndex, 22);
  assert.equal(trade.exitReason, 'stop-loss');
  assert.equal(trade.barsHeld, 0);
  closeTo(trade.exitPrice, trade.entryPrice * (1 - 0.08) * (1 - 0.0002), 1e-9, 'entry-candle stop');
  closeTo(result.finalCapital, result.initialCapital + trade.netPnl, 1e-6, 'final capital');
});

test('no same-candle re-entry can follow an exit; entries always come after exits', () => {
  const candles = createBacktestCandles();
  for (const options of [{ fast: 3, slow: 5 }, { fast: 9, slow: 21 }, { fast: 5, slow: 40 }]) {
    const result = runEmaCrossoverBacktest(candles, options);
    let previousExit = -1;
    for (const trade of result.trades) {
      assert.ok(trade.entryIndex > previousExit, `entry ${trade.entryIndex} must follow exit ${previousExit}`);
      previousExit = trade.exitIndex;
    }
  }
});
