// Parameter optimisation with honest validation.
//
// The optimiser NEVER reports the in-sample winner as the answer by itself:
//  * Train/test: candles are split chronologically. Parameters are ranked on
//    the training window only; the chosen set is then run once on the unseen
//    test window. Indicators are causal, so the test window may use earlier
//    bars for warm-up without seeing anything after its own bar.
//  * Walk-forward: repeated train → test folds; only test-window results are
//    stitched into the out-of-sample record.
//  * Overfitting diagnostics: IS→OOS degradation, Spearman rank correlation
//    of IS vs OOS scores across all trials, edge-of-grid optimum, neighbour
//    stability, and the Sharpe ratio expected from luck alone given the
//    number of trials (expected maximum of N standard normals).
import { runStrategyBacktest } from './backtest.js';
import { cloneStrategy, INDICATORS, OPERATORS, operandLabel, validateStrategy, warmupBars } from './strategy.js';
import { dailySeries, returnsFrom } from './analytics.js';
import { DAYS_PER_YEAR, SECONDS_PER_DAY } from './time.js';

export const OBJECTIVES = {
  sharpe: { label: 'Sharpe ratio', higherIsBetter: true },
  totalReturn: { label: 'Total return', higherIsBetter: true },
  profitFactor: { label: 'Profit factor', higherIsBetter: true },
  calmarLike: { label: 'Return / max drawdown', higherIsBetter: true },
};

export const MAX_TRIALS = 1500;
const RULE_NAMES = { longEntry: 'Long entry', longExit: 'Long exit', shortEntry: 'Short entry', shortExit: 'Short exit' };

const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function set(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((node, key) => node[key], object)[last] = value;
}

/** Numeric parameters a user can sweep, with sensible default ranges. */
export function tunableParams(strategy) {
  const out = [];
  const sides = strategy.direction === 'both' ? ['long', 'short'] : [strategy.direction];
  for (const side of sides) {
    for (const kind of ['Entry', 'Exit']) {
      const key = `${side}${kind}`;
      strategy.rules[key]?.conditions?.forEach((condition, index) => {
        ['left', 'right'].forEach(hand => {
          const operand = condition[hand];
          const path = `rules.${key}.conditions.${index}.${hand}`;
          if (operand?.type === 'value') {
            const value = operand.value;
            const step = Math.abs(value) >= 20 ? 5 : Math.abs(value) >= 2 ? 1 : 0.1;
            out.push({ path: `${path}.value`, label: `${RULE_NAMES[key]} #${index + 1} ${OPERATORS[condition.op]?.symbol || ''} value`, current: value, min: value - 4 * step, max: value + 4 * step, step });
          } else if (operand?.type === 'indicator') {
            for (const param of INDICATORS[operand.name]?.params || []) {
              if (param.options) continue;
              const current = operand[param.key];
              const step = param.step || Math.max(1, Math.round(current / 5));
              out.push({ path: `${path}.${param.key}`, label: `${RULE_NAMES[key]} #${index + 1} ${operandLabel(operand)} · ${param.label.toLowerCase()}`, current, min: Math.max(param.min, current - 4 * step), max: Math.min(param.max, current + 4 * step), step, integer: !param.step });
            }
          }
        });
      });
    }
  }
  for (const [key, label] of [['stopLossPct', 'Stop-loss %'], ['takeProfitPct', 'Take-profit %'], ['trailingStopPct', 'Trailing stop %']]) {
    const current = strategy.risk[key];
    out.push({ path: `risk.${key}`, label, current, min: current ? Math.max(0.5, current / 2) : 1, max: current ? current * 2 : 6, step: current ? Math.max(0.5, current / 4) : 1 });
  }
  // De-duplicate identical paths (same indicator referenced twice keeps both paths but labels differ).
  return out;
}

export function rangeValues({ min, max, step, integer }) {
  const values = [];
  if (!(step > 0) || !(max >= min)) return values;
  for (let value = min; value <= max + step * 1e-9 && values.length < 200; value += step) values.push(integer ? Math.round(value) : Number(value.toFixed(6)));
  return [...new Set(values)];
}

/** Light metrics for ranking (the full analytics module runs only on the chosen result). */
export function quickMetrics(result) {
  const daily = dailySeries(result.equity);
  const returns = returnsFrom(daily, result.initialCapital);
  const final = result.finalEquity;
  let peak = result.initialCapital;
  let maxDrawdown = 0;
  for (const point of result.equity) { peak = Math.max(peak, point.equity); maxDrawdown = Math.max(maxDrawdown, 1 - point.equity / peak); }
  const mean = returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const deviation = returns.length > 1 ? Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1)) : 0;
  const wins = result.trades.filter(trade => trade.netPnl > 0).reduce((a, trade) => a + trade.netPnl, 0);
  const losses = -result.trades.filter(trade => trade.netPnl < 0).reduce((a, trade) => a + trade.netPnl, 0);
  const totalReturn = final / result.initialCapital - 1;
  return {
    totalReturn,
    sharpe: returns.length >= 10 && deviation > 0 ? mean / deviation * Math.sqrt(252) : null,
    maxDrawdown,
    trades: result.trades.length,
    winRate: result.trades.length ? result.trades.filter(trade => trade.netPnl > 0).length / result.trades.length : null,
    profitFactor: losses > 0 ? wins / losses : (wins > 0 ? 10 : null),
    calmarLike: maxDrawdown > 0 ? totalReturn / maxDrawdown : null,
    days: daily.length,
  };
}

function spearman(a, b) {
  const pairs = a.map((value, index) => [value, b[index]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pairs.length < 5) return null;
  const rank = values => {
    const order = values.map((value, index) => [value, index]).sort((x, y) => x[0] - y[0]);
    const ranks = new Array(values.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j += 1;
      for (let k = i; k <= j; k += 1) ranks[order[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return ranks;
  };
  const ra = rank(pairs.map(pair => pair[0]));
  const rb = rank(pairs.map(pair => pair[1]));
  const n = pairs.length;
  const ma = (n + 1) / 2;
  let num = 0; let da = 0; let db = 0;
  for (let i = 0; i < n; i += 1) { num += (ra[i] - ma) * (rb[i] - ma); da += (ra[i] - ma) ** 2; db += (rb[i] - ma) ** 2; }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : null;
}

// Acklam's rational approximation of the standard normal inverse CDF.
export function inverseNormal(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (p <= 0 || p >= 1) return NaN;
  if (p < low) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - low) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5; const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Expected best annualised Sharpe among N independent zero-edge trials (Bailey & López de Prado). */
export function expectedMaxSharpe(trials, years) {
  if (trials < 2 || !(years > 0)) return null;
  const gamma = 0.5772156649;
  const z = (1 - gamma) * inverseNormal(1 - 1 / trials) + gamma * inverseNormal(1 - 1 / (trials * Math.E));
  return z / Math.sqrt(years);
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 4294967296; };
}

export function buildTrials(params, { mode = 'grid', samples = 100, seed = 7 } = {}) {
  const lists = params.map(param => param.values);
  if (!lists.length || lists.some(list => !list.length)) return [];
  const total = lists.reduce((product, list) => product * list.length, 1);
  if (mode === 'grid') {
    if (total > MAX_TRIALS) throw new Error(`The grid has ${total.toLocaleString()} combinations; the limit is ${MAX_TRIALS}. Narrow the ranges or use random search.`);
    const out = [];
    const recurse = (index, current) => {
      if (index === lists.length) { out.push([...current]); return; }
      for (const value of lists[index]) { current.push(value); recurse(index + 1, current); current.pop(); }
    };
    recurse(0, []);
    return out;
  }
  const random = seeded(seed);
  const seen = new Set();
  const out = [];
  const target = Math.min(samples, total, MAX_TRIALS);
  let guard = 0;
  while (out.length < target && guard < target * 50) {
    guard += 1;
    const combo = lists.map(list => list[Math.floor(random() * list.length)]);
    const key = combo.join('|');
    if (!seen.has(key)) { seen.add(key); out.push(combo); }
  }
  return out;
}

function applyCombo(strategy, params, combo) {
  const copy = cloneStrategy(strategy);
  params.forEach((param, index) => set(copy, param.path, combo[index]));
  return copy;
}

function evaluate(candles, strategy, window, cache) {
  const result = runStrategyBacktest(candles, strategy, { tradeStart: window[0], tradeEnd: window[1], cache });
  return quickMetrics(result);
}

const score = (metrics, objective, minTrades) => (metrics.trades >= minTrades ? metrics[objective] ?? null : null);

/**
 * Train/test optimisation. Returns every trial with IS and OOS metrics, the
 * IS-selected parameters, and overfitting diagnostics.
 */
export function optimize({ candles, strategy, params, mode = 'grid', samples = 100, seed = 7, trainFraction = 0.7, objective = 'sharpe', minTrades = 5, onProgress }) {
  const trials = buildTrials(params, { mode, samples, seed });
  if (!trials.length) throw new Error('Choose at least one parameter with a valid range.');
  const warm = Math.min(candles.length - 3, warmupBars(strategy));
  const split = Math.floor(warm + (candles.length - warm) * trainFraction);
  if (split - warm < 30 || candles.length - split < 20) throw new Error('Not enough candles for a train/test split: load a longer history.');
  const train = [warm, split - 1];
  const test = [split, candles.length - 1];
  const cache = new Map();
  const rows = [];
  trials.forEach((combo, index) => {
    const candidate = applyCombo(strategy, params, combo);
    const { errors } = validateStrategy(candidate);
    if (errors.length) rows.push({ combo, invalid: errors[0] });
    else {
      const inSample = evaluate(candles, candidate, train, cache);
      const outSample = evaluate(candles, candidate, test, cache);
      rows.push({ combo, inSample, outSample, isScore: score(inSample, objective, minTrades), oosScore: score(outSample, objective, Math.max(1, Math.round(minTrades / 2))) });
    }
    onProgress?.((index + 1) / trials.length);
  });
  const valid = rows.filter(row => row.isScore !== null && row.isScore !== undefined);
  valid.sort((a, b) => b.isScore - a.isScore);
  const best = valid[0] || null;
  const trainYears = (candles[train[1]].time - candles[train[0]].time) / SECONDS_PER_DAY / DAYS_PER_YEAR;
  const diagnostics = diagnose({ rows, valid, best, params, objective, trainYears });
  return {
    objective,
    mode,
    trials: rows.length,
    evaluated: valid.length,
    params: params.map(({ path, label, values }) => ({ path, label, values })),
    split: { train: train.map(index => candles[index].time), test: test.map(index => candles[index].time), trainBars: train[1] - train[0] + 1, testBars: test[1] - test[0] + 1, trainFraction },
    rows,
    best: best ? { combo: best.combo, inSample: best.inSample, outSample: best.outSample, strategy: applyCombo(strategy, params, best.combo) } : null,
    heatmap: params.length === 2 ? heatmap(rows, params) : null,
    diagnostics,
  };
}

function heatmap(rows, params) {
  const [xs, ys] = params.map(param => param.values);
  const lookup = new Map(rows.map(row => [row.combo.join('|'), row]));
  const cell = (x, y, key) => lookup.get(`${x}|${y}`)?.[key] ?? null;
  return {
    xLabel: params[0].label,
    yLabel: params[1].label,
    xs,
    ys,
    inSample: ys.map(y => xs.map(x => cell(x, y, 'isScore'))),
    outSample: ys.map(y => xs.map(x => cell(x, y, 'oosScore'))),
  };
}

function diagnose({ rows, valid, best, params, objective, trainYears }) {
  const warnings = [];
  if (!best) return { warnings: ['No parameter set produced enough trades in the training window to be ranked.'], verdict: 'insufficient' };
  const rankCorrelation = spearman(valid.map(row => row.isScore), valid.map(row => row.oosScore));
  const degradation = best.oosScore !== null && best.isScore ? best.oosScore / best.isScore : null;
  if (best.oosScore === null) warnings.push('The selected parameters produced too few trades out of sample to score them.');
  else if (best.isScore > 0 && best.oosScore <= 0) warnings.push('Profitable in sample but not out of sample: the selection is very likely overfit.');
  else if (degradation !== null && degradation < 0.5) warnings.push(`Out-of-sample ${OBJECTIVES[objective].label.toLowerCase()} kept only ${(degradation * 100).toFixed(0)}% of its in-sample value.`);
  if (rankCorrelation !== null && rankCorrelation < 0.2) warnings.push(`In-sample ranking barely predicts out-of-sample ranking (Spearman ρ = ${rankCorrelation.toFixed(2)}): the "best" set is largely noise.`);
  const edges = params.filter((param, index) => param.values.length > 2 && (best.combo[index] === param.values[0] || best.combo[index] === param.values.at(-1)));
  if (edges.length) warnings.push(`The optimum sits on the edge of the range for ${edges.map(param => param.label).join(', ')}; the true optimum may lie outside it.`);
  // Neighbour stability: average IS score of grid neighbours (one step away in one parameter).
  const index = new Map(rows.map(row => [row.combo.join('|'), row]));
  const neighbours = [];
  params.forEach((param, p) => {
    const position = param.values.indexOf(best.combo[p]);
    [-1, 1].forEach(step => {
      const value = param.values[position + step];
      if (value === undefined) return;
      const combo = [...best.combo];
      combo[p] = value;
      const row = index.get(combo.join('|'));
      if (row?.isScore !== null && row?.isScore !== undefined) neighbours.push(row.isScore);
    });
  });
  const neighbourMean = neighbours.length ? neighbours.reduce((a, b) => a + b, 0) / neighbours.length : null;
  if (neighbourMean !== null && best.isScore > 0 && neighbourMean < best.isScore * 0.5) warnings.push('Neighbouring parameter values score far worse than the optimum: a narrow spike rather than a stable plateau.');
  const luck = objective === 'sharpe' ? expectedMaxSharpe(valid.length, trainYears) : null;
  if (luck !== null && best.isScore < luck) warnings.push(`The best in-sample Sharpe (${best.isScore.toFixed(2)}) is below the ${luck.toFixed(2)} expected from luck alone across ${valid.length} trials.`);
  const verdict = warnings.some(text => /overfit|noise|luck/.test(text)) ? 'likely-overfit' : warnings.length ? 'caution' : 'no-red-flags';
  return { warnings, rankCorrelation, degradation, neighbourMean, expectedMaxSharpeFromLuck: luck, verdict };
}

/** Rolling or anchored walk-forward: optimise on each train window, trade only the next test window. */
export function walkForward({ candles, strategy, params, folds = 5, trainFraction = 0.6, anchored = false, objective = 'sharpe', minTrades = 3, onProgress }) {
  const trials = buildTrials(params, { mode: 'grid' });
  if (trials.length * folds > MAX_TRIALS * 2) throw new Error('Too many combinations for walk-forward; narrow the ranges.');
  const warm = Math.min(candles.length - 3, warmupBars(strategy));
  const usable = candles.length - warm;
  const testLength = Math.floor(usable * (1 - trainFraction) / folds);
  const trainLength = usable - testLength * folds;
  if (testLength < 20 || trainLength < 40) throw new Error('Not enough candles for walk-forward with these settings: load more history or use fewer folds.');
  const cache = new Map();
  const results = [];
  let stitched = 1;
  const oosReturns = [];
  let done = 0;
  for (let fold = 0; fold < folds; fold += 1) {
    const testStart = warm + trainLength + fold * testLength;
    const testEnd = fold === folds - 1 ? candles.length - 1 : testStart + testLength - 1;
    const trainStart = anchored ? warm : warm + fold * testLength;
    const train = [trainStart, testStart - 1];
    let best = null;
    for (const combo of trials) {
      const candidate = applyCombo(strategy, params, combo);
      if (validateStrategy(candidate).errors.length) { done += 1; continue; }
      const metrics = evaluate(candles, candidate, train, cache);
      const value = score(metrics, objective, minTrades);
      if (value !== null && (!best || value > best.score)) best = { combo, score: value, metrics, candidate };
      done += 1;
      onProgress?.(done / (trials.length * folds));
    }
    if (!best) { results.push({ fold: fold + 1, train: train.map(i => candles[i].time), test: [candles[testStart].time, candles[testEnd].time], selected: null }); continue; }
    const testResult = runStrategyBacktest(candles, best.candidate, { tradeStart: testStart, tradeEnd: testEnd, cache });
    const testMetrics = quickMetrics(testResult);
    stitched *= 1 + testMetrics.totalReturn;
    oosReturns.push(...returnsFrom(dailySeries(testResult.equity), testResult.initialCapital));
    results.push({ fold: fold + 1, train: train.map(i => candles[i].time), test: [candles[testStart].time, candles[testEnd].time], selected: best.combo, inSample: best.metrics, outSample: testMetrics });
  }
  const scored = results.filter(row => row.outSample);
  const mean = oosReturns.length ? oosReturns.reduce((a, b) => a + b, 0) / oosReturns.length : null;
  const deviation = oosReturns.length > 1 ? Math.sqrt(oosReturns.reduce((a, b) => a + (b - mean) ** 2, 0) / (oosReturns.length - 1)) : null;
  const isMean = scored.length ? scored.reduce((a, row) => a + (row.inSample[objective] ?? 0), 0) / scored.length : null;
  const oosMean = scored.length ? scored.reduce((a, row) => a + (row.outSample[objective] ?? 0), 0) / scored.length : null;
  const positive = scored.filter(row => row.outSample.totalReturn > 0).length;
  const changes = scored.slice(1).filter((row, index) => row.selected.join('|') !== scored[index].selected.join('|')).length;
  const warnings = [];
  if (scored.length && positive / scored.length < 0.5) warnings.push(`Only ${positive} of ${scored.length} out-of-sample folds were profitable.`);
  if (isMean && oosMean !== null && isMean > 0 && oosMean / isMean < 0.5) warnings.push('Walk-forward efficiency below 50%: out-of-sample results are much weaker than in-sample.');
  if (scored.length > 2 && changes / (scored.length - 1) > 0.6) warnings.push('The selected parameters change in most folds: no stable optimum.');
  return {
    folds: results,
    anchored,
    objective,
    stitchedReturn: stitched - 1,
    oosSharpe: oosReturns.length >= 30 && deviation > 0 ? mean / deviation * Math.sqrt(252) : null,
    oosDailyReturns: oosReturns.length,
    efficiency: isMean && oosMean !== null && isMean !== 0 ? oosMean / isMean : null,
    positiveFolds: positive,
    evaluatedFolds: scored.length,
    parameterChanges: changes,
    warnings,
  };
}

export { get as getPath };
