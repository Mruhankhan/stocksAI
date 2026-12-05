// Rule-based, event-driven backtest engine (single instrument, long/short).
//
// Execution model (also returned as `assumptions` with every result):
//  * Signals are evaluated on CLOSED candles: rules at bar i read indicator
//    values at i and i − 1 only. Nothing reads bar i + 1 before it happens.
//  * Default fills: market orders at the NEXT candle's open. Optional 'close'
//    mode fills at the signal candle's close (flagged as optimistic).
//  * Every fill pays half the spread plus slippage against the trade, and
//    commission (bps of notional + a fixed amount per order).
//  * Protective exits are checked on each candle after entry: a gap through
//    the level fills at the open (worse price); otherwise at the level. If one
//    candle touches both stop and target the stop fills first (conservative:
//    the intrabar path is unknowable from OHLC).
//  * Trailing stops trail the best price of COMPLETED candles; the level is
//    never raised using the same candle's high it is tested against.
//  * No leverage: gross exposure is capped at equity. Shorts are fully
//    collateralised by cash; borrow fees, dividends on shorts and margin calls
//    are not modelled. Fractional shares are allowed.
//  * One new entry per candle; at most `maxPositions` positions at a time.
//  * An entry signal opposite to open positions (direction 'both') closes
//    them first ("reverse").
//  * Open positions are closed at the final candle's close and labelled
//    end-of-data; that is accounting, not a strategy exit.
import { compileGroup } from './strategy.js';
import { nyDate } from './time.js';

export const EXECUTION_ASSUMPTIONS = [
  'Signals use closed candles only (values at the signal bar and the bar before it).',
  'Market orders fill at the next candle\'s open unless "fill at signal close" is selected.',
  'Each fill pays half the spread + slippage against the trade, plus commission.',
  'Stops/targets: gaps fill at the open; otherwise at the level; stop before target when both are touched.',
  'Trailing stops only use completed candles.',
  'No leverage: gross exposure ≤ equity. Shorts are cash-collateralised; borrow fees and short dividends are not modelled.',
  'Fractional shares; one new entry per candle; positions still open at the end are closed at the last close.',
];

const finite = value => typeof value === 'number' && Number.isFinite(value);

/** Sort, de-duplicate and validate candles. Never invents or repairs prices. */
export function cleanCandles(input) {
  const report = { input: Array.isArray(input) ? input.length : 0, invalid: 0, duplicates: 0, unsorted: false, kept: 0 };
  if (!Array.isArray(input)) return { candles: [], report };
  const valid = [];
  let previous = -Infinity;
  for (const candle of input) {
    const ok = candle && ['time', 'open', 'high', 'low', 'close'].every(key => finite(candle[key]))
      && candle.open > 0 && candle.high > 0 && candle.low > 0 && candle.close > 0
      && candle.high >= Math.max(candle.open, candle.close) - 1e-9 && candle.low <= Math.min(candle.open, candle.close) + 1e-9;
    if (!ok) { report.invalid += 1; continue; }
    if (candle.time < previous) report.unsorted = true;
    previous = candle.time;
    valid.push({ time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: finite(candle.volume) ? candle.volume : 0 });
  }
  valid.sort((a, b) => a.time - b.time);
  const candles = [];
  for (const candle of valid) {
    if (candles.length && candles.at(-1).time === candle.time) { report.duplicates += 1; candles[candles.length - 1] = candle; continue; }
    candles.push(candle);
  }
  report.kept = candles.length;
  return { candles, report };
}

/** Benchmark equity on the strategy's timestamps (carry-forward, never look-ahead). */
export function alignBenchmark(times, benchmarkCandles, initial, daily) {
  if (!benchmarkCandles?.length || !times.length) return null;
  const key = daily ? candle => nyDate(candle.time) : candle => candle.time;
  const byKey = new Map(benchmarkCandles.map(candle => [key(candle), candle.close]));
  const sortedTimes = benchmarkCandles.map(candle => candle.time);
  let pointer = -1;
  let base = null;
  const out = [];
  for (const time of times) {
    let close = byKey.get(daily ? nyDate(time) : time);
    if (close === undefined) {
      while (pointer + 1 < sortedTimes.length && sortedTimes[pointer + 1] <= time) pointer += 1;
      close = pointer >= 0 ? benchmarkCandles[pointer].close : null;
    }
    if (close === null) { out.push({ time, value: null }); continue; }
    if (base === null) base = close;
    out.push({ time, value: initial * close / base });
  }
  return out;
}

export function runStrategyBacktest(rawCandles, strategy, options = {}) {
  const { candles, report: dataQuality } = cleanCandles(rawCandles);
  const n = candles.length;
  if (n < 3) throw new Error('At least three valid candles are required to run a backtest.');
  const tradeStart = Math.max(0, Math.min(n - 1, options.tradeStart ?? 0));
  const tradeEnd = Math.max(tradeStart, Math.min(n - 1, options.tradeEnd ?? n - 1));
  const cache = options.cache || new Map();
  const rules = {
    longEntry: compileGroup(candles, strategy.rules?.longEntry, cache),
    longExit: compileGroup(candles, strategy.rules?.longExit, cache),
    shortEntry: compileGroup(candles, strategy.rules?.shortEntry, cache),
    shortExit: compileGroup(candles, strategy.rules?.shortExit, cache),
  };
  const allowLong = strategy.direction !== 'short';
  const allowShort = strategy.direction !== 'long';
  const initial = strategy.capital.initial;
  const costRate = ((strategy.costs.spreadBps || 0) / 2 + (strategy.costs.slippageBps || 0)) / 10000;
  const commissionRate = (strategy.costs.commissionBps || 0) / 10000;
  const perOrder = strategy.costs.commissionPerOrder || 0;
  const stopPct = (strategy.risk.stopLossPct || 0) / 100;
  const targetPct = (strategy.risk.takeProfitPct || 0) / 100;
  const trailPct = (strategy.risk.trailingStopPct || 0) / 100;
  const maxPositions = strategy.risk.maxPositions || 1;
  const fillAtClose = strategy.execution?.fill === 'close';

  let cash = initial;
  let positions = [];
  let pending = [];
  let nextId = 1;
  const trades = [];
  const orders = [];
  const equity = [];
  const counters = { skippedNoBuyingPower: 0, conflictingSignals: 0, expiredOrders: 0, maxPositionsReached: 0 };

  const fillPrice = (raw, buying) => raw * (buying ? 1 + costRate : 1 - costRate);
  const mark = price => {
    let value = cash;
    let gross = 0;
    for (const position of positions) {
      value += position.side === 'long' ? position.qty * price : -position.qty * price;
      gross += position.qty * price;
    }
    return { equity: value, gross };
  };

  const closePosition = (position, index, raw, reason) => {
    const buying = position.side === 'short';
    const price = fillPrice(raw, buying);
    const notional = position.qty * price;
    const commission = notional * commissionRate + perOrder;
    if (position.side === 'long') cash += notional - commission;
    else cash -= notional + commission;
    const grossPnl = position.side === 'long' ? position.qty * (price - position.entryPrice) : position.qty * (position.entryPrice - price);
    const fees = position.entryCommission + commission;
    const netPnl = grossPnl - fees;
    trades.push({
      id: position.id,
      side: position.side,
      entryIndex: position.entryIndex,
      entryTime: position.entryTime,
      entrySignalTime: position.signalTime,
      entryPrice: position.entryPrice,
      entryRaw: position.entryRaw,
      exitIndex: index,
      exitTime: candles[index].time,
      exitPrice: price,
      exitRaw: raw,
      exitReason: reason,
      qty: position.qty,
      entryNotional: position.entryNotional,
      commission: fees,
      slippageCost: position.qty * (Math.abs(position.entryPrice - position.entryRaw) + Math.abs(price - raw)),
      grossPnl,
      netPnl,
      return: netPnl / position.entryNotional,
      barsHeld: index - position.entryIndex,
      holdSeconds: candles[index].time - position.entryTime,
      stopLevel: position.stop,
      targetLevel: position.target,
      mae: position.mae,
      mfe: position.mfe,
    });
    orders.push({ time: candles[index].time, index, side: position.side === 'long' ? 'sell' : 'buy', intent: 'exit', reason, raw, price, qty: position.qty, positionId: position.id });
    positions = positions.filter(item => item !== position);
  };

  const openPosition = (side, index, raw, markPrice, signalTime, reason) => {
    const price = fillPrice(raw, side === 'long');
    const { equity: equityNow, gross } = mark(markPrice);
    const buyingPower = Math.max(0, equityNow - gross);
    let notional;
    if (strategy.sizing.mode === 'equityPct') notional = equityNow * strategy.sizing.value / 100;
    else if (strategy.sizing.mode === 'riskPct') notional = stopPct > 0 ? equityNow * (strategy.sizing.value / 100) / stopPct : 0;
    else notional = strategy.sizing.value;
    notional = Math.min(notional, (buyingPower - perOrder) / (1 + commissionRate));
    if (!(notional >= 1) || equityNow <= 0) { counters.skippedNoBuyingPower += 1; return null; }
    const qty = notional / price;
    const commission = notional * commissionRate + perOrder;
    if (side === 'long') cash -= notional + commission;
    else cash += notional - commission;
    const position = {
      id: nextId++,
      side,
      qty,
      entryIndex: index,
      entryTime: candles[index].time,
      signalTime,
      entryPrice: price,
      entryRaw: raw,
      entryNotional: notional,
      entryCommission: commission,
      stop: stopPct > 0 ? (side === 'long' ? price * (1 - stopPct) : price * (1 + stopPct)) : null,
      target: targetPct > 0 ? (side === 'long' ? price * (1 + targetPct) : price * (1 - targetPct)) : null,
      extreme: price,
      mae: 0,
      mfe: 0,
    };
    positions.push(position);
    orders.push({ time: candles[index].time, index, side: side === 'long' ? 'buy' : 'sell', intent: side === 'long' ? 'open long' : 'open short', reason, raw, price, qty, positionId: position.id });
    return position;
  };

  const effectiveStop = position => {
    let stop = position.stop;
    if (trailPct > 0) {
      const trail = position.side === 'long' ? position.extreme * (1 - trailPct) : position.extreme * (1 + trailPct);
      if (stop === null) stop = trail;
      else stop = position.side === 'long' ? Math.max(stop, trail) : Math.min(stop, trail);
      position.trailActive = stop === trail;
    }
    return stop;
  };

  const protectiveExits = (index, candle) => {
    for (const position of [...positions]) {
      const stop = effectiveStop(position);
      const stopReason = position.trailActive ? 'trailing-stop' : 'stop-loss';
      const target = position.target;
      const openedNow = position.entryIndex === index && !fillAtClose;
      if (position.side === 'long') {
        if (!openedNow && stop !== null && candle.open <= stop) closePosition(position, index, candle.open, `${stopReason}-gap`);
        else if (!openedNow && target !== null && candle.open >= target) closePosition(position, index, candle.open, 'take-profit-gap');
        else if (stop !== null && candle.low <= stop) closePosition(position, index, stop, stopReason);
        else if (target !== null && candle.high >= target) closePosition(position, index, target, 'take-profit');
      } else {
        if (!openedNow && stop !== null && candle.open >= stop) closePosition(position, index, candle.open, `${stopReason}-gap`);
        else if (!openedNow && target !== null && candle.open <= target) closePosition(position, index, candle.open, 'take-profit-gap');
        else if (stop !== null && candle.high >= stop) closePosition(position, index, stop, stopReason);
        else if (target !== null && candle.low <= target) closePosition(position, index, target, 'take-profit');
      }
    }
    for (const position of positions) {
      if (position.entryIndex === index && fillAtClose) continue;
      const favourable = position.side === 'long' ? candle.high : candle.low;
      const adverse = position.side === 'long' ? candle.low : candle.high;
      const sign = position.side === 'long' ? 1 : -1;
      position.mfe = Math.max(position.mfe, sign * (favourable / position.entryPrice - 1));
      position.mae = Math.min(position.mae, sign * (adverse / position.entryPrice - 1));
      position.extreme = position.side === 'long' ? Math.max(position.extreme, candle.high) : Math.min(position.extreme, candle.low);
    }
  };

  const execute = (orderList, index, raw) => {
    for (const order of orderList.filter(item => item.kind === 'exit')) {
      positions.filter(position => position.side === order.side).forEach(position => closePosition(position, index, raw, order.reason));
    }
    for (const order of orderList.filter(item => item.kind === 'entry')) {
      if (positions.filter(position => position.side === order.side).length >= maxPositions) { counters.maxPositionsReached += 1; continue; }
      openPosition(order.side, index, raw, raw, order.signalTime, order.reason);
    }
  };

  for (let index = 0; index < n; index += 1) {
    const candle = candles[index];
    if (pending.length) {
      execute(pending, index, candle.open);
      pending = [];
    }
    if (positions.length) protectiveExits(index, candle);

    const inWindow = index >= tradeStart && index <= tradeEnd;
    const canEnter = inWindow && (fillAtClose ? index <= tradeEnd : index < tradeEnd);
    if (inWindow) {
      const orderList = [];
      const hasLong = positions.some(position => position.side === 'long');
      const hasShort = positions.some(position => position.side === 'short');
      let enterLong = canEnter && allowLong && rules.longEntry(index);
      let enterShort = canEnter && allowShort && rules.shortEntry(index);
      if (enterLong && enterShort) { counters.conflictingSignals += 1; enterLong = false; enterShort = false; }
      if (hasLong && (rules.longExit(index) || enterShort)) orderList.push({ kind: 'exit', side: 'long', reason: enterShort && !rules.longExit(index) ? 'reverse' : 'signal' });
      if (hasShort && (rules.shortExit(index) || enterLong)) orderList.push({ kind: 'exit', side: 'short', reason: enterLong && !rules.shortExit(index) ? 'reverse' : 'signal' });
      if (enterLong) orderList.push({ kind: 'entry', side: 'long', reason: 'signal', signalTime: candle.time });
      if (enterShort) orderList.push({ kind: 'entry', side: 'short', reason: 'signal', signalTime: candle.time });
      if (orderList.length) {
        if (fillAtClose) execute(orderList, index, candle.close);
        else if (index + 1 < n) pending = orderList;
        else counters.expiredOrders += orderList.length;
      }
    }
    if (index === tradeEnd) {
      const reason = tradeEnd === n - 1 ? 'end-of-data' : 'end-of-window';
      [...positions].forEach(position => closePosition(position, index, candle.close, reason));
      if (pending.length) { counters.expiredOrders += pending.length; pending = []; }
    }
    if (inWindow) {
      const marked = mark(candle.close);
      const longValue = positions.filter(position => position.side === 'long').reduce((sum, position) => sum + position.qty * candle.close, 0);
      const shortValue = positions.filter(position => position.side === 'short').reduce((sum, position) => sum + position.qty * candle.close, 0);
      equity.push({ time: candle.time, index, equity: marked.equity, cash, longValue, shortValue, gross: marked.gross, positions: positions.length });
    }
  }

  const times = equity.map(point => point.time);
  const daily = ['1D', '1W', '1M'].includes(strategy.interval);
  const sameAsset = alignBenchmark(times, candles.slice(tradeStart, tradeEnd + 1), initial, false);
  const external = options.benchmarkCandles ? alignBenchmark(times, cleanCandles(options.benchmarkCandles).candles, initial, daily) : null;
  const warnings = [];
  if (trades.some(trade => trade.exitReason === 'end-of-data')) warnings.push('A position still open at the end was closed at the last close for accounting; that exit was not produced by the strategy.');
  if (counters.skippedNoBuyingPower) warnings.push(`${counters.skippedNoBuyingPower} entry signal${counters.skippedNoBuyingPower === 1 ? '' : 's'} skipped: no buying power left (no leverage is modelled).`);
  if (counters.conflictingSignals) warnings.push(`${counters.conflictingSignals} candle${counters.conflictingSignals === 1 ? '' : 's'} produced long and short entry signals at once; both were ignored.`);
  if (dataQuality.invalid) warnings.push(`${dataQuality.invalid} invalid candle${dataQuality.invalid === 1 ? '' : 's'} (non-finite or inconsistent OHLC) were dropped, not repaired.`);
  if (dataQuality.duplicates) warnings.push(`${dataQuality.duplicates} duplicate timestamp${dataQuality.duplicates === 1 ? '' : 's'} removed (last value kept).`);
  if (fillAtClose) warnings.push('Fills at the signal candle\'s close are optimistic: the close is only known once the candle has finished.');

  return {
    engine: 'stocksai-rules-engine',
    engineVersion: '1.0.0',
    strategy: JSON.parse(JSON.stringify(strategy)),
    candles,
    window: { tradeStart, tradeEnd, startTime: candles[tradeStart].time, endTime: candles[tradeEnd].time, bars: tradeEnd - tradeStart + 1 },
    trades,
    orders,
    equity,
    benchmark: { sameAsset, external, externalSymbol: options.benchmarkSymbol || null },
    counters,
    dataQuality,
    assumptions: EXECUTION_ASSUMPTIONS,
    warnings,
    initialCapital: initial,
    finalEquity: equity.at(-1)?.equity ?? initial,
  };
}
