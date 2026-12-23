const DAYS_PER_YEAR = 365.25;
const SECONDS_PER_DAY = 86400;

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function sampleDeviation(values) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}

/** Keep the last equity mark in each UTC day, in source order. */
export function dailyPeriodicEquity(equity) {
  const byDay = new Map();
  for (const point of equity) {
    const day = Math.floor(point.time / SECONDS_PER_DAY) * SECONDS_PER_DAY;
    byDay.set(day, { ...point, day });
  }
  return [...byDay.values()];
}

export function periodicReturns(equity, initialCapital) {
  const returns = [];
  let previous = initialCapital;
  for (const point of equity) {
    returns.push(point.value / previous - 1);
    previous = point.value;
  }
  return returns;
}

export function calculateDrawdown(equity, initialCapital) {
  let peak = initialCapital;
  let peakTime = equity[0]?.time ?? null;
  let maximum = 0;
  let maximumDollars = 0;
  let startTime = null;
  let endTime = null;
  for (const point of equity) {
    if (point.value > peak) {
      peak = point.value;
      peakTime = point.time;
    }
    const drawdown = peak > 0 ? 1 - point.value / peak : 0;
    if (drawdown > maximum) {
      maximum = drawdown;
      maximumDollars = peak - point.value;
      startTime = peakTime;
      endTime = point.time;
    }
  }
  return { maxDrawdown: maximum, maxDollarDrawdown: maximumDollars, maxDrawdownStart: startTime, maxDrawdownEnd: endTime };
}

export function historicalTailRisk(returns, confidenceLevel = 0.95) {
  if (!returns.length) return { valueAtRisk: 0, conditionalValueAtRisk: 0 };
  const sorted = [...returns].sort((a, b) => a - b);
  // Epsilon keeps exact ranks like (1-0.95)*20 === 1 from floating one sample deeper.
  const index = Math.max(0, Math.ceil((1 - confidenceLevel) * sorted.length - 1e-9) - 1);
  const quantile = sorted[index];
  const tail = sorted.slice(0, index + 1);
  return { valueAtRisk: -quantile, conditionalValueAtRisk: -mean(tail) };
}

/**
 * Heuristic only: gambler's-ruin estimate from empirical win rate, payoff and
 * fixed fractional risk. It is not a probability guarantee or a forecast.
 */
export function estimateRiskOfRuin({ winRate, averageWin, averageLoss, totalTrades, riskPerTrade }) {
  const common = {
    riskPerTrade,
    method: "gambler's ruin heuristic using empirical edge p - (1-p)/payoff and 1/riskPerTrade units",
    isEstimate: true,
    guarantee: false,
    warning: 'Illustrative estimate only, not a guarantee; it assumes stationary independent trades and constant fractional risk.',
  };
  if (!totalTrades) return { riskOfRuin: { ...common, estimate: null }, riskOfRuinEstimate: null };
  if (!averageLoss) {
    const estimate = averageWin > 0 ? 0 : null;
    return { riskOfRuin: { ...common, estimate }, riskOfRuinEstimate: estimate };
  }
  const payoff = averageWin / averageLoss;
  const edge = winRate - (1 - winRate) / payoff;
  const estimate = edge <= 0 ? 1 : Math.min(1, ((1 - edge) / (1 + edge)) ** (1 / riskPerTrade));
  return { riskOfRuin: { ...common, estimate }, riskOfRuinEstimate: estimate };
}

/** Risk metrics use daily close-to-close returns, including the initial-capital anchor. */
export function calculateMetrics({
  equity,
  dailyEquity,
  trades,
  initialCapital,
  startTime,
  endTime,
  exposure,
  annualization = 252,
  riskFreeRate = 0,
  confidenceLevel = 0.95,
  riskPerTrade = 0.01,
}) {
  const finalCapital = equity.at(-1)?.value ?? initialCapital;
  const totalReturn = finalCapital / initialCapital - 1;
  const elapsedYears = Math.max(0, (endTime - startTime) / (SECONDS_PER_DAY * DAYS_PER_YEAR));
  const cagr = elapsedYears > 0 ? (finalCapital / initialCapital) ** (1 / elapsedYears) - 1 : null;
  const returns = periodicReturns(dailyEquity, initialCapital);
  const periodicRiskFreeRate = (1 + riskFreeRate) ** (1 / annualization) - 1;
  const excessReturns = returns.map(value => value - periodicRiskFreeRate);
  // Sharpe and Sortino use excess returns; volatility stays risk-free-rate independent.
  const deviation = sampleDeviation(excessReturns);
  const rawDeviation = sampleDeviation(returns);
  const downsideDeviation = returns.length > 1
    ? Math.sqrt(excessReturns.reduce((sum, value) => sum + Math.min(0, value) ** 2, 0) / (returns.length - 1))
    : 0;
  const averageExcessReturn = mean(excessReturns);
  const sharpe = deviation > 0 ? averageExcessReturn / deviation * Math.sqrt(annualization) : null;
  const sortino = downsideDeviation > 0 ? averageExcessReturn / downsideDeviation * Math.sqrt(annualization) : null;
  const drawdown = calculateDrawdown(dailyEquity, initialCapital);
  const netProfit = finalCapital - initialCapital;
  const recoveryFactor = drawdown.maxDollarDrawdown > 0 ? netProfit / drawdown.maxDollarDrawdown : null;
  const wins = trades.filter(trade => trade.netPnl > 0);
  const losses = trades.filter(trade => trade.netPnl < 0);
  const grossProfit = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
  const grossLoss = -losses.reduce((sum, trade) => sum + trade.netPnl, 0);
  // Trade-derived statistics are undefined without trades; report null, never a fabricated zero.
  const hasTrades = trades.length > 0;
  const averageWin = wins.length ? grossProfit / wins.length : null;
  const averageLoss = losses.length ? grossLoss / losses.length : null;
  const winRate = hasTrades ? wins.length / trades.length : null;
  let currentConsecutiveLosses = 0;
  let maxConsecutiveLosses = 0;
  for (const trade of trades) {
    currentConsecutiveLosses = trade.netPnl < 0 ? currentConsecutiveLosses + 1 : 0;
    maxConsecutiveLosses = Math.max(maxConsecutiveLosses, currentConsecutiveLosses);
  }
  const tailRisk = historicalTailRisk(returns, confidenceLevel);
  const ruin = estimateRiskOfRuin({ winRate, averageWin, averageLoss, totalTrades: trades.length, riskPerTrade });

  return {
    initialCapital,
    finalCapital,
    totalReturn,
    cagr,
    sharpe,
    sortino,
    ...drawdown,
    calmar: drawdown.maxDrawdown > 0 && cagr !== null ? cagr / drawdown.maxDrawdown : null,
    recoveryFactor,
    totalTrades: trades.length,
    winRate,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    expectancy: hasTrades ? (grossProfit - grossLoss) / trades.length : null,
    expectancyReturn: hasTrades ? mean(trades.map(trade => trade.return)) : null,
    averageWin,
    averageLoss,
    averageWinReturn: wins.length ? mean(wins.map(trade => trade.return)) : null,
    averageLossReturn: losses.length ? -mean(losses.map(trade => trade.return)) : null,
    maxConsecutiveLosses,
    consecutiveLosses: currentConsecutiveLosses,
    volatility: rawDeviation * Math.sqrt(annualization),
    exposure,
    valueAtRisk: tailRisk.valueAtRisk,
    conditionalValueAtRisk: tailRisk.conditionalValueAtRisk,
    var: tailRisk.valueAtRisk,
    cvar: tailRisk.conditionalValueAtRisk,
    confidenceLevel,
    ...ruin,
  };
}
