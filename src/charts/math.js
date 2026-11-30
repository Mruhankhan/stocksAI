export const intervalSeconds = { '1m': 60, '5m': 300, '10m': 600, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1D': 86400, '1W': 604800, '1M': 2592000 };

export function calculateEma(candles, length) {
  const k = 2 / (length + 1);
  let ema;
  return candles.map(candle => {
    ema = ema === undefined ? candle.close : candle.close * k + ema * (1 - k);
    return { time: candle.time, value: ema };
  });
}

export function calculateVwap(candles) {
  let priceVolume = 0;
  let volume = 0;
  let session;
  return candles.map(candle => {
    const date = new Date(candle.time * 1000).toDateString();
    if (session !== date) {
      priceVolume = 0;
      volume = 0;
      session = date;
    }
    const candleVolume = candle.volume || 1;
    priceVolume += ((candle.high + candle.low + candle.close) / 3) * candleVolume;
    volume += candleVolume;
    return { time: candle.time, value: priceVolume / volume };
  });
}

export function aggregateCandles(candles, interval) {
  const size = intervalSeconds[interval];
  if (!size || interval === '1m') return candles;
  const groups = new Map();
  for (const candle of candles) {
    const time = Math.floor(candle.time / size) * size;
    const current = groups.get(time);
    if (!current) {
      groups.set(time, { ...candle, time });
    } else {
      current.high = Math.max(current.high, candle.high);
      current.low = Math.min(current.low, candle.low);
      current.close = candle.close;
      current.volume = (current.volume || 0) + (candle.volume || 0);
    }
  }
  return [...groups.values()].sort((a, b) => a.time - b.time);
}

export function technicalSnapshot(candles) {
  if (candles.length < 5) return null;
  const last = candles.at(-1);
  const recent = candles.slice(-30);
  const ema9 = calculateEma(candles, 9).at(-1).value;
  const ema21 = calculateEma(candles, 21).at(-1).value;
  const vwap = calculateVwap(candles).at(-1).value;
  const high = Math.max(...recent.map(candle => candle.high));
  const low = Math.min(...recent.map(candle => candle.low));
  const averageVolume = recent.slice(0, -1).reduce((sum, candle) => sum + (candle.volume || 0), 0) / Math.max(1, recent.length - 1);
  const trend = ema9 > ema21 ? 'Short-term momentum is positive' : ema9 < ema21 ? 'Short-term momentum is negative' : 'Momentum is balanced';
  return {
    price: last.close,
    ema9,
    ema21,
    vwap,
    high,
    low,
    volumeRatio: averageVolume ? (last.volume || 0) / averageVolume : null,
    structure: last.close >= high * 0.997 ? 'Testing the recent range high' : last.close <= low * 1.003 ? 'Testing the recent range low' : 'Trading inside the recent range',
    trend,
    vwapPosition: last.close >= vwap ? 'Price is above session VWAP' : 'Price is below session VWAP',
  };
}

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
