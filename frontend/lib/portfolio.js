/**
 * Portfolio research analytics.
 *
 * Risk numbers (Sharpe, Sortino, volatility, drawdown, VaR/CVaR) are computed
 * by reusing `frontend/lib/quant/metrics.js` — the same audited implementation
 * the backtesting engine and homepage use. This module only adds multi-asset
 * composition: alignment, allocation, correlation/covariance, risk
 * contribution, diversification and benchmark comparison.
 *
 * All inputs are real daily candles fetched from the providers; nothing here
 * generates prices. Series with mismatched histories are intersected on
 * timestamps and the report discloses how many observations survived.
 */

import {
  calculateMetrics,
  dailyPeriodicEquity,
  historicalTailRisk,
} from './quant/metrics.js';

/** Close-to-close return series keyed by timestamp. */
export function returnsByTime(candles) {
  const returns = new Map();
  for (let index = 1; index < candles.length; index += 1) {
    const previous = candles[index - 1].close;
    if (Number.isFinite(previous) && previous > 0 && Number.isFinite(candles[index].close) && candles[index].close > 0) {
      returns.set(candles[index].time, candles[index].close / previous - 1);
    }
  }
  return returns;
}

// Both endpoints must match. A missing session must never pair a two-session
// return in one instrument with a single-session return in another.
export function alignedDailyReturns(candlesBySymbol, limit = Infinity) {
  const starts = new Map();
  const mismatched = new Set();
  const maps = {};
  for (const [symbol, candles] of candlesBySymbol) {
    const unique = new Map();
    for (const candle of candles ?? []) {
      if (Number.isFinite(candle?.time)) unique.set(candle.time, candle);
    }
    const ordered = [...unique.values()].sort((a, b) => a.time - b.time);
    maps[symbol] = returnsByTime(ordered);
    for (let i = 1; i < ordered.length; i++) {
      const { time } = ordered[i];
      const previous = ordered[i - 1].time;
      if (starts.has(time) && starts.get(time) !== previous) mismatched.add(time);
      starts.set(time, previous);
    }
  }
  for (const series of Object.values(maps)) {
    for (const time of mismatched) series.delete(time);
  }
  const aligned = alignReturns(maps);
  if (aligned.observations > limit) {
    aligned.times = aligned.times.slice(-limit);
    for (const symbol of aligned.symbols) aligned.bySymbol[symbol] = aligned.bySymbol[symbol].slice(-limit);
    aligned.observations = aligned.times.length;
  }
  return { ...aligned, startTime: starts.get(aligned.times[0]) };
}

/** Intersect per-symbol return maps on shared timestamps. */
export function alignReturns(returnsBySymbol) {
  const symbols = Object.keys(returnsBySymbol);
  if (!symbols.length) return { times: [], bySymbol: {}, observations: 0, symbols };
  const [base, ...rest] = symbols;
  let times = [...returnsBySymbol[base].keys()];
  for (const symbol of rest) {
    const other = returnsBySymbol[symbol];
    times = times.filter(time => other.has(time));
  }
  times.sort((a, b) => a - b);
  const bySymbol = {};
  for (const symbol of symbols) {
    bySymbol[symbol] = times.map(time => returnsBySymbol[symbol].get(time));
  }
  return { times, bySymbol, symbols, observations: times.length };
}

/** Weighted portfolio return series. Weights are normalized to sum to 1. */
export function portfolioReturns(aligned, weights) {
  const symbols = aligned.symbols ?? Object.keys(aligned.bySymbol);
  const totalWeight = symbols.reduce((sum, symbol) => sum + (weights[symbol] ?? 0), 0);
  if (!(totalWeight > 0)) throw new Error('Portfolio weights must sum to a positive value.');
  return aligned.times.map((_, index) => {
    let value = 0;
    for (const symbol of symbols) {
      value += (weights[symbol] ?? 0) / totalWeight * aligned.bySymbol[symbol][index];
    }
    return value;
  });
}

/** Build an equity curve from a return series, then reuse the engine metrics. */
export function equityCurveMetrics(times, returns, initialCapital = 10000, options = {}) {
  const equity = [];
  let value = initialCapital;
  for (let index = 0; index < returns.length; index += 1) {
    value *= 1 + returns[index];
    equity.push({ index, time: times[index], value });
  }
  const dailyEquity = dailyPeriodicEquity(equity);
  const metrics = calculateMetrics({
    equity,
    dailyEquity,
    trades: [],
    initialCapital,
    startTime: times[0],
    endTime: times.at(-1),
    exposure: 1,
    annualization: options.annualization ?? 252,
    riskFreeRate: options.riskFreeRate ?? 0,
    confidenceLevel: options.confidenceLevel ?? 0.95,
  });
  return { equity, dailyEquity, metrics };
}

/** Per-asset metrics (return, volatility, Sharpe, VaR, drawdown) reusing the same engine. */
export function positionMetrics(times, bySymbol, weights, initialCapital = 10000, options = {}) {
  const symbols = Object.keys(bySymbol);
  const totalWeight = symbols.reduce((sum, symbol) => sum + (weights[symbol] ?? 0), 0);
  return symbols.map(symbol => {
    const { metrics } = equityCurveMetrics(times, bySymbol[symbol], initialCapital, options);
    const weight = (weights[symbol] ?? 0) / (totalWeight || 1);
    return {
      symbol,
      weight,
      totalReturn: metrics.totalReturn,
      cagr: metrics.cagr,
      volatility: metrics.volatility,
      sharpe: metrics.sharpe,
      sortino: metrics.sortino,
      maxDrawdown: metrics.maxDrawdown,
      valueAtRisk: metrics.valueAtRisk,
      contribution: metrics.totalReturn * weight,
    };
  });
}

/** Pearson correlation matrix across aligned per-symbol return series. */
export function correlationMatrix(bySymbol) {
  const symbols = Object.keys(bySymbol);
  const correlations = {};
  for (const a of symbols) {
    correlations[a] = {};
    for (const b of symbols) {
      correlations[a][b] = pearson(bySymbol[a], bySymbol[b]);
    }
  }
  return { symbols, correlations };
}

export function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 2 || a.length !== b.length || a.every(value => value === a[0]) || b.every(value => value === b[0])) return null;
  let sumA = 0;
  let sumB = 0;
  for (let index = 0; index < n; index += 1) { sumA += a[index]; sumB += b[index]; }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let index = 0; index < n; index += 1) {
    const da = a[index] - meanA;
    const db = b[index] - meanB;
    covariance += da * db;
    varianceA += da * da;
    varianceB += db * db;
  }
  if (varianceA <= 0 || varianceB <= 0) return null;
  const coefficient = covariance / Math.sqrt(varianceA * varianceB);
  return Number.isFinite(coefficient) ? Math.max(-1, Math.min(1, coefficient)) : null;
}

/** Sample covariance matrix (same normalization as correlation: n-1). */
export function covarianceMatrix(bySymbol) {
  const symbols = Object.keys(bySymbol);
  const n = Math.min(...symbols.map(symbol => bySymbol[symbol].length));
  const covariances = {};
  for (const a of symbols) {
    covariances[a] = {};
    for (const b of symbols) {
      let sum = 0;
      if (n >= 2) {
        let sumA = 0;
        let sumB = 0;
        for (let index = 0; index < n; index += 1) { sumA += bySymbol[a][index]; sumB += bySymbol[b][index]; }
        const meanA = sumA / n;
        const meanB = sumB / n;
        for (let index = 0; index < n; index += 1) sum += (bySymbol[a][index] - meanA) * (bySymbol[b][index] - meanB);
        sum /= n - 1;
      }
      covariances[a][b] = sum;
    }
  }
  return { symbols, covariances, observations: n };
}

/** Portfolio volatility from weights + covariance (annualized by `periods`). */
export function portfolioVolatility(weights, covariances, symbols, periods = 252) {
  let variance = 0;
  for (const a of symbols) {
    for (const b of symbols) {
      variance += (weights[a] ?? 0) * (weights[b] ?? 0) * covariances[a][b];
    }
  }
  // A quadratic form can only be numerically negative through rounding; clamp.
  return Math.sqrt(Math.max(0, variance) * periods);
}

/** Percent contribution of each position to portfolio variance. */
export function riskContributions(weights, covariances, symbols, periods = 252) {
  const contributions = {};
  let total = 0;
  for (const a of symbols) {
    let row = 0;
    for (const b of symbols) row += (weights[b] ?? 0) * covariances[a][b];
    contributions[a] = (weights[a] ?? 0) * row;
    total += contributions[a];
  }
  return symbols.map(symbol => ({
    symbol,
    varianceContribution: contributions[symbol],
    shareOfRisk: total > 0 ? contributions[symbol] / total : null,
  }));
}

/** Diversification: HHI concentration, effective N, average correlation, diversification ratio. */
export function diversificationStats(weights, covariances, correlations, symbols, periods = 252) {
  const totalWeight = symbols.reduce((sum, symbol) => sum + (weights[symbol] ?? 0), 0) || 1;
  const normalized = Object.fromEntries(symbols.map(symbol => [symbol, (weights[symbol] ?? 0) / totalWeight]));
  const hhi = symbols.reduce((sum, symbol) => sum + normalized[symbol] ** 2, 0);
  const weightedVol = symbols.reduce((sum, symbol) => sum + normalized[symbol] * Math.sqrt((covariances[symbol]?.[symbol] ?? 0) * periods), 0);
  const portfolioVol = portfolioVolatility(normalized, covariances, symbols, periods);
  // Perfectly offsetting positions can drive portfolio volatility to exactly
  // zero: the diversification ratio is then unbounded, reported as Infinity.
  let pairs = 0;
  let correlationSum = 0;
  for (let a = 0; a < symbols.length; a += 1) {
    for (let b = a + 1; b < symbols.length; b += 1) {
      const value = correlations[symbols[a]]?.[symbols[b]];
      if (value == null) continue;
      correlationSum += value;
      pairs += 1;
    }
  }
  return {
    hhi,
    effectivePositions: hhi > 0 ? 1 / hhi : null,
    averagePairCorrelation: pairs ? correlationSum / pairs : null,
    diversificationRatio: portfolioVol > 0 ? weightedVol / portfolioVol : weightedVol > 0 ? Infinity : null,
    portfolioVolatility: portfolioVol,
  };
}

/** Beta/alpha versus a benchmark over aligned common timestamps. */
export function benchmarkComparison(portfolioSeries, benchmarkSeries, { periods = 252, riskFreeRate = 0 } = {}) {
  const n = Math.min(portfolioSeries.length, benchmarkSeries.length);
  if (n < 2) return { beta: null, alpha: null, correlation: null, trackingError: null, observations: n };
  const portfolio = portfolioSeries.slice(-n);
  const benchmark = benchmarkSeries.slice(-n);
  const correlation = pearson(portfolio, benchmark);
  let meanP = 0;
  let meanB = 0;
  for (let index = 0; index < n; index += 1) { meanP += portfolio[index]; meanB += benchmark[index]; }
  meanP /= n;
  meanB /= n;
  let varianceB = 0;
  let covariance = 0;
  let squaredTracking = 0;
  for (let index = 0; index < n; index += 1) {
    covariance += (portfolio[index] - meanP) * (benchmark[index] - meanB);
    varianceB += (benchmark[index] - meanB) ** 2;
    squaredTracking += ((portfolio[index] - meanP) - (benchmark[index] - meanB)) ** 2;
  }
  covariance /= n - 1;
  varianceB /= n - 1;
  const beta = varianceB > 0 && !benchmark.every(value => value === benchmark[0]) ? covariance / varianceB : null;
  const trackingError = Math.sqrt(squaredTracking / (n - 1) * periods);
  const annualReturnP = (1 + meanP) ** periods - 1;
  const annualReturnB = (1 + meanB) ** periods - 1;
  const alpha = beta == null ? null : annualReturnP - (riskFreeRate + beta * (annualReturnB - riskFreeRate));
  return {
    beta,
    alpha,
    correlation,
    trackingError,
    observations: n,
    benchmarkTotalReturn: benchmark.reduce((product, value) => product * (1 + value), 1) - 1,
    portfolioTotalReturn: portfolio.reduce((product, value) => product * (1 + value), 1) - 1,
  };
}

/** Portfolio tail risk (VaR/CVaR) from the historical daily returns. */
export function portfolioTailRisk(returns, confidenceLevel = 0.95) {
  return historicalTailRisk(returns, confidenceLevel);
}

/** Full portfolio report from daily candles per symbol. */
export function buildPortfolioReport(candlesBySymbol, weights, {
  initialCapital = 10000,
  benchmarkSymbol = 'SPY',
  periods = 252,
  riskFreeRate = 0,
  confidenceLevel = 0.95,
} = {}) {
  const symbols = Object.keys(candlesBySymbol || {});
  if (!symbols.length) throw new Error('Provide daily candles for at least one symbol.');
  const returns = alignedDailyReturns(Object.entries(candlesBySymbol));
  if (returns.observations < 21) {
    throw new Error(`Only ${returns.observations} shared daily observations; need at least 21 for meaningful statistics.`);
  }
  const weightsForSymbols = Object.fromEntries(symbols.map(symbol => [symbol, weights[symbol] ?? 0]));
  const series = portfolioReturns(returns, weightsForSymbols);
  const { equity, metrics } = equityCurveMetrics(returns.times, series, initialCapital, { annualization: periods, riskFreeRate, confidenceLevel });
  const { covariances } = covarianceMatrix(returns.bySymbol);
  const { correlations } = correlationMatrix(returns.bySymbol);
  const positions = positionMetrics(returns.times, returns.bySymbol, weightsForSymbols, initialCapital, { annualization: periods, riskFreeRate, confidenceLevel });
  const benchmarkReturns = returns.bySymbol[benchmarkSymbol];
  const benchmark = benchmarkReturns
    ? benchmarkComparison(series, benchmarkReturns, { periods, riskFreeRate })
    : null;
  const tail = portfolioTailRisk(series, confidenceLevel);
  return {
    symbols,
    observations: returns.observations,
    firstTime: returns.startTime,
    benchmarkReturns,
    lastTime: returns.times.at(-1),
    weights: weightsForSymbols,
    metrics,
    equity,
    positions,
    covarianceMatrix: covariances,
    correlationMatrix: correlations,
    riskContributions: riskContributions(weightsForSymbols, covariances, symbols, periods),
    diversification: diversificationStats(weightsForSymbols, covariances, correlations, symbols, periods),
    benchmark,
    tailRisk: { valueAtRisk: tail.valueAtRisk, conditionalValueAtRisk: tail.conditionalValueAtRisk, confidenceLevel },
    initialCapital,
    finalCapital: equity.at(-1).value,
    dataMode: 'historical',
    caveats: [
      'Statistics use close-to-close daily returns over shared timestamps only.',
      'The model restores target weights each session and excludes costs and cash flows.',
      metrics.totalTrades === 0 ? 'Trade statistics are null: a static portfolio has no trades by construction.' : '',
    ].filter(Boolean),
  };
}
