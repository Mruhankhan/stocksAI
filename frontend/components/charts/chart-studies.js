import { calculateEma, calculateVwap } from '#lib/chart-math.js';
import { sma, rsi, atr, macd, bollinger } from '#lib/quant/indicators.js';

export const overlays = ['ema9', 'ema21', 'vwap', 'sma', 'bands'];
export const panes = ['volume', 'rsi', 'macd', 'atr', 'stochastic', 'obv'];
export const labels = {
  ema9: 'EMA', ema21: 'EMA', vwap: 'VWAP', sma: 'SMA', bands: 'Bollinger',
  volume: 'Volume', rsi: 'RSI', macd: 'MACD', atr: 'ATR', stochastic: 'Stochastic', obv: 'OBV',
};
export const periods = {
  ema9: [9], ema21: [21], sma: [20], bands: [20, 2], rsi: [14],
  macd: [12, 26, 9], atr: [14], stochastic: [14, 3],
};
export const defaults = {
  ema9: true, ema21: true, volume: true, rsi: true, macd: true,
  profile: false, vwap: false, bands: false, atr: false, sma: false, stochastic: false, obv: false,
};
export const themes = {
  Aureon: ['accent', 'copper'],
  Classic: ['positive', 'negative'],
  'Arctic Blue': ['ice', 'violet'],
  Monochrome: ['ink', 'muted'],
  'High contrast': ['accent-bright', 'ice'],
};

export function palette(style, theme, custom) {
  const token = key => style.getPropertyValue('--color-' + key).trim();
  const [up, down] = themes[theme] || themes.Aureon;
  const colors = {
    up: token(up), down: token(down), background: token('chart'), axis: token('ink-2'),
    grid: token('rule'), price: token('accent'), ema9: token('ice'), ema21: token('violet'),
    vwap: token('accent'), sma: token('positive'), bands: token('violet'), volume: token('accent'),
    rsi: token('accent'), macd: token('ice'), signal: token('accent'), rising: token('positive'),
    falling: token('copper'), atr: token('ice'), stochastic: token('violet'), obv: token('positive'),
    compare: token('positive'), crosshair: token('muted'), ink: token('ink'),
  };
  if (theme === 'High contrast') {
    colors.background = token('rail');
    colors.axis = token('ink');
    colors.grid = token('muted');
  }
  return { ...colors, ...custom };
}

export function preferences(raw = {}) {
  const record = key => Object.fromEntries(Object.entries(raw?.[key] || {}).filter(
    ([k, v]) => typeof v === 'string' && (key === 'colors' ? /^#[0-9a-f]{6}$/i.test(v) : ['solid', 'dash', 'dot'].includes(v))));
  const out = {
    theme: Object.hasOwn(themes, raw?.theme) ? raw.theme : 'Aureon',
    colors: record('colors'), styles: record('styles'), sizes: {}, periods: {},
    magnet: !!raw?.magnet, sessions: raw?.sessions !== false,
  };
  for (const [key, values] of Object.entries(periods)) {
    out.periods[key] = values.map((fallback, i) => {
      const n = raw?.periods?.[key]?.[i];
      return Number.isInteger(n) && n >= 1 && n <= 500 ? n : fallback;
    });
  }
  for (const key of panes) {
    const n = raw?.sizes?.[key];
    if (Number.isFinite(n)) out.sizes[key] = Math.min(.65, Math.max(.04, n));
  }
  return out;
}

// Keep terminal EMA seeding and VWAP sessions intact. The quant library uses
// a different EMA seed. All arrays include warm-up positions, including gaps.
export function studies(candles, flags, params, compare = []) {
  const close = candles.map(c => c.close);
  const data = { close };
  for (const key of ['ema9', 'ema21']) {
    if (flags[key]) data[key] = calculateEma(candles, params[key][0]).map(p => p.value);
  }
  if (flags.vwap) data.vwap = calculateVwap(candles).map(p => p.value);
  if (flags.sma) data.sma = sma(close, ...params.sma);
  if (flags.bands) {
    const { upper, middle, lower } = bollinger(close, ...params.bands);
    Object.assign(data, { upper, bands: middle, lower });
  }
  if (flags.volume) data.volume = candles.map(c => c.volume);
  if (flags.rsi) data.rsi = rsi(close, ...params.rsi);
  if (flags.macd) Object.assign(data, macd(close, ...params.macd));
  if (flags.atr) data.atr = atr(candles, ...params.atr);
  if (flags.stochastic) {
    const [period, smooth] = params.stochastic;
    data.stochastic = candles.map((c, i) => {
      if (i + 1 < period) return null;
      let high = c.high, low = c.low;
      for (let j = i + 1 - period; j < i; j++) {
        high = Math.max(high, candles[j].high);
        low = Math.min(low, candles[j].low);
      }
      return high === low ? null : 100 * (c.close - low) / (high - low);
    });
    data.smooth = sma(data.stochastic, smooth);
  }
  if (flags.obv) {
    let balance = 0;
    data.obv = candles.map((c, i) => {
      if (!Number.isFinite(c.volume)) return null;
      if (i) balance += Math.sign(c.close - close[i - 1]) * c.volume;
      return balance;
    });
  }
  if (compare.length) {
    const prices = new Map(compare.map(c => [c.time, c.close]));
    const paired = candles.filter(c => prices.has(c.time));
    if (paired.length > 2 && prices.get(paired[0].time)) {
      const factor = paired[0].close / prices.get(paired[0].time);
      data.compare = candles.map(c => prices.has(c.time) ? factor * prices.get(c.time) : null);
    }
  }
  return data;
}

// Preserve valid source objects and use the last provider revision for each bar.
export function orderedBars(bars) {
  let clean = true;
  const valid = bars.filter((c, i) => {
    const ok = c && [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) &&
      Number.isFinite(new Date(c.time*1000).getTime()) &&
      c.low<=Math.min(c.open,c.close) && c.high>=Math.max(c.open,c.close) &&
      (c.volume==null || (Number.isFinite(c.volume) && c.volume>=0));
    if (!ok || (i && c.time <= bars[i - 1]?.time)) clean = false;
    return ok;
  });
  if (clean) return bars;
  return [...new Map(valid.map(c => [c.time, c])).values()].sort((a, b) => a.time - b.time);
}

export function paneLayout(height, flags, sizes) {
  const visible = panes.filter(key => flags[key]);
  const min = Math.min(30, height * .55 / Math.max(1, visible.length));
  const layout = visible.map(key => ({
    key, height: Math.max(min, height * (sizes[key] ?? (key === 'volume' ? .125 : .155))),
  }));
  const total = layout.reduce((sum, p) => sum + p.height, 0);
  const budget = Math.min(total, height * .7);
  const minimum = min * layout.length;
  let top = height - budget;
  for (const p of layout) {
    p.top = top;
    p.height = min + (p.height - min) * (budget - minimum) / (total - minimum || 1);
    top += p.height;
  }
  return layout;
}
