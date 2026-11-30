import { calculateEma, seededRandom } from '../charts/math.js';

export function createBacktestCandles(count = 120) {
  const random = seededRandom(20261129);
  let previous = 100;
  return Array.from({ length: count }, (_, index) => {
    const drift = Math.sin(index / 11) * 0.85 + Math.sin(index / 27) * 0.65;
    const open = previous;
    const close = Math.max(50, open + drift + (random() - 0.43) * 3.2);
    const high = Math.max(open, close) + random() * 1.8;
    const low = Math.min(open, close) - random() * 1.6;
    previous = close;
    return {
      time: Date.UTC(2025, 0, 2 + index) / 1000,
      open,
      high,
      low,
      close,
      volume: Math.round(320000 + random() * 1100000),
    };
  });
}

export function runIllustrativeBacktest(candles, { fast = 9, slow = 21, initialCapital = 10000 } = {}) {
  if (candles.length <= slow || fast >= slow || initialCapital <= 0) throw new Error('Not enough candles for this strategy.');
  const fastEma = calculateEma(candles, fast);
  const slowEma = calculateEma(candles, slow);
  const trades = [];
  const equity = [{ index: 0, value: initialCapital }];
  let position = null;
  let cash = initialCapital;
  let peak = initialCapital;
  let maxDrawdown = 0;
  const returns = [];

  for (let index = slow; index < candles.length; index += 1) {
    const price = candles[index].close;
    const crossedUp = fastEma[index - 1].value <= slowEma[index - 1].value && fastEma[index].value > slowEma[index].value;
    const crossedDown = fastEma[index - 1].value >= slowEma[index - 1].value && fastEma[index].value < slowEma[index].value;
    if (!position && crossedUp) {
      position = { entryIndex: index, entryPrice: price, entryTime: candles[index].time };
    } else if (position && crossedDown) {
      const trade = { ...position, exitIndex: index, exitPrice: price, exitTime: candles[index].time, return: price / position.entryPrice - 1 };
      cash *= 1 + trade.return;
      trades.push(trade);
      returns.push(trade.return);
      position = null;
    }
    const value = position ? cash * (price / position.entryPrice) : cash;
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, (peak - value) / peak);
    equity.push({ index, value });
  }
  if (position) {
    const index = candles.length - 1;
    const price = candles[index].close;
    const trade = { ...position, exitIndex: index, exitPrice: price, exitTime: candles[index].time, return: price / position.entryPrice - 1 };
    cash *= 1 + trade.return;
    trades.push(trade);
    returns.push(trade.return);
    equity[equity.length - 1].value = cash;
  }
  const mean = returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : 0;
  const deviation = returns.length > 1 ? Math.sqrt(returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1)) : 0;
  const sharpe = deviation ? (mean / deviation) * Math.sqrt(Math.max(1, Math.round(252 / (candles.length / trades.length || 1)))) : 0;
  return {
    initialCapital,
    finalCapital: cash,
    totalReturn: cash / initialCapital - 1,
    winRate: trades.length ? trades.filter(trade => trade.return > 0).length / trades.length : 0,
    maxDrawdown,
    sharpe,
    totalTrades: trades.length,
    trades,
    equity,
    benchmarkReturn: candles.at(-1).close / candles[0].close - 1,
  };
}

export const illustrativeBacktest = runIllustrativeBacktest(createBacktestCandles());
