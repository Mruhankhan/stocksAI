import { seededRandom } from '#lib/chart-math.js';
import { runEmaCrossoverBacktest } from '#lib/quant/ema-crossover.js';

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

/**
 * Compatibility wrapper for the cinematic homepage and research workbench.
 *
 * The visible story runs the same quantitative engine as the research path
 * (`runEmaCrossoverBacktest`): signals are evaluated at candle close, entries
 * and crossover exits fill at the next candle's open, protective stops and
 * targets fill intrabar with conservative stop-before-target ordering, and
 * fees plus slippage are applied to every fill. All options are forwarded, so
 * workbench parameters (fees, slippage, stop-loss, take-profit, position
 * size) change real results instead of being ignored.
 *
 * The result shape stays compatible with the existing consumers in
 * Charts.jsx, BacktestScene.jsx, AnalysisScene.jsx and ResearchWorkbench.jsx:
 * every trade carries entryIndex/entryTime/entryPrice/exitIndex/exitTime/
 * exitPrice/return, and the top level keeps initialCapital, finalCapital,
 * totalReturn, winRate, maxDrawdown, sharpe, totalTrades, equity and
 * benchmarkReturn.
 */
export function runIllustrativeBacktest(candles, options = {}) {
  // createBacktestCandles generates deterministic synthetic candles, so every
  // result through this wrapper is labeled synthetic, never historical.
  return runEmaCrossoverBacktest(candles, { dataMode: 'synthetic', ...options });
}

export const illustrativeBacktest = runIllustrativeBacktest(createBacktestCandles());
