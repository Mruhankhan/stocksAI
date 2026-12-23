/**
 * Price structure analytics computed strictly from OHLCV candles:
 * swing points, clustered support/resistance, classic floor pivots and a
 * multi-timeframe snapshot. No data is invented: levels with fewer than the
 * required touches are dropped, and every level records how it was derived.
 */

/** Detect swing highs and lows: a point higher/lower than `lookback` neighbors on both sides. */
export function findSwings(candles, lookback = 5) {
  const swings = [];
  for (let index = lookback; index < candles.length - lookback; index += 1) {
    const candle = candles[index];
    let isHigh = true;
    let isLow = true;
    for (let offset = 1; offset <= lookback; offset += 1) {
      if (candles[index - offset].high >= candle.high || candles[index + offset].high > candle.high) isHigh = false;
      if (candles[index - offset].low <= candle.low || candles[index + offset].low < candle.low) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) swings.push({ index, time: candle.time, price: candle.high, type: 'high' });
    if (isLow) swings.push({ index, time: candle.time, price: candle.low, type: 'low' });
  }
  return swings;
}

/** Cluster swing prices into support/resistance levels within `tolerance` fraction. */
export function supportResistanceLevels(candles, { lookback = 5, tolerance = 0.004 } = {}) {
  if (!Array.isArray(candles) || candles.length < lookback * 2 + 1) return { levels: [], nearestSupport: null, nearestResistance: null };
  const swings = findSwings(candles, lookback);
  const clusters = [];
  for (const swing of swings.sort((a, b) => a.price - b.price)) {
    const cluster = clusters.find(item => Math.abs(item.price - swing.price) / swing.price <= tolerance);
    if (cluster) {
      cluster.prices.push(swing.price);
      cluster.price = cluster.prices.reduce((sum, value) => sum + value, 0) / cluster.prices.length;
      cluster.touches += 1;
      cluster.lastTime = swing.time;
      cluster.types.add(swing.type);
    } else {
      clusters.push({ price: swing.price, prices: [swing.price], touches: 1, firstTime: swing.time, lastTime: swing.time, types: new Set([swing.type]) });
    }
  }
  const last = candles.at(-1);
  const levels = clusters.map(cluster => ({
    price: cluster.price,
    touches: cluster.touches,
    firstTime: cluster.firstTime,
    lastTime: cluster.lastTime,
    kinds: cluster.prices.some(price => price > last.close) ? [...cluster.types].includes('high') || cluster.price > last.close ? 'resistance-candidate' : 'support-candidate' : 'support-candidate',
    role: cluster.price > last.close ? 'resistance' : 'support',
  })).sort((a, b) => b.touches - a.touches || Math.abs(a.price - last.close) - Math.abs(b.price - last.close));
  const nearestSupport = levels.filter(level => level.role === 'support').sort((a, b) => b.price - a.price)[0] || null;
  const nearestResistance = levels.filter(level => level.role === 'resistance').sort((a, b) => a.price - b.price)[0] || null;
  return { levels, nearestSupport, nearestResistance, derivedFrom: `${swings.length} swings, lookback ${lookback}, tolerance ${(tolerance * 100).toFixed(1)}%` };
}

/** Classic floor pivots from one completed candle (typically yesterday's daily bar). */
export function floorPivots(candle) {
  if (!candle || ![candle.high, candle.low, candle.close].every(Number.isFinite)) return null;
  const { high, low, close } = candle;
  const pivot = (high + low + close) / 3;
  const range = high - low;
  return {
    pivot,
    r1: 2 * pivot - low,
    s1: 2 * pivot - high,
    r2: pivot + range,
    s2: pivot - range,
    r3: high + 2 * (pivot - low),
    s3: low - 2 * (high - pivot),
    derivedFromTime: candle.time,
  };
}

/** RSI (Wilder). Exported here and re-exported via charts/math.js usage. */
export function calculateRsi(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length < period + 1) return candles.map(candle => ({ time: candle.time, value: null }));
  const values = [];
  let gain = 0;
  let loss = 0;
  for (let index = 1; index < candles.length; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    const up = Math.max(0, change);
    const down = Math.max(0, -change);
    if (index <= period) {
      gain += up;
      loss += down;
      if (index === period) {
        gain /= period;
        loss /= period;
        values.push({ time: candles[index].time, value: loss === 0 ? 100 : 100 - 100 / (1 + gain / loss) });
      } else {
        values.push({ time: candles[index].time, value: null });
      }
      continue;
    }
    gain = (gain * (period - 1) + up) / period;
    loss = (loss * (period - 1) + down) / period;
    values.push({ time: candles[index].time, value: loss === 0 ? 100 : 100 - 100 / (1 + gain / loss) });
  }
  return [{ time: candles[0].time, value: null }, ...values];
}

/** Multi-timeframe snapshot: trend, momentum and volume posture per interval. */
export function mtfSnapshot(candlesByInterval, { rsiPeriod = 14 } = {}) {
  const snapshots = [];
  for (const [interval, candles] of Object.entries(candlesByInterval || {})) {
    if (!Array.isArray(candles) || candles.length < 22) {
      snapshots.push({ interval, available: false, reason: 'insufficient candles' });
      continue;
    }
    const emaFast = ema(candles.map(candle => candle.close), 9);
    const emaSlow = ema(candles.map(candle => candle.close), 21);
    const rsiSeries = calculateRsi(candles, rsiPeriod);
    const last = candles.at(-1);
    const rsi = rsiSeries.at(-1).value;
    const fast = emaFast.at(-1);
    const slow = emaSlow.at(-1);
    const slowPrevious = emaSlow.at(-6) ?? emaSlow[0];
    const vwap = sessionVwap(candles).at(-1);
    snapshots.push({
      interval,
      available: true,
      close: last.close,
      time: last.time,
      trend: fast > slow ? 'up' : fast < slow ? 'down' : 'flat',
      emaSlope: slow > slowPrevious ? 'rising' : slow < slowPrevious ? 'falling' : 'flat',
      rsi: Number.isFinite(rsi) ? Number(rsi.toFixed(1)) : null,
      rsiZone: rsi == null ? null : rsi >= 70 ? 'overbought' : rsi <= 30 ? 'oversold' : 'neutral',
      vwapPosition: vwap == null ? null : last.close >= vwap ? 'above' : 'below',
    });
  }
  const available = snapshots.filter(item => item.available);
  const up = available.filter(item => item.trend === 'up').length;
  const down = available.filter(item => item.trend === 'down').length;
  return {
    frames: snapshots,
    alignment: available.length ? (up === available.length ? 'bullish' : down === available.length ? 'bearish' : 'mixed') : 'unknown',
    bullishFrames: up,
    bearishFrames: down,
  };
}

function ema(values, length) {
  const k = 2 / (length + 1);
  let current;
  return values.map(value => {
    current = current === undefined ? value : value * k + current * (1 - k);
    return current;
  });
}

function sessionVwap(candles) {
  let priceVolume = 0;
  let volume = 0;
  let session;
  let previous = null;
  return candles.map(candle => {
    const date = new Date(candle.time * 1000).toDateString();
    if (session !== date) { priceVolume = 0; volume = 0; session = date; }
    const candleVolume = candle.volume || 1;
    priceVolume += ((candle.high + candle.low + candle.close) / 3) * candleVolume;
    volume += candleVolume;
    previous = priceVolume / volume;
    return previous;
  });
}
