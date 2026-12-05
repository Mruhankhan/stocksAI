// Strategy definition, validation and rule compilation.
//
// A strategy is plain JSON so it can be saved, hashed, diffed and re-run:
//   rules.longEntry / longExit / shortEntry / shortExit : RuleGroup
//   RuleGroup  = { logic: 'AND' | 'OR', conditions: Condition[] }
//   Condition  = { left: Operand, op: Operator, right: Operand }
//   Operand    = { type: 'indicator', name, ...params } | { type: 'value', value }
//
// Conditions are evaluated on CLOSED bars only: at bar i they read operand
// values at i (and i − 1 for crosses), never i + 1.
import { atr, bollinger, ema, macd, priceField, rsi, sma, vwap } from './indicators.js';

export const OPERATORS = {
  crossesAbove: { label: 'crosses above', symbol: '↗' },
  crossesBelow: { label: 'crosses below', symbol: '↘' },
  gt: { label: 'is above', symbol: '>' },
  lt: { label: 'is below', symbol: '<' },
  gte: { label: 'is at or above', symbol: '≥' },
  lte: { label: 'is at or below', symbol: '≤' },
};

// Indicator catalogue: parameters, defaults, bounds and the output lines.
export const INDICATORS = {
  price: { label: 'Price', params: [{ key: 'field', label: 'Field', options: ['close', 'open', 'high', 'low', 'hl2', 'hlc3'], default: 'close' }] },
  sma: { label: 'SMA', params: [{ key: 'period', label: 'Period', min: 1, max: 500, default: 50 }] },
  ema: { label: 'EMA', params: [{ key: 'period', label: 'Period', min: 1, max: 500, default: 21 }] },
  rsi: { label: 'RSI', params: [{ key: 'period', label: 'Period', min: 2, max: 200, default: 14 }] },
  macd: {
    label: 'MACD',
    params: [
      { key: 'fast', label: 'Fast', min: 1, max: 200, default: 12 },
      { key: 'slow', label: 'Slow', min: 2, max: 400, default: 26 },
      { key: 'signal', label: 'Signal', min: 1, max: 200, default: 9 },
      { key: 'line', label: 'Line', options: ['macd', 'signal', 'histogram'], default: 'macd' },
    ],
  },
  bb: {
    label: 'Bollinger',
    params: [
      { key: 'period', label: 'Period', min: 2, max: 500, default: 20 },
      { key: 'mult', label: 'Std dev', min: 0.1, max: 10, default: 2, step: 0.1 },
      { key: 'band', label: 'Band', options: ['upper', 'middle', 'lower'], default: 'lower' },
    ],
  },
  atr: { label: 'ATR', params: [{ key: 'period', label: 'Period', min: 1, max: 200, default: 14 }] },
  vwap: { label: 'VWAP', params: [] },
  volume: { label: 'Volume', params: [] },
  volumeSma: { label: 'Volume SMA', params: [{ key: 'period', label: 'Period', min: 1, max: 500, default: 20 }] },
};

export const INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];

const ind = (name, params = {}) => ({ type: 'indicator', name, ...params });
const value = number => ({ type: 'value', value: number });
const group = (logic, conditions) => ({ logic, conditions });

export function defaultStrategy(symbol = 'AAPL') {
  return {
    version: 1,
    name: 'EMA trend + RSI filter',
    symbol,
    interval: '1D',
    start: '2015-01-01',
    end: '',
    direction: 'long',
    capital: { initial: 100000 },
    sizing: { mode: 'riskPct', value: 1 },
    risk: { stopLossPct: 2, takeProfitPct: 4, trailingStopPct: 0, maxPositions: 1 },
    costs: { commissionBps: 1, commissionPerOrder: 0, slippageBps: 2, spreadBps: 2 },
    execution: { fill: 'nextOpen' },
    benchmark: 'SPY',
    rules: {
      longEntry: group('AND', [
        { left: ind('ema', { period: 9 }), op: 'crossesAbove', right: ind('ema', { period: 21 }) },
        { left: ind('rsi', { period: 14 }), op: 'gt', right: value(50) },
      ]),
      longExit: group('OR', [
        { left: ind('ema', { period: 9 }), op: 'crossesBelow', right: ind('ema', { period: 21 }) },
      ]),
      shortEntry: group('AND', [
        { left: ind('ema', { period: 9 }), op: 'crossesBelow', right: ind('ema', { period: 21 }) },
        { left: ind('rsi', { period: 14 }), op: 'lt', right: value(50) },
      ]),
      shortExit: group('OR', [
        { left: ind('ema', { period: 9 }), op: 'crossesAbove', right: ind('ema', { period: 21 }) },
      ]),
    },
  };
}

/** Editable starting points; none of them is a hard-coded limitation. */
export const PRESETS = {
  'ema-rsi': { label: 'EMA cross + RSI filter', build: symbol => defaultStrategy(symbol) },
  'ema-rsi-vwap': {
    label: 'EMA cross + RSI + VWAP (intraday)',
    build: symbol => {
      const strategy = defaultStrategy(symbol);
      strategy.name = 'EMA 9/21 + RSI > 50 + above VWAP';
      strategy.interval = '5m';
      strategy.start = '';
      strategy.rules.longEntry.conditions.push({ left: ind('price', { field: 'close' }), op: 'gt', right: ind('vwap') });
      strategy.rules.shortEntry.conditions.push({ left: ind('price', { field: 'close' }), op: 'lt', right: ind('vwap') });
      return strategy;
    },
  },
  'sma-trend': {
    label: 'Golden cross (SMA 50/200)',
    build: symbol => {
      const strategy = defaultStrategy(symbol);
      strategy.name = 'SMA 50/200 golden cross';
      strategy.start = '2000-01-01';
      strategy.sizing = { mode: 'equityPct', value: 95 };
      strategy.risk = { stopLossPct: 0, takeProfitPct: 0, trailingStopPct: 0, maxPositions: 1 };
      strategy.rules.longEntry = group('AND', [{ left: ind('sma', { period: 50 }), op: 'crossesAbove', right: ind('sma', { period: 200 }) }]);
      strategy.rules.longExit = group('OR', [{ left: ind('sma', { period: 50 }), op: 'crossesBelow', right: ind('sma', { period: 200 }) }]);
      return strategy;
    },
  },
  'rsi-reversion': {
    label: 'RSI mean reversion',
    build: symbol => {
      const strategy = defaultStrategy(symbol);
      strategy.name = 'RSI(2) mean reversion above SMA 200';
      strategy.sizing = { mode: 'equityPct', value: 50 };
      strategy.risk = { stopLossPct: 5, takeProfitPct: 0, trailingStopPct: 0, maxPositions: 1 };
      strategy.rules.longEntry = group('AND', [
        { left: ind('rsi', { period: 2 }), op: 'lt', right: value(10) },
        { left: ind('price', { field: 'close' }), op: 'gt', right: ind('sma', { period: 200 }) },
      ]);
      strategy.rules.longExit = group('OR', [{ left: ind('rsi', { period: 2 }), op: 'gt', right: value(70) }]);
      return strategy;
    },
  },
  'bb-macd': {
    label: 'Bollinger rebound + MACD',
    build: symbol => {
      const strategy = defaultStrategy(symbol);
      strategy.name = 'Lower-band rebound with MACD confirmation';
      strategy.risk = { stopLossPct: 3, takeProfitPct: 6, trailingStopPct: 0, maxPositions: 1 };
      strategy.rules.longEntry = group('AND', [
        { left: ind('price', { field: 'close' }), op: 'crossesAbove', right: ind('bb', { period: 20, mult: 2, band: 'lower' }) },
        { left: ind('macd', { fast: 12, slow: 26, signal: 9, line: 'histogram' }), op: 'gt', right: value(0) },
      ]);
      strategy.rules.longExit = group('OR', [{ left: ind('price', { field: 'close' }), op: 'gte', right: ind('bb', { period: 20, mult: 2, band: 'upper' }) }]);
      return strategy;
    },
  },
};

export function operandLabel(operand) {
  if (!operand) return '?';
  if (operand.type === 'value') return String(operand.value);
  const spec = INDICATORS[operand.name];
  if (!spec) return operand.name;
  switch (operand.name) {
    case 'price': return operand.field === 'close' || !operand.field ? 'Close' : operand.field.toUpperCase();
    case 'macd': return `MACD(${operand.fast},${operand.slow},${operand.signal}) ${operand.line}`;
    case 'bb': return `BB(${operand.period},${operand.mult}) ${operand.band}`;
    case 'vwap': return 'VWAP';
    case 'volume': return 'Volume';
    default: return `${spec.label} ${operand.period}`;
  }
}

export function conditionLabel(condition) {
  return `${operandLabel(condition.left)} ${OPERATORS[condition.op]?.label || condition.op} ${operandLabel(condition.right)}`;
}

function checkOperand(operand, path, errors) {
  if (!operand || typeof operand !== 'object') { errors.push(`${path}: missing operand.`); return; }
  if (operand.type === 'value') {
    if (typeof operand.value !== 'number' || !Number.isFinite(operand.value)) errors.push(`${path}: the value must be a number.`);
    return;
  }
  const spec = INDICATORS[operand.name];
  if (operand.type !== 'indicator' || !spec) { errors.push(`${path}: unknown indicator "${operand.name}".`); return; }
  for (const param of spec.params) {
    const current = operand[param.key];
    if (param.options) {
      if (!param.options.includes(current)) errors.push(`${path}: ${spec.label} ${param.label.toLowerCase()} must be one of ${param.options.join(', ')}.`);
    } else if (typeof current !== 'number' || !Number.isFinite(current) || current < param.min || current > param.max) {
      errors.push(`${path}: ${spec.label} ${param.label.toLowerCase()} must be between ${param.min} and ${param.max}.`);
    } else if (!param.step && !Number.isInteger(current)) {
      errors.push(`${path}: ${spec.label} ${param.label.toLowerCase()} must be a whole number.`);
    }
  }
  if (operand.name === 'macd' && operand.fast >= operand.slow) errors.push(`${path}: MACD fast period must be below the slow period.`);
}

const RULE_LABELS = { longEntry: 'Long entry', longExit: 'Long exit', shortEntry: 'Short entry', shortExit: 'Short exit' };

/** Returns { errors: string[], warnings: string[] }; errors block a run. */
export function validateStrategy(strategy) {
  const errors = [];
  const warnings = [];
  if (!strategy || typeof strategy !== 'object') return { errors: ['No strategy defined.'], warnings };
  if (!/^[A-Z0-9.^=-]{1,12}$/.test(String(strategy.symbol || ''))) errors.push('Enter a valid ticker symbol.');
  if (!INTERVALS.includes(strategy.interval)) errors.push(`Timeframe must be one of ${INTERVALS.join(', ')}.`);
  if (!['long', 'short', 'both'].includes(strategy.direction)) errors.push('Direction must be long, short or both.');
  const capital = strategy.capital?.initial;
  if (!(capital >= 100 && capital <= 1e10)) errors.push('Initial capital must be between $100 and $10B.');
  const sizing = strategy.sizing || {};
  if (sizing.mode === 'equityPct' && !(sizing.value > 0 && sizing.value <= 100)) errors.push('Position size must be between 0% and 100% of equity.');
  if (sizing.mode === 'riskPct' && !(sizing.value > 0 && sizing.value <= 10)) errors.push('Risk per trade must be between 0% and 10% of equity.');
  if (sizing.mode === 'fixedNotional' && !(sizing.value > 0)) errors.push('Fixed position size must be a positive dollar amount.');
  if (!['equityPct', 'riskPct', 'fixedNotional'].includes(sizing.mode)) errors.push('Choose a position-sizing mode.');
  const risk = strategy.risk || {};
  for (const [key, label, max] of [['stopLossPct', 'Stop-loss', 99], ['takeProfitPct', 'Take-profit', 1000], ['trailingStopPct', 'Trailing stop', 99]]) {
    if (!(risk[key] >= 0 && risk[key] <= max)) errors.push(`${label} must be between 0% and ${max}% (0 = off).`);
  }
  if (sizing.mode === 'riskPct' && !(risk.stopLossPct > 0)) errors.push('Risk-per-trade sizing needs a stop-loss: the stop distance defines the position size.');
  if (!(Number.isInteger(risk.maxPositions) && risk.maxPositions >= 1 && risk.maxPositions <= 20)) errors.push('Maximum concurrent positions must be a whole number from 1 to 20.');
  const costs = strategy.costs || {};
  for (const [key, label] of [['commissionBps', 'Commission'], ['slippageBps', 'Slippage'], ['spreadBps', 'Spread']]) {
    if (!(costs[key] >= 0 && costs[key] <= 1000)) errors.push(`${label} must be between 0 and 1000 bps.`);
  }
  if (!(costs.commissionPerOrder >= 0)) errors.push('Commission per order cannot be negative.');
  if (!['nextOpen', 'close'].includes(strategy.execution?.fill)) errors.push('Choose an execution assumption.');
  if (strategy.execution?.fill === 'close') warnings.push('Filling at the signal candle\'s close assumes you can trade at a price you only know once the candle has closed; next-open fills are more conservative.');
  if (strategy.start && strategy.end && strategy.start >= strategy.end) errors.push('The start date must be before the end date.');

  const sides = strategy.direction === 'both' ? ['long', 'short'] : [strategy.direction];
  for (const side of sides) {
    for (const kind of ['Entry', 'Exit']) {
      const key = `${side}${kind}`;
      const rule = strategy.rules?.[key];
      if (!rule || !Array.isArray(rule.conditions)) { errors.push(`${RULE_LABELS[key]}: missing rule group.`); continue; }
      if (!['AND', 'OR'].includes(rule.logic)) errors.push(`${RULE_LABELS[key]}: logic must be AND or OR.`);
      if (kind === 'Entry' && !rule.conditions.length) errors.push(`${RULE_LABELS[key]}: add at least one condition.`);
      rule.conditions.forEach((condition, index) => {
        const path = `${RULE_LABELS[key]} #${index + 1}`;
        if (!OPERATORS[condition.op]) errors.push(`${path}: unknown operator.`);
        checkOperand(condition.left, `${path} (left)`, errors);
        checkOperand(condition.right, `${path} (right)`, errors);
        if (condition.left?.type === 'value' && condition.right?.type === 'value') errors.push(`${path}: compare at least one indicator.`);
      });
      if (kind === 'Exit' && !rule.conditions.length && !(risk.stopLossPct > 0 || risk.takeProfitPct > 0 || risk.trailingStopPct > 0)) {
        warnings.push(`${RULE_LABELS[key]} has no conditions and no protective exit; positions only close at the end of the data.`);
      }
    }
  }
  const usesVwap = JSON.stringify(strategy.rules || {}).includes('"vwap"');
  if (usesVwap && ['1D', '1W', '1M'].includes(strategy.interval)) warnings.push('VWAP resets every trading day; on daily or coarser candles it equals the candle\'s typical price.');
  return { errors, warnings };
}

export function operandKey(operand) {
  if (operand.type === 'value') return `v:${operand.value}`;
  const spec = INDICATORS[operand.name];
  return `${operand.name}:${spec.params.map(param => operand[param.key]).join(',')}`;
}

/** Compute one operand's series over the candles (causal). */
export function operandSeries(candles, operand, cache = new Map()) {
  if (operand.type === 'value') return null;
  const key = operandKey(operand);
  if (cache.has(key)) return cache.get(key);
  const closes = cache.get('__closes') || candles.map(candle => candle.close);
  cache.set('__closes', closes);
  let series;
  switch (operand.name) {
    case 'price': series = priceField(candles, operand.field || 'close'); break;
    case 'sma': series = sma(closes, operand.period); break;
    case 'ema': series = ema(closes, operand.period); break;
    case 'rsi': series = rsi(closes, operand.period); break;
    case 'macd': series = macd(closes, operand.fast, operand.slow, operand.signal)[operand.line]; break;
    case 'bb': series = bollinger(closes, operand.period, operand.mult)[operand.band]; break;
    case 'atr': series = atr(candles, operand.period); break;
    case 'vwap': series = vwap(candles); break;
    case 'volume': series = candles.map(candle => candle.volume ?? null); break;
    case 'volumeSma': series = sma(candles.map(candle => candle.volume ?? null), operand.period); break;
    default: throw new Error(`Unknown indicator ${operand.name}`);
  }
  cache.set(key, series);
  return series;
}

const at = (series, operand, index) => (operand.type === 'value' ? operand.value : series?.[index] ?? null);

function compileCondition(candles, condition, cache) {
  const leftSeries = operandSeries(candles, condition.left, cache);
  const rightSeries = operandSeries(candles, condition.right, cache);
  return index => {
    const left = at(leftSeries, condition.left, index);
    const right = at(rightSeries, condition.right, index);
    if (left === null || right === null) return false;
    switch (condition.op) {
      case 'gt': return left > right;
      case 'lt': return left < right;
      case 'gte': return left >= right;
      case 'lte': return left <= right;
      case 'crossesAbove':
      case 'crossesBelow': {
        if (index < 1) return false;
        const previousLeft = at(leftSeries, condition.left, index - 1);
        const previousRight = at(rightSeries, condition.right, index - 1);
        if (previousLeft === null || previousRight === null) return false;
        return condition.op === 'crossesAbove'
          ? previousLeft <= previousRight && left > right
          : previousLeft >= previousRight && left < right;
      }
      default: return false;
    }
  };
}

/** Compile a rule group into index => boolean. An empty group never fires. */
export function compileGroup(candles, rule, cache = new Map()) {
  if (!rule || !rule.conditions?.length) return () => false;
  const tests = rule.conditions.map(condition => compileCondition(candles, condition, cache));
  return rule.logic === 'OR'
    ? index => tests.some(test => test(index))
    : index => tests.every(test => test(index));
}

/** Longest warm-up (bars) any operand in the strategy needs before it is defined. */
export function warmupBars(strategy) {
  let longest = 1;
  const visit = operand => {
    if (!operand || operand.type !== 'indicator') return;
    const periods = ['period', 'slow', 'fast'].map(key => operand[key]).filter(Number.isFinite);
    const extra = operand.name === 'macd' ? operand.signal : 0;
    longest = Math.max(longest, ...periods.map(period => period + extra), 1);
  };
  for (const rule of Object.values(strategy.rules || {})) rule?.conditions?.forEach(condition => { visit(condition.left); visit(condition.right); });
  return longest + 1;
}

/** Indicators referenced by the strategy, for chart overlays. */
export function strategyOverlays(strategy) {
  const seen = new Map();
  for (const rule of Object.values(strategy.rules || {})) {
    rule?.conditions?.forEach(condition => [condition.left, condition.right].forEach(operand => {
      if (operand?.type === 'indicator' && operand.name !== 'price' && operand.name !== 'volume') seen.set(operandKey(operand), operand);
    }));
  }
  return [...seen.values()];
}

export function cloneStrategy(strategy) {
  return JSON.parse(JSON.stringify(strategy));
}
