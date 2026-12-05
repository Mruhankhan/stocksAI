// Temporary parity probe: dumps the browser engine's trades/metrics for the
// shared fixture so the python engine can be compared against it.
import { runEmaCrossoverBacktest } from '../src/backtesting/engine.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/ema_parity.json', import.meta.url)));
const result = runEmaCrossoverBacktest(fixture.candles, {
  fast: fixture.params.fast,
  slow: fixture.params.slow,
  stopLoss: fixture.params.stopLoss,
  takeProfit: fixture.params.takeProfit,
  positionSize: fixture.params.positionSize,
  initialCapital: fixture.params.initialCapital,
  feeBps: fixture.params.feeBps,
  slippageBps: fixture.params.slippageBps,
  annualization: fixture.params.annualization,
  dataMode: 'historical',
});
const payload = {
  trades: result.trades.map(trade => ({
    entryIndex: trade.entryIndex,
    exitIndex: trade.exitIndex,
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice,
    netPnl: trade.netPnl,
    return: trade.return,
    exitReason: trade.exitReason,
  })),
  equity: result.equity.map(point => point.value),
  metrics: {
    finalCapital: result.finalCapital,
    totalReturn: result.totalReturn,
    sharpe: result.sharpe,
    sortino: result.sortino,
    maxDrawdown: result.maxDrawdown,
    totalTrades: result.totalTrades,
    winRate: result.winRate,
    profitFactor: result.profitFactor,
    volatility: result.volatility,
    exposure: result.exposure,
  },
};
writeFileSync(argv[2] ?? 'tests/js-parity.json', JSON.stringify(payload), 'utf8');
