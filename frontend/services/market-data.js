import { aggregateCandles } from '#lib/chart-math.js';

export const BACKEND_UNREACHABLE = 'The StocksAI market-data API is not reachable from this site. Running locally: start it with `npm run backend` (FastAPI on port 4185). Hosted: the Python API must be deployed with the site (see docs/deployment/DEPLOYMENT.md).';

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
  // Last provider update wins. Never sum the same bar's volume twice.
  const ordered = [...new Map(candles.filter(c=>c.high>=Math.max(c.open,c.close) &&
    c.low<=Math.min(c.open,c.close)).map(c=>[c.time,c])).values()].sort((a,b)=>a.time-b.time);
  return Object.assign(aggregateCandles(ordered, interval), { providerMeta: data.providerMeta || null });
}

// Latest quote summary for a symbol. Returns { summary, meta } where meta is the
// backend's providerMeta (provider, delayed, stale, cached).
export async function fetchSummary(symbol, signal) {
  let response;
  try {
    response = await fetch(`/api/summary?symbol=${encodeURIComponent(symbol)}`, { signal, cache: 'no-store' });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error(BACKEND_UNREACHABLE), { kind: 'backend' });
  }
  if (!response.ok) throw await apiError(response, 'Quote unavailable');
  const body = await response.json();
  return { summary: body.result || body, meta: body.providerMeta || {} };
}

// Ticker search for suggestion lists. Suggestions are optional, so a failed
// lookup resolves to an empty list; only an abort rejects.
export async function searchSymbols(query, signal) {
  let response;
  try {
    response = await fetch(`/api/symbols?q=${encodeURIComponent(query)}`, { signal, cache: 'no-store' });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return [];
  }
  if (!response.ok) return [];
  const body = await response.json().catch(() => null);
  return Array.isArray(body) ? body : body?.symbols || body?.result || [];
}
