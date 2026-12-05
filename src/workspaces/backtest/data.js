// Historical data access for the backtesting terminal. Reuses the existing
// backend endpoints only — no new provider code:
//   1D / 1W / 1M → /api/research/history (adjusted daily candles + provenance,
//                  decades of history); weeks and months are built from those
//                  daily bars by New York calendar week/month.
//   intraday     → /api/chart (provider window: Yahoo serves 1m for ~7 days,
//                  5m–30m for ~60 days, 1h for ~2 years).
// Nothing here generates prices. Failures surface as errors with the
// provider's own explanation.
import { BACKEND_UNREACHABLE, apiError, fetchMarketChart } from '../../charts/data.js';
import { nyDate } from '../../quant/time.js';

export const COVERAGE_NOTES = {
  '1m': 'Provider window ≈ last 5–7 sessions',
  '5m': 'Provider window ≈ last month',
  '15m': 'Provider window ≈ last month',
  '30m': 'Provider window ≈ last month',
  '1h': 'Provider window ≈ last 6 months',
  '4h': 'Built from 1h bars; ≈ last 2 years',
  '1D': 'Full listed history (adjusted daily bars)',
  '1W': 'Built from adjusted daily bars',
  '1M': 'Built from adjusted daily bars',
};
export const DAILY_FAMILY = new Set(['1D', '1W', '1M']);

const cache = new Map();

function isoWeekKey(date) {
  const [year, month, day] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekday = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(utc.getUTCFullYear(), 0, 1);
  return `${utc.getUTCFullYear()}-W${Math.ceil(((utc - yearStart) / 86400000 + 1) / 7)}`;
}

/** Aggregate daily candles into calendar weeks or months (New York dates). */
export function aggregateDaily(candles, interval) {
  if (interval === '1D') return candles;
  const keyOf = interval === '1W' ? candle => isoWeekKey(nyDate(candle.time)) : candle => nyDate(candle.time).slice(0, 7);
  const out = [];
  let key = null;
  for (const candle of candles) {
    const current = keyOf(candle);
    if (current !== key) { out.push({ ...candle }); key = current; continue; }
    const last = out[out.length - 1];
    last.high = Math.max(last.high, candle.high);
    last.low = Math.min(last.low, candle.low);
    last.close = candle.close;
    last.volume = (last.volume || 0) + (candle.volume || 0);
  }
  return out;
}

async function fetchDaily(symbol, start, end, signal) {
  const params = new URLSearchParams({ symbol, maxBars: '20000', includeCandles: 'true' });
  if (start) params.set('start', start);
  if (end) params.set('end', end);
  let response;
  try {
    response = await fetch(`/api/research/history?${params}`, { signal, cache: 'no-store' });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error(BACKEND_UNREACHABLE), { kind: 'backend' });
  }
  if (!response.ok) throw await apiError(response, `Historical data unavailable for ${symbol} (${response.status}).`);
  return response.json();
}

/**
 * Load candles for a symbol/interval/date range.
 * Returns { candles, meta } where meta describes provenance and freshness.
 */
export async function loadCandles({ symbol, interval, start, end }, signal) {
  const key = `${symbol}|${interval}|${start || ''}|${end || ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.value;
  let value;
  if (DAILY_FAMILY.has(interval)) {
    const payload = await fetchDaily(symbol, start, end, signal);
    const daily = payload.candles || [];
    const provenance = payload.provenance || {};
    value = {
      candles: aggregateDaily(daily, interval),
      meta: {
        symbol,
        interval,
        provider: provenance.provider || 'unknown',
        freshness: 'historical',
        adjusted: provenance.adjusted !== false,
        adjustment: provenance.adjustment || null,
        source: 'research history (daily)',
        aggregatedFrom: interval === '1D' ? null : '1D',
        contentHash: provenance.contentHash || null,
        fetchedAt: provenance.fetchedAt || null,
        gaps: provenance.gaps || null,
        warnings: payload.warnings || [],
        providerFailures: provenance.providerFailures || [],
        coverageNote: COVERAGE_NOTES[interval],
      },
    };
  } else {
    const candles = await fetchMarketChart(symbol, interval, signal);
    const meta = candles.providerMeta || {};
    const from = start ? Date.parse(`${start}T00:00:00Z`) / 1000 : -Infinity;
    const to = end ? Date.parse(`${end}T23:59:59Z`) / 1000 : Infinity;
    const windowed = candles.filter(candle => candle.time >= from && candle.time <= to);
    value = {
      candles: windowed.map(({ time, open, high, low, close, volume }) => ({ time, open, high, low, close, volume })),
      meta: {
        symbol,
        interval,
        provider: meta.provider || 'unknown',
        freshness: meta.freshness || (meta.delayed ? 'delayed' : 'unknown'),
        adjusted: false,
        adjustment: 'Intraday bars are not dividend-adjusted.',
        source: 'chart (provider window)',
        aggregatedFrom: meta.aggregated ? meta.sourceInterval : null,
        stale: Boolean(meta.stale),
        fetchedAt: meta.fetchedAt || null,
        providerWindow: candles.length ? [candles[0].time, candles.at(-1).time] : null,
        clipped: windowed.length < candles.length,
        warnings: [],
        providerFailures: meta.failures || [],
        coverageNote: COVERAGE_NOTES[interval],
      },
    };
    if (start && candles.length && candles[0].time > from) {
      value.meta.warnings.push(`The provider only returns ${interval} candles from ${new Date(candles[0].time * 1000).toISOString().slice(0, 10)}; earlier dates in your range are not available at this timeframe.`);
    }
  }
  if (!value.candles.length) {
    const window = value.meta.providerWindow;
    const hint = window ? ` The provider has ${interval} candles from ${new Date(window[0] * 1000).toISOString().slice(0, 10)} to ${new Date(window[1] * 1000).toISOString().slice(0, 10)}; clear or move the dates.` : '';
    throw Object.assign(new Error(`No ${interval} candles for ${symbol} in the selected range.${hint}`), { kind: 'empty' });
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

export async function loadQuote(symbol, signal) {
  const response = await fetch(`/api/summary?symbol=${encodeURIComponent(symbol)}`, { signal, cache: 'no-store' });
  if (!response.ok) throw await apiError(response, 'Quote unavailable');
  const body = await response.json();
  return { summary: body.result || body, meta: body.providerMeta || {} };
}

export async function searchSymbols(query, signal) {
  const response = await fetch(`/api/symbols?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) return [];
  const body = await response.json().catch(() => null);
  return Array.isArray(body) ? body : body?.symbols || body?.result || [];
}
