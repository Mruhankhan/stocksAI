// Causal technical indicators. Every function returns an array aligned with
// its input where element i depends ONLY on inputs 0..i (no look-ahead);
// `null` marks the warm-up period before an indicator is defined.
// Conventions follow the standard definitions:
//   SMA  – arithmetic mean of the last n values
//   EMA  – alpha = 2/(n+1), seeded with the SMA of the first n values
//   RSI  – Wilder (1978): smoothing alpha = 1/n, seeded with simple averages
//   MACD – EMA(fast) − EMA(slow); signal = EMA(signal) of MACD; hist = MACD − signal
//   BB   – SMA(n) ± k · population standard deviation over the same window
//   ATR  – Wilder average of true range, seeded with the mean of the first n TRs
//   VWAP – cumulative Σ(typical price · volume)/Σ volume, reset each New York
//          trading day (on daily or coarser bars it equals the typical price)
import { nyDate } from './time.js';

const isNum = value => typeof value === 'number' && Number.isFinite(value);

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!(period >= 1)) return out;
  let sum = 0;
  let valid = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!isNum(value)) { sum = 0; valid = 0; continue; }
    sum += value;
    valid += 1;
    if (valid > period) sum -= values[index - period];
    if (valid >= period) out[index] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (!(period >= 1)) return out;
  const alpha = 2 / (period + 1);
  let previous = null;
  let seedSum = 0;
  let seedCount = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!isNum(value)) continue;
    if (previous === null) {
      seedSum += value;
      seedCount += 1;
      if (seedCount === period) { previous = seedSum / period; out[index] = previous; }
      continue;
    }
    previous = value * alpha + previous * (1 - alpha);
    out[index] = previous;
  }
  return out;
}

export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  let gain = 0;
  let loss = 0;
  let count = 0;
  let seeded = false;
  for (let index = 1; index < values.length; index += 1) {
    if (!isNum(values[index]) || !isNum(values[index - 1])) continue;
    const change = values[index] - values[index - 1];
    const up = Math.max(0, change);
    const down = Math.max(0, -change);
    if (!seeded) {
      gain += up;
      loss += down;
      count += 1;
      if (count === period) {
        gain /= period;
        loss /= period;
        seeded = true;
        out[index] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
      }
      continue;
    }
    gain = (gain * (period - 1) + up) / period;
    loss = (loss * (period - 1) + down) / period;
    out[index] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const fastLine = ema(values, fast);
  const slowLine = ema(values, slow);
  const line = values.map((_, index) => (fastLine[index] !== null && slowLine[index] !== null ? fastLine[index] - slowLine[index] : null));
  const signalLine = ema(line, signal);
  const histogram = line.map((value, index) => (value !== null && signalLine[index] !== null ? value - signalLine[index] : null));
  return { macd: line, signal: signalLine, histogram };
}

export function bollinger(values, period = 20, multiplier = 2) {
  const middle = sma(values, period);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  for (let index = period - 1; index < values.length; index += 1) {
    if (middle[index] === null) continue;
    let squares = 0;
    for (let offset = index - period + 1; offset <= index; offset += 1) squares += (values[offset] - middle[index]) ** 2;
    const deviation = Math.sqrt(squares / period);
    upper[index] = middle[index] + multiplier * deviation;
    lower[index] = middle[index] - multiplier * deviation;
  }
  return { upper, middle, lower };
}

export function trueRange(candles) {
  return candles.map((candle, index) => {
    if (index === 0) return candle.high - candle.low;
    const previousClose = candles[index - 1].close;
    return Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
  });
}

export function atr(candles, period = 14) {
  const ranges = trueRange(candles);
  const out = new Array(candles.length).fill(null);
  let value = null;
  let sum = 0;
  for (let index = 0; index < ranges.length; index += 1) {
    if (value === null) {
      sum += ranges[index];
      if (index === period - 1) { value = sum / period; out[index] = value; }
      continue;
    }
    value = (value * (period - 1) + ranges[index]) / period;
    out[index] = value;
  }
  return out;
}

export function vwap(candles) {
  const out = new Array(candles.length).fill(null);
  let session = null;
  let priceVolume = 0;
  let volume = 0;
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    const day = nyDate(candle.time);
    if (day !== session) { session = day; priceVolume = 0; volume = 0; }
    const typical = (candle.high + candle.low + candle.close) / 3;
    const barVolume = isNum(candle.volume) && candle.volume > 0 ? candle.volume : 0;
    priceVolume += typical * barVolume;
    volume += barVolume;
    // A session with no reported volume yet has no defined VWAP.
    out[index] = volume > 0 ? priceVolume / volume : null;
  }
  return out;
}

export const priceField = (candles, field) => candles.map(candle => {
  if (field === 'hl2') return (candle.high + candle.low) / 2;
  if (field === 'hlc3') return (candle.high + candle.low + candle.close) / 3;
  return candle[field] ?? null;
});
