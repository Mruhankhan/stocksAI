// Performance and risk analytics for a backtest result.
//
// Formulas (documented in docs/architecture/BACKTEST_TERMINAL.md):
//  * Returns for risk statistics are DAILY close-to-close returns of the
//    equity curve (last mark of each New York trading day), anchored at the
//    initial capital, so intraday and daily backtests are comparable.
//  * Annualisation: √252 for volatility/Sharpe/Sortino; CAGR uses calendar
//    time ((final/initial)^(1/years) − 1, years = days / 365.25).
//  * A statistic is reported as null with a reason instead of a number when
//    its sample is too small to mean anything:
//      CAGR / annualised return / Calmar  → span < MIN_ANNUALISE_DAYS days
//      volatility, Sharpe, Sortino, VaR, CVaR, beta, correlation
//                                         → fewer than MIN_DAILY_RETURNS daily returns
//  * Sharpe = mean(daily excess return) / stdev · √252 (sample stdev, n − 1).
//  * Sortino = mean(daily excess) / downside deviation · √252, where downside
//    deviation = √(Σ min(0, r)² / (n − 1)).
//  * Max drawdown uses every bar's mark-to-market equity.
//  * Profit factor = gross profit / gross loss of closed trades (net of costs).
//  * Expectancy = mean net P&L per closed trade.
//  * VaR/CVaR: historical, one day, 95 %, from daily returns.
import { estimateRiskOfRuin } from './metrics.js';
import { DAYS_PER_YEAR, SECONDS_PER_DAY, WEEKDAY_NAMES, nyDate, nyWeekday } from './time.js';

export const MIN_ANNUALISE_DAYS = 182;
export const MIN_DAILY_RETURNS = 30;
export const ROLLING_WINDOW = 63;

const mean = values => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
function stdev(values) {
  if (values.length < 2) return null;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}
const sum = values => values.reduce((total, value) => total + value, 0);

/** Last equity mark of each New York trading day. */
export function dailySeries(points, key = 'equity') {
  const byDay = new Map();
  for (const point of points) {
    const value = point[key];
    if (value === null || value === undefined) continue;
    byDay.set(nyDate(point.time), { date: nyDate(point.time), time: point.time, value });
  }
  return [...byDay.values()];
}

export function returnsFrom(series, anchor) {
  const out = [];
  let previous = anchor;
  for (const point of series) {
    if (previous) out.push(point.value / previous - 1);
    previous = point.value;
  }
  return out;
}

export function drawdownSeries(points, key = 'equity', initial = null) {
  let peak = initial ?? points[0]?.[key] ?? 0;
  return points.map(point => {
    const value = point[key];
    if (value > peak) peak = value;
    return { time: point.time, value: peak > 0 ? value / peak - 1 : 0 };
  });
}

/** Drawdown episodes: peak → trough → recovery (null if not recovered). */
export function drawdownPeriods(points, key = 'equity', initial = null, limit = 5) {
  const periods = [];
  let peak = initial ?? points[0]?.[key];
  let peakTime = points[0]?.time;
  let current = null;
  for (const point of points) {
    const value = point[key];
    if (value >= peak) {
      if (current) { current.recoveryTime = point.time; periods.push(current); current = null; }
      peak = value;
      peakTime = point.time;
      continue;
    }
    const depth = value / peak - 1;
    if (!current) current = { peakTime, troughTime: point.time, depth, recoveryTime: null };
    if (depth < current.depth) { current.depth = depth; current.troughTime = point.time; }
  }
  if (current) periods.push(current);
  const lastTime = points.at(-1)?.time;
  return periods
    .map(period => ({ ...period, durationDays: ((period.recoveryTime ?? lastTime) - period.peakTime) / SECONDS_PER_DAY, recovered: period.recoveryTime !== null }))
    .sort((a, b) => a.depth - b.depth)
    .slice(0, limit);
}

export function historicalVaR(returns, level = 0.95) {
  if (returns.length < MIN_DAILY_RETURNS) return { valueAtRisk: null, conditionalValueAtRisk: null };
  const sorted = [...returns].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil((1 - level) * sorted.length - 1e-9) - 1);
  return { valueAtRisk: -sorted[index], conditionalValueAtRisk: -mean(sorted.slice(0, index + 1)) };
}

function riskStats(returns, riskFree = 0) {
  if (returns.length < MIN_DAILY_RETURNS) return { volatility: null, sharpe: null, sortino: null, downsideDeviation: null };
  const daily = (1 + riskFree) ** (1 / 252) - 1;
  const excess = returns.map(value => value - daily);
  const deviation = stdev(excess);
  const downside = Math.sqrt(sum(excess.map(value => Math.min(0, value) ** 2)) / (excess.length - 1));
  const average = mean(excess);
  return {
    volatility: stdev(returns) * Math.sqrt(252),
    sharpe: deviation > 0 ? average / deviation * Math.sqrt(252) : null,
    sortino: downside > 0 ? average / downside * Math.sqrt(252) : null,
    downsideDeviation: downside * Math.sqrt(252),
  };
}

export function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < MIN_DAILY_RETURNS) return null;
  const x = a.slice(-n);
  const y = b.slice(-n);
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0; let sxx = 0; let syy = 0;
  for (let index = 0; index < n; index += 1) {
    sxy += (x[index] - mx) * (y[index] - my);
    sxx += (x[index] - mx) ** 2;
    syy += (y[index] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Align two daily series by date and return paired returns. */
export function pairedDailyReturns(seriesA, seriesB) {
  const mapB = new Map(seriesB.map(point => [point.date, point.value]));
  const pairs = seriesA.filter(point => mapB.has(point.date)).map(point => [point.value, mapB.get(point.date)]);
  const a = [];
  const b = [];
  for (let index = 1; index < pairs.length; index += 1) {
    a.push(pairs[index][0] / pairs[index - 1][0] - 1);
    b.push(pairs[index][1] / pairs[index - 1][1] - 1);
  }
  return { a, b };
}

function seriesSummary(points, key, initial) {
  const daily = dailySeries(points, key);
  const returns = returnsFrom(daily, initial);
  const final = daily.at(-1)?.value ?? initial;
  const spanDays = points.length > 1 ? (points.at(-1).time - points[0].time) / SECONDS_PER_DAY : 0;
  const years = spanDays / DAYS_PER_YEAR;
  const annualise = spanDays >= MIN_ANNUALISE_DAYS;
  const cagr = annualise && final > 0 ? (final / initial) ** (1 / years) - 1 : null;
  const drawdowns = drawdownSeries(points, key, initial);
  const maxDrawdown = Math.min(0, ...drawdowns.map(point => point.value));
  return { daily, returns, final, totalReturn: final / initial - 1, spanDays, years, cagr, maxDrawdown: -maxDrawdown, ...riskStats(returns) };
}

function streaks(trades) {
  let wins = 0; let losses = 0; let maxWins = 0; let maxLosses = 0;
  for (const trade of trades) {
    if (trade.netPnl > 0) { wins += 1; losses = 0; } else if (trade.netPnl < 0) { losses += 1; wins = 0; } else { wins = 0; losses = 0; }
    maxWins = Math.max(maxWins, wins);
    maxLosses = Math.max(maxLosses, losses);
  }
  return { maxConsecutiveWins: maxWins, maxConsecutiveLosses: maxLosses };
}

export function tradeStats(trades) {
  const wins = trades.filter(trade => trade.netPnl > 0);
  const losses = trades.filter(trade => trade.netPnl < 0);
  const grossProfit = sum(wins.map(trade => trade.netPnl));
  const grossLoss = -sum(losses.map(trade => trade.netPnl));
  const has = trades.length > 0;
  const sorted = [...trades].sort((a, b) => a.return - b.return);
  return {
    totalTrades: trades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRate: has ? wins.length / trades.length : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : null),
    grossProfit,
    grossLoss,
    netPnl: sum(trades.map(trade => trade.netPnl)),
    averageWin: wins.length ? grossProfit / wins.length : null,
    averageLoss: losses.length ? -grossLoss / losses.length : null,
    averageWinReturn: wins.length ? mean(wins.map(trade => trade.return)) : null,
    averageLossReturn: losses.length ? mean(losses.map(trade => trade.return)) : null,
    averageTradeReturn: has ? mean(trades.map(trade => trade.return)) : null,
    expectancy: has ? sum(trades.map(trade => trade.netPnl)) / trades.length : null,
    payoffRatio: wins.length && losses.length ? (grossProfit / wins.length) / (grossLoss / losses.length) : null,
    bestTrade: sorted.at(-1) || null,
    worstTrade: sorted[0] || null,
    averageBarsHeld: has ? mean(trades.map(trade => trade.barsHeld)) : null,
    averageHoldDays: has ? mean(trades.map(trade => trade.holdSeconds / SECONDS_PER_DAY)) : null,
    totalCommission: sum(trades.map(trade => trade.commission)),
    totalSlippage: sum(trades.map(trade => trade.slippageCost)),
    ...streaks(trades),
  };
}

export function histogram(values, bins = 20) {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return [];
  let min = Math.min(...finite);
  let max = Math.max(...finite);
  if (min === max) { min -= 0.5; max += 0.5; }
  const width = (max - min) / bins;
  const out = Array.from({ length: bins }, (_, index) => ({ from: min + index * width, to: min + (index + 1) * width, count: 0 }));
  for (const value of finite) out[Math.min(bins - 1, Math.floor((value - min) / width))].count += 1;
  return out;
}

/** Year → [12 monthly returns | null] from daily equity, plus yearly totals. */
export function monthlyReturns(daily, initial) {
  const monthEnd = new Map();
  for (const point of daily) monthEnd.set(point.date.slice(0, 7), point.value);
  const rows = new Map();
  let previous = initial;
  for (const [month, value] of monthEnd) {
    const [year, mm] = month.split('-').map(Number);
    if (!rows.has(year)) rows.set(year, { year, months: new Array(12).fill(null), start: previous });
    rows.get(year).months[mm - 1] = value / previous - 1;
    rows.get(year).end = value;
    previous = value;
  }
  return [...rows.values()].map(row => ({ year: row.year, months: row.months, total: row.end / row.start - 1 }));
}

function rolling(daily, initial, window = ROLLING_WINDOW) {
  const returns = returnsFrom(daily, initial);
  if (returns.length < window * 2) return null;
  const out = { window, returns: [], volatility: [], sharpe: [], drawdown: [] };
  for (let index = window - 1; index < returns.length; index += 1) {
    const slice = returns.slice(index - window + 1, index + 1);
    const time = daily[index].time;
    const growth = slice.reduce((product, value) => product * (1 + value), 1) - 1;
    const deviation = stdev(slice);
    let peak = 1; let equity = 1; let worst = 0;
    for (const value of slice) { equity *= 1 + value; peak = Math.max(peak, equity); worst = Math.min(worst, equity / peak - 1); }
    out.returns.push({ time, value: growth });
    out.volatility.push({ time, value: deviation * Math.sqrt(252) });
    out.sharpe.push({ time, value: deviation > 0 ? mean(slice) / deviation * Math.sqrt(252) : null });
    out.drawdown.push({ time, value: worst });
  }
  return out;
}

function rollingWinRate(trades, window = 20) {
  if (trades.length < window) return null;
  const out = [];
  for (let index = window - 1; index < trades.length; index += 1) {
    const slice = trades.slice(index - window + 1, index + 1);
    out.push({ time: trades[index].exitTime, value: slice.filter(trade => trade.netPnl > 0).length / window });
  }
  return { window, series: out };
}

function bySide(trades) {
  return ['long', 'short'].map(side => {
    const subset = trades.filter(trade => trade.side === side);
    const stats = tradeStats(subset);
    return { side, trades: subset.length, winRate: stats.winRate, netPnl: stats.netPnl, averageReturn: stats.averageTradeReturn, profitFactor: stats.profitFactor };
  });
}

function byWeekday(trades) {
  const rows = WEEKDAY_NAMES.map((name, day) => ({ day, name, trades: 0, netPnl: 0, wins: 0 }));
  for (const trade of trades) {
    const row = rows[nyWeekday(trade.entryTime)];
    row.trades += 1;
    row.netPnl += trade.netPnl;
    if (trade.netPnl > 0) row.wins += 1;
  }
  return rows.filter(row => row.trades > 0).map(row => ({ ...row, winRate: row.wins / row.trades }));
}

const reason = (condition, text) => (condition ? text : null);

/** Full analytics block for a backtest result. */
export function analyzeBacktest(result, { riskFree = 0 } = {}) {
  const { equity, trades, initialCapital: initial, benchmark } = result;
  const strategy = seriesSummary(equity, 'equity', initial);
  const stats = tradeStats(trades);
  const exposureBars = equity.filter(point => point.positions > 0).length;
  const averageEquity = mean(equity.map(point => point.equity)) || initial;
  const tradedNotional = sum(trades.map(trade => trade.entryNotional + trade.qty * trade.exitPrice));
  const benchmarkPoints = (benchmark.external || benchmark.sameAsset || []).filter(point => point.value !== null);
  const benchmarkLabel = benchmark.external ? benchmark.externalSymbol : `${result.strategy.symbol} buy & hold`;
  const bench = benchmarkPoints.length > 1 ? seriesSummary(benchmarkPoints.map(point => ({ time: point.time, equity: point.value })), 'equity', initial) : null;
  const sameAsset = (benchmark.sameAsset || []).filter(point => point.value !== null);
  const underlying = sameAsset.length > 1 ? dailySeries(sameAsset.map(point => ({ time: point.time, equity: point.value }))) : [];

  let relative = { beta: null, correlation: null, alpha: null, trackingError: null, informationRatio: null };
  if (bench) {
    const { a, b } = pairedDailyReturns(strategy.daily, bench.daily);
    const corr = correlation(a, b);
    if (corr !== null) {
      const varianceB = stdev(b) ** 2;
      const covariance = corr * stdev(a) * stdev(b);
      const beta = varianceB > 0 ? covariance / varianceB : null;
      const active = a.map((value, index) => value - b[index]);
      const tracking = stdev(active);
      relative = {
        beta,
        correlation: corr,
        alpha: beta !== null ? (mean(a) - beta * mean(b)) * 252 : null,
        trackingError: tracking * Math.sqrt(252),
        informationRatio: tracking > 0 ? mean(active) / tracking * Math.sqrt(252) : null,
      };
    }
  }
  const correlations = (() => {
    const series = [['Strategy', strategy.daily]];
    if (underlying.length) series.push([result.strategy.symbol, underlying]);
    if (benchmark.external && bench) series.push([benchmark.externalSymbol, bench.daily]);
    const labels = series.map(([label]) => label);
    const matrix = series.map(([, a]) => series.map(([, b]) => {
      if (a === b) return 1;
      const paired = pairedDailyReturns(a, b);
      return correlation(paired.a, paired.b);
    }));
    return { labels, matrix };
  })();

  const tail = historicalVaR(strategy.returns);
  const stopPct = (result.strategy.risk.stopLossPct || 0) / 100;
  const sizing = result.strategy.sizing;
  const riskPerTrade = sizing.mode === 'riskPct' ? sizing.value / 100 : Math.min(0.99, (stopPct || 1) * (sizing.mode === 'equityPct' ? sizing.value / 100 : 1));
  const ruin = stats.totalTrades >= 20
    ? estimateRiskOfRuin({ winRate: stats.winRate, averageWin: stats.averageWin, averageLoss: stats.averageLoss === null ? null : -stats.averageLoss, totalTrades: stats.totalTrades, riskPerTrade })
    : null;

  const insufficient = {
    cagr: reason(strategy.cagr === null, `Span ${strategy.spanDays.toFixed(1)} days < ${MIN_ANNUALISE_DAYS}: annualising would extrapolate.`),
    sharpe: reason(strategy.sharpe === null, `${strategy.returns.length} daily returns < ${MIN_DAILY_RETURNS}: too few to estimate risk.`),
    trades: reason(stats.totalTrades < 30, `${stats.totalTrades} closed trades: win rate and profit factor are statistically weak below ~30 trades.`),
    ruin: reason(ruin === null, 'Risk of ruin needs at least 20 closed trades.'),
  };

  return {
    summary: {
      initialCapital: initial,
      finalEquity: strategy.final,
      netProfit: strategy.final - initial,
      totalReturn: strategy.totalReturn,
      cagr: strategy.cagr,
      annualizedReturn: strategy.cagr,
      volatility: strategy.volatility,
      sharpe: strategy.sharpe,
      sortino: strategy.sortino,
      downsideDeviation: strategy.downsideDeviation,
      maxDrawdown: strategy.maxDrawdown,
      calmar: strategy.cagr !== null && strategy.maxDrawdown > 0 ? strategy.cagr / strategy.maxDrawdown : null,
      exposure: equity.length ? exposureBars / equity.length : 0,
      turnover: averageEquity > 0 ? tradedNotional / averageEquity : null,
      annualTurnover: averageEquity > 0 && strategy.years >= MIN_ANNUALISE_DAYS / DAYS_PER_YEAR ? tradedNotional / averageEquity / strategy.years : null,
      spanDays: strategy.spanDays,
      dailyObservations: strategy.returns.length,
      ...tail,
      ...stats,
    },
    benchmark: bench ? { label: benchmarkLabel, totalReturn: bench.totalReturn, cagr: bench.cagr, volatility: bench.volatility, sharpe: bench.sharpe, maxDrawdown: bench.maxDrawdown, excessReturn: strategy.totalReturn - bench.totalReturn, ...relative } : null,
    drawdown: drawdownSeries(equity, 'equity', initial),
    benchmarkDrawdown: benchmarkPoints.length ? drawdownSeries(benchmarkPoints.map(point => ({ time: point.time, equity: point.value })), 'equity', initial) : [],
    drawdownPeriods: drawdownPeriods(equity, 'equity', initial),
    maxDrawdownDurationDays: Math.max(0, ...drawdownPeriods(equity, 'equity', initial, 1000).map(period => period.durationDays)),
    monthly: monthlyReturns(strategy.daily, initial),
    rolling: rolling(strategy.daily, initial),
    rollingWinRate: rollingWinRate(trades),
    distributions: {
      tradeReturns: histogram(trades.map(trade => trade.return), 20),
      dailyReturns: histogram(strategy.returns, 30),
      holdingBars: histogram(trades.map(trade => trade.barsHeld), 12),
      tradePnl: histogram(trades.map(trade => trade.netPnl), 20),
    },
    bySide: bySide(trades),
    byWeekday: byWeekday(trades),
    byExitReason: Object.entries(trades.reduce((acc, trade) => { acc[trade.exitReason] = (acc[trade.exitReason] || 0) + 1; return acc; }, {})).map(([key, count]) => ({ reason: key, count })),
    correlations,
    riskOfRuin: ruin ? { ...ruin.riskOfRuin, riskPerTrade } : null,
    insufficient,
    dailyReturns: strategy.returns,
  };
}
