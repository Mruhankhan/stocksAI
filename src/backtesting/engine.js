import { calculateEma } from '../charts/math.js';
import { calculateMetrics, dailyPeriodicEquity } from './metrics.js';

const DEFAULTS = {
  fast: 9,
  slow: 21,
  initialCapital: 10000,
  feeBps: 5,
  slippageBps: 2,
  stopLoss: 0.08,
  takeProfit: 0.16,
  positionSize: 0.95,
  annualization: 252,
  riskFreeRate: 0,
  confidenceLevel: 0.95,
  dataMode: 'unspecified',
};

function numberOption(value, name, { min = 0, max = Infinity, exclusive = false } = {}) {
  const belowMin = exclusive ? value <= min : value < min;
  const aboveMax = exclusive ? value >= max : value > max;
  if (typeof value !== 'number' || !Number.isFinite(value) || belowMin || aboveMax) {
    throw new Error(`${name} must be a finite number ${exclusive ? 'greater than' : 'at least'} ${min}${Number.isFinite(max) ? ` and ${exclusive ? 'less than' : 'at most'} ${max}` : ''}.`);
  }
  return value;
}

function validateCandles(candles, slow) {
  if (!Array.isArray(candles) || candles.length < slow + 2) {
    throw new Error(`At least ${slow + 2} candles are required for this strategy.`);
  }
  let previousTime = -Infinity;
  for (const candle of candles) {
    for (const field of ['time', 'open', 'high', 'low', 'close']) {
      if (!Number.isFinite(candle[field])) throw new Error(`Every candle needs a finite ${field}.`);
    }
    if (candle.time <= previousTime) throw new Error('Candles must have strictly increasing timestamps.');
    if (candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0) {
      throw new Error('Candle prices must be greater than zero.');
    }
    if (candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close) || candle.high < candle.low) {
      throw new Error('Candle high/low values must contain the open and close.');
    }
    previousTime = candle.time;
  }
}

/** Data-integrity label so synthetic output can never pass as historical evidence. */
const DATA_MODES = ['historical', 'synthetic', 'simulated', 'unspecified'];

/** Report calendar gaps wider than three times the median spacing as a warning. */
function candleGapWarnings(candles) {
  if (candles.length < 3) return [];
  const spacings = [];
  for (let index = 1; index < candles.length; index += 1) spacings.push(candles[index].time - candles[index - 1].time);
  const sorted = [...spacings].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const gaps = spacings.filter(spacing => spacing > median * 3).length;
  return gaps ? [`${gaps} timestamp gap${gaps === 1 ? '' : 's'} exceed three times the median candle spacing; results skip those periods.`] : [];
}

function signalAt(fastEma, slowEma, index) {
  if (index < 1) return 0;
  const previousDifference = fastEma[index - 1].value - slowEma[index - 1].value;
  const difference = fastEma[index].value - slowEma[index].value;
  if (previousDifference <= 0 && difference > 0) return 1;
  if (previousDifference >= 0 && difference < 0) return -1;
  return 0;
}

/**
 * Long-only EMA crossover backtest.
 *
 * Execution assumptions (all verified by tests/backtesting*.test.js):
 * - Signals are computed from candle closes only and execute at the NEXT
 *   candle's open, so no signal ever uses data after its fill.
 * - Entry and crossover exits fill at the next open with slippage against the
 *   trade; protective stops and targets fill intrabar at their level plus
 *   slippage against the trade.
 * - A gap through a protective level fills at the candle open (worse price),
 *   never retroactively at the level.
 * - If one candle touches both the stop and the target, the stop fills first
 *   (conservative, ordering unknowable from OHLC alone).
 * - Protective exits can fill on the entry candle; a candle that produced an
 *   exit cannot also produce an entry at its open.
 * - Fractional shares: quantity = reserved cash / (price with slippage), fees
 *   charged as basis points on both notional sides, cash constraints hold by
 *   construction (never negative).
 * - Sessions: the engine runs on the candles given (daily bars assumed for
 *   annualization=252; pass a matching annualization for intraday bars).
 *   Calendar gaps such as weekends and holidays are detected and reported as
 *   warnings, not errors.
 * - Candles must be split/dividend-adjusted OHLCV; the engine does not model
 *   corporate actions itself.
 * - `dataMode` labels the result: 'historical', 'synthetic', 'simulated', or
 *   'unspecified'. Never present synthetic output as historical evidence.
 */
export function runEmaCrossoverBacktest(candles, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  const { fast, slow, initialCapital, positionSize, annualization, riskFreeRate, confidenceLevel } = settings;
  if (!Number.isInteger(fast) || fast < 1 || !Number.isInteger(slow) || slow < 2 || fast >= slow) {
    throw new Error('EMA periods must be positive integers with fast < slow.');
  }
  numberOption(initialCapital, 'initialCapital', { exclusive: true });
  if (typeof positionSize !== 'number' || !Number.isFinite(positionSize) || positionSize <= 0 || positionSize > 1) {
    throw new Error('positionSize must be a finite number greater than 0 and at most 1.');
  }
  const feeRate = numberOption(settings.feeBps, 'feeBps', { max: 9999 }) / 10000;
  const slippageRate = numberOption(settings.slippageBps, 'slippageBps', { max: 9999 }) / 10000;
  const stopLoss = settings.stopLoss === null ? null : numberOption(settings.stopLoss, 'stopLoss', { max: 1, exclusive: true });
  const takeProfit = settings.takeProfit === null ? null : numberOption(settings.takeProfit, 'takeProfit', { exclusive: true });
  numberOption(annualization, 'annualization', { exclusive: true });
  numberOption(riskFreeRate, 'riskFreeRate', { min: -0.99 });
  numberOption(confidenceLevel, 'confidenceLevel', { max: 1, exclusive: true });
  const riskPerTrade = settings.riskPerTrade ?? (stopLoss ?? 1) * positionSize;
  numberOption(riskPerTrade, 'riskPerTrade', { max: 1, exclusive: true });
  if (!DATA_MODES.includes(settings.dataMode)) {
    throw new Error(`dataMode must be one of: ${DATA_MODES.join(', ')}.`);
  }
  validateCandles(candles, slow);

  const fastEma = calculateEma(candles, fast);
  const slowEma = calculateEma(candles, slow);
  const trades = [];
  const equity = [];
  const benchmarkEquity = [];
  let cash = initialCapital;
  let position = null;
  let exposedCandles = 0;

  const closePosition = (index, rawPrice, reason) => {
    const exitPrice = rawPrice * (1 - slippageRate);
    const grossProceeds = position.quantity * exitPrice;
    const exitFee = grossProceeds * feeRate;
    const entryCost = position.entryNotional + position.entryFee;
    const netPnl = grossProceeds - exitFee - entryCost;
    cash += grossProceeds - exitFee;
    const trade = {
      entryIndex: position.entryIndex,
      entryTime: position.entryTime,
      entryPrice: position.entryPrice,
      entrySignalIndex: position.signalIndex,
      exitIndex: index,
      exitTime: candles[index].time,
      exitPrice,
      exitSignalIndex: reason === 'crossover' ? index - 1 : null,
      exitReason: reason,
      quantity: position.quantity,
      entryNotional: position.entryNotional,
      entryFee: position.entryFee,
      exitNotional: grossProceeds,
      exitFee,
      fees: position.entryFee + exitFee,
      grossPnl: grossProceeds - position.entryNotional,
      netPnl,
      return: netPnl / entryCost,
      barsHeld: index - position.entryIndex,
    };
    trades.push(trade);
    position = null;
    return trade;
  };

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    const hadPosition = position !== null;
    let exitedThisCandle = false;

    if (position) {
      const stopPrice = position.entryPrice * (1 - stopLoss);
      const targetPrice = takeProfit === null ? Infinity : position.entryPrice * (1 + takeProfit);
      const signal = signalAt(fastEma, slowEma, index - 1);
      if (stopLoss !== null && candle.open <= stopPrice) {
        closePosition(index, candle.open, 'stop-loss-gap');
      } else if (candle.open >= targetPrice) {
        closePosition(index, candle.open, 'take-profit-gap');
      } else if (signal === -1) {
        closePosition(index, candle.open, 'crossover');
      } else if (stopLoss !== null && candle.low <= stopPrice) {
        closePosition(index, stopPrice, 'stop-loss');
      } else if (candle.high >= targetPrice) {
        closePosition(index, targetPrice, 'take-profit');
      }
      exitedThisCandle = position === null;
    }

    // Entries only on candles that opened flat: an intrabar or open exit this
    // candle must not retroactively fund an entry at the same open.
    if (!position && !exitedThisCandle && index > 0 && signalAt(fastEma, slowEma, index - 1) === 1) {
      const entryPrice = candle.open * (1 + slippageRate);
      const quantity = cash * positionSize / (entryPrice * (1 + feeRate));
      const entryNotional = quantity * entryPrice;
      const entryFee = entryNotional * feeRate;
      cash -= entryNotional + entryFee;
      position = {
        entryIndex: index,
        entryTime: candle.time,
        entryPrice,
        signalIndex: index - 1,
        quantity,
        entryNotional,
        entryFee,
      };
      // The position was opened at this candle's open, so its own high/low are
      // already after entry: protective exits can trigger on the entry candle.
      if (stopLoss !== null && candle.low <= position.entryPrice * (1 - stopLoss)) {
        closePosition(index, position.entryPrice * (1 - stopLoss), 'stop-loss');
      } else if (takeProfit !== null && candle.high >= position.entryPrice * (1 + takeProfit)) {
        closePosition(index, position.entryPrice * (1 + takeProfit), 'take-profit');
      }
    }

    if (hadPosition || position) exposedCandles += 1;
    equity.push({
      index,
      time: candle.time,
      value: cash + (position ? position.quantity * candle.close : 0),
      cash,
      positionValue: position ? position.quantity * candle.close : 0,
    });
    benchmarkEquity.push({ index, time: candle.time, value: initialCapital * candle.close / candles[0].close });
  }

  if (position) closePosition(candles.length - 1, candles.at(-1).close, 'end-of-data');
  const finalPoint = equity.at(-1);
  finalPoint.value = cash;
  finalPoint.cash = cash;
  finalPoint.positionValue = 0;
  const dailyEquity = dailyPeriodicEquity(equity);
  const metrics = calculateMetrics({
    equity,
    dailyEquity,
    trades,
    initialCapital,
    startTime: candles[0].time,
    endTime: candles.at(-1).time,
    exposure: exposedCandles / candles.length,
    annualization,
    riskFreeRate,
    confidenceLevel,
    riskPerTrade,
  });

  return {
    ...metrics,
    trades,
    equity,
    dailyEquity,
    benchmarkEquity,
    benchmarkReturn: candles.at(-1).close / candles[0].close - 1,
    settings: { ...settings, riskPerTrade },
    hasTrades: trades.length > 0,
    dataMode: settings.dataMode,
    executionModel: 'close-signal/next-open; protective exits may fill on the entry candle; no same-candle re-entry after an exit; conservative stop-before-target ordering; final close liquidation',
    warnings: [
      ...candleGapWarnings(candles),
      ...(trades.some(trade => trade.exitReason === 'end-of-data')
        ? ['The final open position was liquidated at the last close for accounting; this is not a strategy-generated exit.']
        : []),
    ],
  };
}

export const runBacktest = runEmaCrossoverBacktest;
