import { aggregateCandles, intervalSeconds, seededRandom } from './math.js';

export const BACKEND_UNREACHABLE = 'The StocksAI market-data API is not reachable from this site. Running locally: start it with `npm run backend` (FastAPI on port 4185). Hosted: the Python API must be deployed with the site (see docs/DEPLOYMENT.md).';

// Turns a failed /api response into an Error with a readable message and a
// `kind`: 'backend' when the dev proxy answered because the backend is down
// (Vite replies 502/504 without a JSON body), 'not_found' for unknown tickers,
// 'unsupported' for intervals no provider serves, else 'provider'.
export async function apiError(response, fallback) {
  const body = await response.json().catch(() => null);
  const detail = body?.detail || body?.error?.message;
  // The StocksAI API always explains its errors in JSON. A bare 404/405 or a
  // 5xx without a body comes from the dev proxy or a static host (e.g. a
  // frontend-only deployment), i.e. the API itself is missing or down.
  if (!detail && [404, 405, 500, 502, 503, 504].includes(response.status)) {
    return Object.assign(new Error(BACKEND_UNREACHABLE), { kind: 'backend', status: response.status });
  }
  const kind = response.status === 404 ? 'not_found' : response.status === 422 ? 'unsupported' : 'provider';
  return Object.assign(new Error(detail || fallback), { kind, status: response.status });
}

// Fetches normalized OHLCV candles from the unified market-data engine.
// The envelope carries providerMeta: { provider, status, cached, stale, delayed,
// attempts } so the UI can label exactly what it is showing. There is no
// synthetic-price fallback here: if every provider fails the caller receives
// the thrown error and shows an explicit error + retry state.
export async function fetchMarketChart(symbol, interval, signal) {
  let response;
  try {
    response = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}`, { cache: 'no-store', signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error(BACKEND_UNREACHABLE), { kind: 'backend' });
  }
  if (!response.ok) throw await apiError(response, `Market data unavailable (${response.status})`);
  const data = await response.json();
  const result = data?.chart?.result?.[0];
  if (!result) throw new Error(`No chart data found for ${symbol}.`);
  const quote = result.indicators?.quote?.[0] || {};
  const candles = (result.timestamp || []).map((time, index) => ({
    time,
    open: quote.open?.[index],
    high: quote.high?.[index],
    low: quote.low?.[index],
    close: quote.close?.[index],
    volume: quote.volume?.[index] || 0,
  })).filter(candle => ['time', 'open', 'high', 'low', 'close'].every(key => Number.isFinite(candle[key])));
  return Object.assign(aggregateCandles(candles, interval), { providerMeta: data.providerMeta || null });
}

// Deterministic demo candles used ONLY by the homepage Market Lab, where every
// view explicitly labels them as illustrative. Never used by the terminal.
export function createIllustrativeCandles(symbol = 'NVDA', interval = '15m', count = 96) {
  const random = seededRandom([...`${symbol}:${interval}`].reduce((sum, letter) => sum + letter.charCodeAt(0), 0));
  const size = intervalSeconds[interval] || 900;
  const end = Math.floor(Date.UTC(2026, 10, 27, 21) / size) * size;
  const candles = [];
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    const direction = Math.sin(index / 12) * 0.5 + (random() - 0.43) * 3;
    const open = price;
    const close = Math.max(20, open + direction);
    const high = Math.max(open, close) + random() * 1.6;
    const low = Math.min(open, close) - random() * 1.4;
    candles.push({
      time: end - (count - 1 - index) * size,
      open,
      high,
      low,
      close,
      volume: Math.round(300000 + random() * 900000 + Math.abs(direction) * 180000),
    });
    price = close;
  }
  return candles;
}
