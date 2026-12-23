import '#styles/terminal.css';
import '#app/shell/shell.css';
import { renderTerminal } from './page.js';
import { mountShell } from '#app/shell/shell.js';
import { TerminalChart } from '#components/charts/TerminalChart.js';
import { BACKEND_UNREACHABLE, apiError, fetchMarketChart, fetchSummary, searchSymbols } from '#services/market-data.js';
import { intervalSeconds, technicalSnapshot } from '#lib/chart-math.js';
import { aggressionSummary, buildVolumeProfile, cumulativeDeltaSeries, estimateCandleDelta } from '#lib/analysis/orderflow.js';
import { calculateRsi, floorPivots, mtfSnapshot, supportResistanceLevels } from '#lib/analysis/levels.js';
import { AIAnalysis } from './ai-analysis.js';
import { loadDrawings, saveDrawings, loadAlerts, saveAlerts, loadWatchlistSymbols, saveWatchlistSymbols } from './storage.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const query = new URLSearchParams(location.search);
const normalize = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12);
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const price = value => Number.isFinite(Number(value)) ? currency.format(Number(value)) : '—';

document.querySelector('#app').innerHTML = renderTerminal();
mountShell({ workspace: 'terminal' });
const state = {
  symbol: normalize(query.get('symbol')) || 'AAPL',
  interval: intervalSeconds[query.get('interval')] ? query.get('interval') : '1m',
  fullCandles: [],
  candles: [],
  summary: null,
  request: null,
  loading: false,
  drawings: loadDrawings(),
  alerts: loadAlerts(),
  watchlist: new Map(),
  replay: false,
  replayPlaying: false,
  replayIndex: 0,
  replaySpeed: 700,
  compareSymbol: '',
  capabilities: {},
  watchlistSymbols: loadWatchlistSymbols(),
  mtfCache: null,
};
function makeFormatTime(interval) {
  const isIntraday = interval !== '1D' && interval !== '1W' && interval !== '1M';
  if (isIntraday) {
    return value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  if (interval === '1W') {
    return value => new Date(value * 1000).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric' });
  }
  return value => new Date(value * 1000).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric' });
}
const formatTime = makeFormatTime(state.interval);
const chart = new TerminalChart($('#price-chart'), $('#data-window'), {
  formatTime,
  onChange: state => {
    $('#chart-type-candle').classList.toggle('active', state.chartType === 'candle');
    $('#chart-type-line').classList.toggle('active', state.chartType === 'line');
    $('#chart-type-area').classList.toggle('active', state.chartType === 'area');
    $('#chart-type-bars').classList.toggle('active', state.chartType === 'bars');
    $('#scale-mode-linear').classList.toggle('active', state.scaleMode === 'linear');
    $('#scale-mode-log').classList.toggle('active', state.scaleMode === 'log');
    $('#scale-mode-percentage').classList.toggle('active', state.scaleMode === 'percentage');
    syncChart2();
  },
});
// Second chart panel for multi-chart layout (shared data, independent view).
const chart2 = new TerminalChart($('#price-chart-2'), $('#data-window'), {
  formatTime,
  spacing: 7,
});
let layoutDual = false;
function syncChart2() {
  if (!layoutDual) { $('#price-chart-2').hidden = true; return; }
  $('#price-chart-2').hidden = false;
  chart2.candles = chart.candles;
  chart2.compare = chart.compare;
  chart2.compareSymbol = chart.compareSymbol;
  chart2.drawings = chart.drawings;
  chart2.indicators = chart.indicators;
  chart2.showLevels = chart.showLevels;
  chart2.chartType = chart.chartType;
  chart2.scaleMode = chart.scaleMode;
  chart2.padding = chart.padding;
  chart2.spacing = chart.spacing;
  chart2.firstIndex = chart.firstIndex;
  chart2.followLive = chart.followLive;
  chart2.render();
}
const ai = new AIAnalysis($('#ai-analysis'), () => ({ symbol: state.symbol, interval: state.interval, candles: state.candles }));
let refreshTimer;
let countdownTimer;
let replayTimer;
let searchTimer;
let watchlistTimer;

function status(message) { $('#status').textContent = message; }
function drawingKey() { return `${state.symbol}:${state.interval}`; }
function syncDrawings() {
  chart.drawings = state.drawings.filter(item => item.key === drawingKey());
  chart.render();
}
function syncIndicators() {
  chart.indicators = {
    ema9: $('#ema9-toggle').checked,
    ema21: $('#ema21-toggle').checked,
    vwap: $('#vwap-toggle').checked,
    volume: $('#volume-toggle').checked,
    profile: $('#profile-toggle').checked,
  };
  chart.render();
}
function setLoading(value) {
  state.loading = value;
  $('#chart-loading').hidden = !value;
}
function chartError(message, kind = 'provider') {
  $('#chart-error-message').textContent = message;
  $('#chart-error').hidden = false;
  status(message);
  // An unknown ticker is a user error, not a dead feed: keep the badge of the
  // last good load. Anything else means no data is flowing right now.
  if (kind !== 'not_found' && kind !== 'unsupported' && !state.fullCandles.length) {
    setDataBadge({ offline: true, provider: kind === 'backend' ? 'backend' : 'providers' });
  }
}
function clearError() { $('#chart-error').hidden = true; }

function marketSession(summary = state.summary) {
  const value = String(summary?.market_state || summary?.marketState || '').toUpperCase();
  if (value === 'REGULAR') return { key: 'regular', label: 'Regular session', live: true };
  if (value.includes('PRE')) return { key: 'pre', label: 'Pre-market', live: false };
  if (value.includes('POST')) return { key: 'post', label: 'After hours', live: false };
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date());
  const get = type => parts.find(part => part.type === type)?.value;
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  if (['Sat', 'Sun'].includes(get('weekday'))) return { key: 'closed', label: 'Market closed', live: false };
  if (minutes >= 240 && minutes < 570) return { key: 'pre', label: 'Pre-market', live: false };
  if (minutes >= 570 && minutes < 960) return { key: 'regular', label: 'Regular session', live: true };
  if (minutes >= 960 && minutes < 1200) return { key: 'post', label: 'After hours', live: false };
  return { key: 'closed', label: 'Market closed', live: false };
}
function summaryPrice(summary) {
  return Number(summary?.regular_market_price ?? summary?.current_price ?? summary?.close ?? state.candles.at(-1)?.close);
}
function renderSummary(summary, meta = {}) {
  state.summary = summary;
  const last = state.fullCandles.at(-1);
  const current = summaryPrice(summary);
  const previous = Number(summary.regular_market_previous_close ?? summary.previous_close ?? state.fullCandles.at(-2)?.close ?? current);
  const change = current - previous;
  const percentage = previous ? change / previous * 100 : 0;
  $('#quote-symbol').textContent = state.symbol;
  $('#quote-name').textContent = summary.display_name || summary.short_name || summary.long_name || state.symbol;
  $('#exchange').textContent = summary.full_exchange_name || summary.exchange || 'US';
  $('#quote-price').textContent = price(current);
  $('#ohlc-change').textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)} (${percentage >= 0 ? '+' : ''}${percentage.toFixed(2)}%)`;
  $('#ohlc-change').className = change >= 0 ? 'positive' : 'negative';
  $('#quote-price').className = change >= 0 ? 'positive' : 'negative';
  $('#ohlc-open').textContent = price(summary.regular_market_open ?? summary.open ?? last?.open);
  $('#ohlc-high').textContent = price(summary.regular_market_day_high ?? summary.day_high ?? last?.high);
  $('#ohlc-low').textContent = price(summary.regular_market_day_low ?? summary.day_low ?? last?.low);
  $('#ohlc-close').textContent = price(current);
  $('#volume-value').textContent = Number.isFinite(Number(summary.regular_market_volume ?? summary.volume)) ? compact.format(Number(summary.regular_market_volume ?? summary.volume)) : compact.format(last?.volume || 0);
  $('#market-state').textContent = marketSession().label;
  setDataBadge(meta);
  $('#quote-range').textContent = state.interval;
  updateCountdown();
  renderWatchlistItem(state.symbol, { ...summary, current_price: current, previous_close: previous, display_name: $('#quote-name').textContent });
}

// Feed badge. `LIVE` is only shown for an explicit real-time source
// (`realtime === true` or freshness 'live'); anything unknown is DELAYED.
function setDataBadge(meta = {}) {
  const badge = $('#data-provider');
  if (!badge) return;
  const provider = meta.provider || meta.feed || 'engine';
  const stale = meta.stale === true || meta.freshness === 'stale';
  const live = !stale && (meta.realtime === true || meta.freshness === 'live') && meta.delayed !== true;
  const delayed = !live;
  badge.classList.remove('feed-live', 'feed-delayed', 'feed-stale', 'feed-offline');
  if (meta.offline) {
    badge.textContent = `UNAVAILABLE · ${provider}`;
    badge.classList.add('feed-offline');
  } else if (stale) {
    badge.textContent = `STALE · ${provider}`;
    badge.classList.add('feed-stale');
  } else if (delayed) {
    badge.textContent = `${meta.freshness === 'end-of-day' ? 'END-OF-DAY' : 'DELAYED'} · ${provider}`;
    badge.classList.add('feed-delayed');
  } else {
    badge.textContent = `LIVE · ${provider}`;
    badge.classList.add('feed-live');
  }
  badge.setAttribute('aria-label', `Market data source: ${badge.textContent}`);
}
function summaryFromCandles() {
  const last = state.fullCandles.at(-1);
  return {
    symbol: state.symbol,
    display_name: state.symbol,
    current_price: last?.close,
    previous_close: state.fullCandles.at(-2)?.close || last?.open,
    open: last?.open,
    day_high: last?.high,
    day_low: last?.low,
    volume: last?.volume,
    full_exchange_name: 'Chart fallback',
  };
}
function updateCountdown() {
  if (state.replay) {
    $('#candle-label').textContent = 'Historical replay';
    $('#candle-timer').textContent = `${state.replayIndex} / ${state.fullCandles.length}`;
    return;
  }
  if (!marketSession().live) {
    $('#candle-label').textContent = 'Session';
    $('#candle-timer').textContent = marketSession().label;
    return;
  }
  const seconds = intervalSeconds[state.interval] || 60;
  const remaining = seconds - Math.floor(Date.now() / 1000) % seconds;
  $('#candle-label').textContent = 'Next candle';
  $('#candle-timer').textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
}

async function loadSymbol(symbol, { silent = false } = {}) {
  const normalized = normalize(symbol);
  if (!normalized) { status('Enter a valid NYSE or Nasdaq ticker.'); return; }
  stopReplay(false);
  state.request?.abort();
  state.request = new AbortController();
  state.symbol = normalized;
  $('#symbol-input').value = normalized;
  clearError();
  if (!silent) setLoading(true);
  status(`Loading ${normalized} ${state.interval} candles…`);
  try {
    const candles = await fetchMarketChart(normalized, state.interval, state.request.signal);
    state.fullCandles = candles;
    state.candles = state.fullCandles;
    chart.setData(state.candles, true);
    syncDrawings();
    if (!state.fullCandles.length) throw new Error(`No chart candles are available for ${normalized}.`);
    const chartMeta = candles.providerMeta || {};
    state.capabilities = chartMeta.capabilities || {};
    setDataBadge({ provider: chartMeta.provider, delayed: chartMeta.delayed, stale: chartMeta.stale, freshness: chartMeta.freshness });
    onCandlesChanged();

    try {
      const { summary, meta } = await fetchSummary(normalized, state.request.signal);
      renderSummary(summary, meta);
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      renderSummary(summaryFromCandles(), { provider: chartMeta.provider, delayed: true });
      status(`${normalized} chart loaded. Quote feed unavailable; header values come from the latest candles.`);
    }
    clearError();
    ai.reset();
    startRefresh();
    feed.subscribe([state.symbol, ...state.watchlistSymbols.filter(item => item !== state.symbol)]);
    const url = new URL(location.href);
    url.searchParams.set('symbol', state.symbol);
    url.searchParams.set('interval', state.interval);
    history.replaceState(null, '', url);

    const session = marketSession();
    const provider = chartMeta.provider || 'engine';
    if (chartMeta.stale) status(`${normalized} loaded. All providers are unreachable; showing the last cached real candles (stale).`);
    else if (session.live) status(`${normalized} loaded via ${provider}. Live quotes stream over WebSocket; candles refresh every 30 seconds.`);
    else status(`${normalized} loaded via ${provider}. ${session.label}; showing latest available candles.`);
  } catch (error) {
    if (error.name === 'AbortError') return;
    chartError(error.message || `Could not load ${normalized}.`, error.kind);
  } finally {
    if (!state.request.signal.aborted) setLoading(false);
  }
}
function startRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    if (state.replay || document.hidden) return;
    try {
      const [candles, summaryResult] = await Promise.all([fetchMarketChart(state.symbol, state.interval), fetchSummary(state.symbol).catch(() => null)]);
      state.fullCandles = candles;
      state.candles = candles;
      chart.setData(candles);
      const chartMeta = candles.providerMeta || {};
      state.capabilities = chartMeta.capabilities || {};
      onCandlesChanged();
      if (summaryResult) renderSummary(summaryResult.summary, { ...summaryResult.meta, stale: chartMeta.stale, delayed: summaryResult.meta.delayed || chartMeta.delayed });
      else setDataBadge({ provider: chartMeta.provider, delayed: true, stale: chartMeta.stale, freshness: chartMeta.freshness });
      if (!chartMeta.stale && marketSession().live) {
        status(`${state.symbol} candles refreshed ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.`);
      }
    } catch {
      status(`Waiting to reconnect ${state.symbol} market data — live feed keeps streaming.`);
    }
  }, 30000);
}

const DEFAULT_WATCHLIST = ['SPY', 'QQQ', 'DIA', 'AAPL', 'NVDA', 'MSFT', 'TSLA'];
if (!Array.isArray(state.watchlistSymbols) || !state.watchlistSymbols.length) state.watchlistSymbols = [...DEFAULT_WATCHLIST];

// LiveFeed: WebSocket client for the backend quote hub. Auto-reconnects with
// exponential backoff and forces a reconnect when the server heartbeat (15s
// pings) goes silent, so the UI never shows a dead feed as live.
//
// Hosts that cannot serve WebSockets (Vercel functions, some proxies) never
// open /ws/quotes. After POLL_FALLBACK_AFTER failed opens without a single
// success the feed switches to polling /api/summary — the same real, delayed
// quotes the server-side hub would push.
const POLL_FALLBACK_AFTER = 2;
const POLL_SECONDS = 15;
const POLL_MAX_SYMBOLS = 12;
class LiveFeed {
  constructor() {
    this.socket = null;
    this.symbols = new Set();
    this.attempt = 0;
    this.closedByUser = false;
    this.lastMessageAt = 0;
    this.watchdog = null;
    this.everOpened = false;
    this.polling = false;
    this.pollTimer = null;
    this.reconnectTimer = null;
  }
  subscribe(symbols) {
    const next = new Set(symbols.map(item => normalize(item)).filter(Boolean));
    const added = [...next].filter(item => !this.symbols.has(item));
    const changed = added.length > 0 || next.size !== this.symbols.size;
    this.symbols = new Set([...this.symbols, ...next]);
    if (this.polling) { if (added.length) this.poll(); return; }
    if (!this.socket && changed) this.connect();
    else if (this.socket && added.length) this.send({ type: 'subscribe', symbols: [...this.symbols] });
    else if (!this.socket) this.connect();
  }
  send(payload) {
    try { this.socket?.send(JSON.stringify(payload)); } catch { /* socket closing */ }
  }
  connect() {
    if (this.polling || this.socket || !this.symbols.size) return;
    this.closedByUser = false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.socket = new WebSocket(`${protocol}//${location.host}/ws/quotes`);
    this.socket.onopen = () => {
      this.attempt = 0;
      this.everOpened = true;
      this.lastMessageAt = Date.now();
      this.send({ type: 'subscribe', symbols: [...this.symbols] });
      clearInterval(this.watchdog);
      this.watchdog = setInterval(() => {
        if (Date.now() - this.lastMessageAt > 45000) { this.reconnect(); return; }
        this.send({ type: 'subscribe', symbols: [...this.symbols] });
      }, 20000);
    };
    this.socket.onmessage = event => {
      this.lastMessageAt = Date.now();
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      this.handle(message);
    };
    this.socket.onclose = () => {
      clearInterval(this.watchdog);
      this.socket = null;
      if (this.closedByUser) return;
      this.attempt += 1;
      if (!this.everOpened && this.attempt >= POLL_FALLBACK_AFTER) { this.startPolling(); return; }
      const delay = Math.min(30000, 1000 * 2 ** (this.attempt - 1));
      status(`Live quote feed reconnecting in ${Math.round(delay / 1000)}s…`);
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
    this.socket.onerror = () => this.socket?.close();
  }
  reconnect() {
    if (this.polling) { this.poll(); return; }
    this.socket?.close();
    this.socket = null;
    this.connect();
  }
  startPolling() {
    if (this.polling) return;
    this.polling = true;
    clearTimeout(this.reconnectTimer);
    this.poll();
    this.pollTimer = setInterval(() => { if (!document.hidden) this.poll(); }, POLL_SECONDS * 1000);
  }
  async poll() {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      const symbols = [...this.symbols].slice(0, POLL_MAX_SYMBOLS);
      const results = await Promise.allSettled(symbols.map(symbol => fetchSummary(symbol)));
      const reachable = results.some(result => result.status === 'fulfilled' || result.reason?.kind !== 'backend');
      if (!state.replay) {
        status(reachable
          ? `Streaming is not available on this host; quotes refresh every ${POLL_SECONDS}s (delayed).`
          : `Market-data API not reachable; retrying every ${POLL_SECONDS}s.`);
      }
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const { summary, meta } = result.value;
        const price = summaryPrice(summary);
        if (!Number.isFinite(price) || price <= 0) return;
        const marketTime = Date.parse(summary.regular_market_time);
        applyQuote({
          type: 'quote',
          symbol: symbols[index],
          price,
          // Session volume is cumulative, not a tick; never add it to a candle.
          volume: 0,
          // Without a source time the quote updates the header only, never a candle.
          time: Number.isFinite(marketTime) ? Math.floor(marketTime / 1000) : null,
          provider: meta.provider,
          realtime: meta.realtime === true,
          delayed: meta.realtime !== true,
          summary,
        });
      });
    } finally {
      this.inFlight = false;
    }
  }
  handle(message) {
    if (message.type === 'ping') { this.send({ type: 'pong' }); return; }
    if (message.type === 'status') {
      // feed: live | polling | degraded | reconnecting. Only an explicit
      // real-time upstream may show LIVE; polling is delayed data.
      if (message.feed === 'degraded' || message.feed === 'reconnecting') {
        status(`Live quote feed ${message.feed} (${message.provider || 'engine'}); showing the last loaded candles.`);
        return;
      }
      // A failed chart load owns the badge (UNAVAILABLE) until a load succeeds;
      // a quote-feed status message must not relabel it as DELAYED.
      if ($('#data-provider')?.classList.contains('feed-offline')) return;
      // The polling hub reports itself as 'engine'; keep the provider name the
      // chart load already established in that case.
      const shown = $('#data-provider')?.textContent.split('·').pop().trim();
      const provider = message.provider === 'engine' && shown && shown !== '—' ? shown : message.provider;
      setDataBadge({ provider, realtime: message.realtime === true });
      return;
    }
    if (message.type !== 'quote' || !Number.isFinite(Number(message.price))) return;
    applyQuote(message);
  }
}

const feed = new LiveFeed();
window.addEventListener('beforeunload', () => { feed.closedByUser = true; feed.socket?.close(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && feed.socket && Date.now() - feed.lastMessageAt > 45000) feed.reconnect();
  else if (!document.hidden) loadSymbol(state.symbol, { silent: true });
});

function applyQuote(quote) {
  const symbol = normalize(quote.symbol);
  const quotePrice = Number(quote.price);
  if (!symbol || !Number.isFinite(quotePrice) || quotePrice <= 0) return;
  if (symbol === state.symbol) {
    if (!state.replay && state.fullCandles.length && quote.time !== null) {
      const size = intervalSeconds[state.interval] || 60;
      const bucket = Math.floor(Number(quote.time || Date.now() / 1000) / size) * size;
      const last = state.fullCandles.at(-1);
      let updated;
      if (last && last.time === bucket) {
        updated = { ...last, high: Math.max(last.high, quotePrice), low: Math.min(last.low, quotePrice), close: quotePrice, volume: (last.volume || 0) + Math.max(0, Number(quote.volume) || 0) };
        state.fullCandles = [...state.fullCandles.slice(0, -1), updated];
      } else if (!last || bucket > last.time) {
        updated = { time: bucket, open: quotePrice, high: quotePrice, low: quotePrice, close: quotePrice, volume: Math.max(0, Number(quote.volume) || 0) };
        state.fullCandles = [...state.fullCandles, updated];
      }
      if (updated && !state.replay) state.candles = state.fullCandles;
      if (updated) chart.setData(state.replay ? state.candles : state.fullCandles);
    }
    if (quote.summary) {
      renderSummary(quote.summary, { provider: quote.provider, delayed: quote.delayed, realtime: quote.realtime });
    } else {
      const previous = Number(state.summary?.regular_market_previous_close ?? state.summary?.previous_close);
      const current = Number.isFinite(previous) && previous > 0 ? quotePrice : summaryPrice(state.summary) || quotePrice;
      const merged = { ...(state.summary || { symbol, display_name: symbol, full_exchange_name: 'US' }), current_price: quotePrice, regular_market_price: quotePrice };
      if (Number.isFinite(previous) && previous > 0) merged.regular_market_previous_close = previous;
      renderSummary(merged, { provider: quote.provider, delayed: quote.delayed, realtime: quote.realtime });
    }
    checkAlerts(quotePrice);
  }
  const known = state.watchlist.get(symbol);
  const base = quote.summary || known;
  if (base) {
    renderWatchlistItem(symbol, {
      ...base,
      symbol,
      current_price: quotePrice,
      regular_market_price: quotePrice,
      display_name: base.display_name || symbol,
    });
  }
}

function renderWatchlistItem(symbol, summary) {
  state.watchlist.set(symbol, summary);
  const current = summaryPrice(summary);
  const previous = Number(summary.regular_market_previous_close ?? summary.previous_close ?? current);
  const change = previous ? (current - previous) / previous * 100 : 0;
  let row = $(`[data-watch-symbol="${symbol}"]`);
  if (!row) {
    row = document.createElement('div');
    row.dataset.watchSymbol = symbol;
    row.className = 'watchlist-row';
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.addEventListener('click', () => loadSymbol(symbol));
    row.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); loadSymbol(symbol); }
    });
    $('#watchlist').append(row);
  }
  row.replaceChildren();
  const identity = document.createElement('span');
  const ticker = document.createElement('strong');
  ticker.textContent = symbol;
  const company = document.createElement('span');
  company.textContent = summary.display_name || summary.short_name || symbol;
  identity.append(ticker, company);
  const values = document.createElement('span');
  values.className = 'watchlist-values';
  const last = document.createElement('strong');
  last.textContent = price(current);
  const percent = document.createElement('span');
  percent.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  percent.className = change >= 0 ? 'positive' : 'negative';
  values.append(last, percent);
  row.append(identity, values);
  if (symbol !== state.symbol) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'watchlist-remove';
    remove.setAttribute('aria-label', `Remove ${symbol} from watchlist`);
    remove.textContent = '×';
    remove.addEventListener('click', event => { event.stopPropagation(); removeWatchlistSymbol(symbol); });
    row.append(remove);
  }
  row.classList.toggle('selected', symbol === state.symbol);
  row.setAttribute('aria-label', `${symbol} ${price(current)} ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)} percent`);
}
async function refreshWatchlist() {
  clearTimeout(watchlistTimer);
  watchlistTimer = setTimeout(async () => {
    const symbols = state.watchlistSymbols.filter(symbol => symbol !== state.symbol);
    for (const symbol of symbols) {
      if (state.watchlist.has(symbol)) continue;
      try {
        const { summary } = await fetchSummary(symbol);
        renderWatchlistItem(symbol, summary);
      } catch { renderWatchlistItem(symbol, { display_name: symbol }); }
    }
    feed.subscribe(state.watchlistSymbols);
  }, 600);
}
function renderAlerts() {
  const container = $('#alert-list');
  container.replaceChildren();
  const relevant = state.alerts.filter(alert => alert.symbol === state.symbol);
  if (!relevant.length) {
    const note = document.createElement('p');
    note.textContent = 'No alerts for this symbol.';
    container.append(note);
    return;
  }
  for (const alert of relevant) {
    const row = document.createElement('div');
    row.className = `alert-row${alert.triggered ? ' triggered' : ''}`;
    const label = document.createElement('span');
    label.textContent = `${alert.condition === 'above' ? 'Above' : 'Below'} ${price(alert.price)}${alert.triggered ? ' · triggered' : ''}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${alert.condition} ${price(alert.price)} alert`);
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      state.alerts = state.alerts.filter(item => item.id !== alert.id);
      saveAlerts(state.alerts);
      renderAlerts();
    });
    row.append(label, remove);
    container.append(row);
  }
}
function checkAlerts(current) {
  let changed = false;
  state.alerts = state.alerts.map(alert => {
    if (alert.symbol !== state.symbol || alert.triggered) return alert;
    if (alert.condition === 'above' ? current >= alert.price : current <= alert.price) {
      changed = true;
      return { ...alert, triggered: true };
    }
    return alert;
  });
  if (changed) { saveAlerts(state.alerts); renderAlerts(); status(`${state.symbol} price alert triggered at ${price(current)}.`); }
}

function syncReplayControls() {
  $('#replay-back').disabled = !state.replay;
  $('#replay-step').disabled = !state.replay;
  $('#replay-stop').disabled = !state.replay;
  $('#replay-speed').disabled = !state.replay;
  $('#replay-position').disabled = !state.replay;
  $('#replay-position').value = state.fullCandles.length ? state.replayIndex / state.fullCandles.length * 100 : 0;
  $('#replay-start').innerHTML = state.replayPlaying ? '<span>Pause</span>' : '<span>Replay</span>';
  $('#replay-start').classList.toggle('active', state.replay);
  $('#replay-start').setAttribute('aria-label', state.replayPlaying ? 'Pause historical replay' : 'Start historical replay');
  const candle = state.candles.at(-1);
  $('#replay-time').textContent = state.replay && candle ? `${formatTime(candle.time)} · ${state.replayIndex}/${state.fullCandles.length}` : 'Latest available data';
  updateCountdown();
}
function replayStep(direction = 1) {
  if (!state.replay) return;
  state.replayIndex = Math.max(2, Math.min(state.fullCandles.length, state.replayIndex + direction));
  state.candles = state.fullCandles.slice(0, state.replayIndex);
  chart.setData(state.candles);
  onCandlesChanged();
  syncReplayControls();
  if (state.replayIndex >= state.fullCandles.length) pauseReplay();
}
function scheduleReplay() {
  clearInterval(replayTimer);
  if (state.replayPlaying) replayTimer = setInterval(() => replayStep(), state.replaySpeed);
}
function startReplay() {
  if (state.fullCandles.length < 20) { status('Load at least twenty candles before replay.'); return; }
  if (state.replay) {
    state.replayPlaying = !state.replayPlaying;
  } else {
    state.replay = true;
    state.replayPlaying = true;
    state.replayIndex = Math.max(20, Math.floor(state.fullCandles.length * 0.65));
    state.candles = state.fullCandles.slice(0, state.replayIndex);
    chart.setData(state.candles, true);
    status(`${state.symbol} historical replay. Live updates are paused.`);
  }
  syncReplayControls();
  scheduleReplay();
}
function pauseReplay() {
  state.replayPlaying = false;
  clearInterval(replayTimer);
  syncReplayControls();
}
function stopReplay(resume = true) {
  clearInterval(replayTimer);
  const wasReplay = state.replay;
  state.replay = false;
  state.replayPlaying = false;
  state.candles = state.fullCandles;
  chart.setData(state.fullCandles);
  syncReplayControls();
  if (wasReplay && resume) status(`${state.symbol} latest chart restored.`);
}

$('#search-form').addEventListener('submit', event => { event.preventDefault(); loadSymbol($('#symbol-input').value); });
$('#symbol-input').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const value = normalize($('#symbol-input').value);
    if (!value) return;
    try {
      const symbols = await searchSymbols(value);
      const fragment = document.createDocumentFragment();
      for (const item of symbols) {
        const option = document.createElement('option');
        option.value = item.symbol;
        option.label = `${item.description} (${item.exchange})`;
        fragment.append(option);
      }
      $('#symbol-options').replaceChildren(fragment);
    } catch { /* Search remains usable when suggestions are unavailable. */ }
  }, 220);
});
$$('[data-interval]').forEach(button => {
  button.classList.toggle('active', button.dataset.interval === state.interval);
  button.setAttribute('aria-pressed', String(button.dataset.interval === state.interval));
  button.addEventListener('click', () => {
    state.interval = button.dataset.interval;
    chart.formatTime = makeFormatTime(state.interval);
    $$('[data-interval]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
    loadSymbol(state.symbol);
  });
});
$$('[data-tool]').forEach(button => button.addEventListener('click', () => {
  chart.tool = button.dataset.tool;
  $$('[data-tool]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  $('#price-chart').style.cursor = chart.tool === 'cursor' ? 'crosshair' : 'copy';
}));
chart.onDrawing = drawing => {
  state.drawings.push({ ...drawing, key: drawingKey(), id: crypto.randomUUID() });
  saveDrawings(state.drawings);
  syncDrawings();
  status(`${drawing.type === 'box' ? 'Zone' : drawing.type === 'level' ? 'Price level' : 'Drawing'} saved for ${state.symbol} ${state.interval}.`);
};
chart.onTextPoint = point => {
  const text = window.prompt('Chart note', 'Note');
  if (text?.trim()) chart.onDrawing({ type: 'text', points: [point], text: text.trim().slice(0, 100), color: getComputedStyle(document.documentElement).getPropertyValue('--color-ink-2').trim() });
};
$('#clear-drawings').addEventListener('click', () => {
  const count = chart.drawings.length;
  if (!count) { status('No drawings to clear for this symbol and timeframe.'); return; }
  if (!window.confirm(`Clear ${count} drawing${count === 1 ? '' : 's'} for ${state.symbol} ${state.interval}?`)) return;
  state.drawings = state.drawings.filter(item => item.key !== drawingKey());
  saveDrawings(state.drawings);
  syncDrawings();
  status('Drawings cleared for this symbol and timeframe.');
});
$('#reset-view').addEventListener('click', () => chart.reset());
['ema9', 'ema21', 'vwap', 'volume', 'profile'].forEach(name => $(`#${name}-toggle`).addEventListener('change', syncIndicators));
$('#levels-toggle').addEventListener('change', event => { chart.showLevels = event.target.checked; chart.render(); });
$('#scale-input').addEventListener('input', event => { chart.padding = Number(event.target.value); chart.render(); });
$$('[data-chart-type]').forEach(button => button.addEventListener('click', () => {
  $$('[data-chart-type]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  chart.setChartType(button.dataset.chartType);
}));
$$('[data-scale-mode]').forEach(button => button.addEventListener('click', () => {
  $$('[data-scale-mode]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  chart.setScaleMode(button.dataset.scaleMode);
}));
// Chart settings panel (inside the indicator menu).
$$('.settings-type-btn').forEach(button => button.addEventListener('click', () => {
  $$('.settings-type-btn').forEach(item => item.classList.toggle('active', item === button));
  chart.setChartType(button.dataset.chartType);
}));
$$('.settings-scale-btn').forEach(button => button.addEventListener('click', () => {
  $$('.settings-scale-btn').forEach(item => item.classList.toggle('active', item === button));
  chart.setScaleMode(button.dataset.scaleMode);
}));
$('#chart-settings-toggle').addEventListener('change', event => {
  $('#chart-settings-panel').hidden = !event.target.checked;
});
$('#layout-toggle').addEventListener('click', () => {
  layoutDual = !layoutDual;
  $('#layout-toggle').setAttribute('aria-expanded', String(layoutDual));
  $('#chart-stage').classList.toggle('dual', layoutDual);
  syncChart2();
});
$('#indicator-menu-toggle').addEventListener('click', () => {
  const open = $('#indicator-panel').hidden;
  $('#indicator-panel').hidden = !open;
  $('#indicator-menu-toggle').setAttribute('aria-expanded', String(open));
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.indicator-menu')) {
    $('#indicator-panel').hidden = true;
    $('#indicator-menu-toggle').setAttribute('aria-expanded', 'false');
  }
});
$('#compare-form').addEventListener('submit', async event => {
  event.preventDefault();
  const symbol = normalize($('#compare-input').value);
  if (!symbol || symbol === state.symbol) return;
  try {
    const compareData = await fetchMarketChart(symbol, state.interval);
    chart.compare = compareData;
    chart.compareSymbol = symbol;
    state.compareSymbol = symbol;
    chart.render();
    status(`${symbol} comparison loaded via ${compareData.providerMeta?.provider || 'engine'} and normalized to ${state.symbol}'s visible price scale.`);
  } catch { status(`Could not load comparison data for ${symbol}.`); }
});
$('#clear-compare').addEventListener('click', () => {
  chart.compare = [];
  chart.compareSymbol = '';
  state.compareSymbol = '';
  $('#compare-input').value = '';
  chart.render();
});
$('#replay-start').addEventListener('click', startReplay);
$('#replay-step').addEventListener('click', () => { pauseReplay(); replayStep(); });
$('#replay-back').addEventListener('click', () => { pauseReplay(); replayStep(-1); });
$('#replay-stop').addEventListener('click', () => stopReplay());
$('#replay-speed').addEventListener('change', event => { state.replaySpeed = Number(event.target.value); scheduleReplay(); });
$('#replay-position').addEventListener('input', event => {
  pauseReplay();
  state.replayIndex = Math.max(2, Math.round(Number(event.target.value) / 100 * state.fullCandles.length));
  replayStep(0);
});
$('#alert-form').addEventListener('submit', event => {
  event.preventDefault();
  const value = Number($('#alert-price').value);
  if (!Number.isFinite(value) || value <= 0) { status('Enter a valid positive alert price.'); return; }
  state.alerts.push({ id: crypto.randomUUID(), symbol: state.symbol, condition: $('#alert-condition').value, price: value, triggered: false });
  saveAlerts(state.alerts);
  $('#alert-price').value = '';
  renderAlerts();
  checkAlerts(summaryPrice(state.summary));
  status(`${state.symbol} alert saved locally. Alerts trigger while the terminal is open.`);
});
$('#retry-chart').addEventListener('click', () => loadSymbol(state.symbol));

// ---------------------------------------------------------------- analysis
// Order flow, levels, MTF and market overview. Every buy/sell figure is an
// ESTIMATE from OHLCV anatomy; capability-gated features (depth, L2, trades,
// aggressor) render explicit "unavailable" banners instead of fake data.
const capabilityLabels = {
  level2: 'Level 2 order book',
  depth: 'Order-book depth',
  trades: 'Time & sales trade tape',
  aggressor: 'Aggressor-side classification',
};
const signed = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${compact.format(value)}` : '—';

function onCandlesChanged() {
  renderOrderFlow();
  renderLevels();
}

function renderCapabilityBanner() {
  const container = $('#orderflow-unavailable');
  const label = $('#orderflow-capabilities');
  if (!container) return;
  const capabilities = state.capabilities || {};
  const missing = Object.entries(capabilityLabels).filter(([key]) => capabilities[key] === false);
  container.hidden = missing.length === 0;
  container.replaceChildren(...missing.map(([key, text]) => {
    const row = document.createElement('div');
    row.className = 'capability-unavailable';
    row.textContent = `Unavailable via provider: ${text}`;
    return row;
  }));
  if (label) {
    const provider = state.summary?.full_exchange_name === 'Illustrative Data' ? 'no provider' : 'active provider';
    label.textContent = `Estimates from OHLCV · ${provider}${missing.length ? ` · ${missing.length} capability gap${missing.length === 1 ? '' : 's'}` : ''}`;
  }
}

function deltaSparkline(series, { width = 100, height = 34 } = {}) {
  if (series.length < 2) return '<span class="sparkline-empty">not enough candles</span>';
  const values = series.map(point => point.cumulative);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const range = max - min || 1;
  const x = index => index / (series.length - 1) * width;
  const y = value => height - (value - min) / range * height;
  const zero = y(0);
  const path = series.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point.cumulative).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Cumulative estimated delta">
    <line x1="0" x2="${width}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" stroke="var(--color-rule-2)" stroke-width="0.6"></line>
    <path d="${path}" fill="none" stroke="${values.at(-1) >= 0 ? 'var(--color-positive)' : 'var(--color-negative)'}" stroke-width="1.6"></path>
  </svg>`;
}

function renderOrderFlow() {
  renderCapabilityBanner();
  const statsEl = $('#orderflow-stats');
  const deltaEl = $('#orderflow-delta');
  const profileEl = $('#orderflow-profile');
  const footprintEl = $('#orderflow-footprint');
  if (!statsEl) return;
  const candles = state.candles;
  if (!candles || candles.length < 3) {
    statsEl.innerHTML = '<p class="panel-note">Load a symbol to compute order-flow estimates.</p>';
    deltaEl.innerHTML = '';
    profileEl.innerHTML = '';
    footprintEl.innerHTML = '';
    return;
  }
  const summary = aggressionSummary(candles);
  const deltaSeries = cumulativeDeltaSeries(candles);
  const rsi = calculateRsi(candles, 14).at(-1)?.value;
  const recent = candles.slice(-20);
  const averageVolume = recent.reduce((sum, candle) => sum + (candle.volume || 0), 0) / recent.length;
  const relativeVolume = averageVolume ? (candles.at(-1).volume || 0) / averageVolume : null;
  const stats = [
    ['Est. buy vol', compact.format(summary.buyVolume)],
    ['Est. sell vol', compact.format(summary.sellVolume)],
    ['Est. net delta', signed(summary.delta)],
    ['Buy pressure', summary.buyRatio == null ? '—' : `${(summary.buyRatio * 100).toFixed(1)}%`],
    ['Rel. volume (20)', relativeVolume == null ? '—' : `${relativeVolume.toFixed(2)}×`],
    ['RSI 14', Number.isFinite(rsi) ? rsi.toFixed(1) : '—'],
    ['Buy streak', String(summary.maxConsecutiveBuyCandles)],
    ['Sell streak', String(summary.maxConsecutiveSellCandles)],
  ];
  statsEl.innerHTML = `<dl class="metric-grid">${stats.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <p class="panel-note">Split method: close position within each candle's high-low range. This is not bid/ask volume.</p>`;
  deltaEl.innerHTML = `<h3 class="panel-subhead">Cumulative delta (estimated)</h3>
    <div class="delta-spark">${deltaSparkline(deltaSeries)}</div>
    <p class="panel-note">Running sum of per-candle estimated delta over ${deltaSeries.length} candles.</p>`;
  const profile = buildVolumeProfile(candles.slice(-Math.min(candles.length, 120)), 24);
  if (profile) {
    profileEl.innerHTML = `<h3 class="panel-subhead">Volume profile</h3>
      <dl class="metric-grid">
        <div><dt>POC</dt><dd>${profile.poc.mid.toFixed(2)}</dd></div>
        <div><dt>Value area</dt><dd>${profile.valueArea.low.toFixed(2)} – ${profile.valueArea.high.toFixed(2)}</dd></div>
        <div><dt>VA share</dt><dd>${(profile.valueArea.volumeShare * 100).toFixed(0)}%</dd></div>
        <div><dt>Total vol</dt><dd>${compact.format(profile.totalVolume)}</dd></div>
      </dl>
      <p class="panel-note">Candle volume spread uniformly across each high-low range (no tick clustering).</p>`;
  }
  const recentCandles = candles.slice(-8);
  const rows = recentCandles.slice().reverse().map(candle => {
    const estimate = estimateCandleDelta(candle);
    if (!estimate) return '';
    const share = estimate.volume > 0 ? estimate.buyVolume / estimate.volume : 0.5;
    return `<tr><td>${formatTime(candle.time)}</td><td class="positive">${compact.format(estimate.buyVolume)}</td><td class="negative">${compact.format(estimate.sellVolume)}</td>
      <td><span class="imbalance-bar"><i class="buy" style="width:${(share * 100).toFixed(0)}%"></i><i class="sell" style="width:${(100 - share * 100).toFixed(0)}%"></i></span></td>
      <td class="${estimate.delta >= 0 ? 'positive' : 'negative'}">${signed(estimate.delta)}</td></tr>`;
  }).join('');
  footprintEl.innerHTML = `<h3 class="panel-subhead">Per-candle estimated split</h3>
    <table class="delta-table"><thead><tr><th>Time</th><th>Est. buy</th><th>Est. sell</th><th>Balance</th><th>Δ</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderLevels() {
  const container = $('#levels-content');
  if (!container) return;
  const candles = state.fullCandles;
  if (!candles || candles.length < 12) {
    container.innerHTML = '<p class="panel-note">Load a symbol to compute swing-based support/resistance and floor pivots.</p>';
    chart.showLevels = $('#levels-toggle')?.checked && false;
    return;
  }
  const analysis = supportResistanceLevels(candles, { lookback: 5, tolerance: 0.004 });
  const priorSession = candles.length >= 2 ? candles.at(-2) : null;
  const pivots = floorPivots(priorSession);
  const list = analysis.levels.slice(0, 8).map(level => `<tr>
      <td class="${level.role === 'support' ? 'positive' : 'negative'}">${level.price.toFixed(2)}</td>
      <td>${level.role}</td><td>×${level.touches}</td><td>${formatTime(level.lastTime)}</td></tr>`).join('');
  const pivotRow = pivots ? [['R3', pivots.r3], ['R2', pivots.r2], ['R1', pivots.r1], ['P', pivots.pivot], ['S1', pivots.s1], ['S2', pivots.s2], ['S3', pivots.s3]]
    .map(([name, value]) => `<div><dt>${name}</dt><dd>${value.toFixed(2)}</dd></div>`).join('') : '';
  container.innerHTML = `
    <h3 class="panel-subhead">Swing levels — ${analysis.derivedFrom || ''}</h3>
    ${list ? `<table class="levels-table"><thead><tr><th>Price</th><th>Role</th><th>Touches</th><th>Last swing</th></tr></thead><tbody>${list}</tbody></table>` : '<p class="panel-note">No qualifying swings on this window; widen the range or load more candles.</p>'}
    ${pivots ? `<h3 class="panel-subhead">Floor pivots (prior candle)</h3><dl class="metric-grid">${pivotRow}</dl>` : '<p class="panel-note">Pivots need a completed prior candle.</p>'}
    <p class="panel-note">Toggle “Support / resistance” in the indicator menu to draw the nearest clusters on the chart.</p>`;
  chart.showLevels = $('#levels-toggle')?.checked || false;
}

async function refreshMtf() {
  const content = $('#mtf-content');
  if (!content) return;
  const symbol = state.symbol;
  content.innerHTML = '<p class="panel-note">Loading 1m, 5m, 15m, 30m, 1h and 1D candles…</p>';
  const intervals = ['1m', '5m', '15m', '30m', '1h', '1D'];
  const byInterval = {};
  for (const interval of intervals) {
    try {
      byInterval[interval] = await fetchMarketChart(symbol, interval);
    } catch { byInterval[interval] = []; }
  }
  if (symbol !== state.symbol) return; // symbol switched while loading
  const snapshot = mtfSnapshot(byInterval);
  state.mtfCache = { snapshot, at: Date.now(), symbol };
  const rows = snapshot.frames.map(frame => frame.available ? `<tr>
      <td>${frame.interval}</td>
      <td>${frame.close?.toFixed?.(2) ?? '—'}</td>
      <td class="${frame.trend === 'up' ? 'positive' : frame.trend === 'down' ? 'negative' : ''}">${frame.trend}</td>
      <td>${frame.emaSlope}</td>
      <td>${frame.rsi ?? '—'}</td>
      <td>${frame.vwapPosition ?? '—'}</td></tr>`
    : `<tr><td>${frame.interval}</td><td colspan="5" class="muted">${frame.reason}</td></tr>`).join('');
  content.innerHTML = `<table class="levels-table mtf-table"><thead><tr><th>TF</th><th>Close</th><th>Trend</th><th>EMA21</th><th>RSI</th><th>VWAP</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="panel-note">Alignment: <strong class="${snapshot.alignment === 'bullish' ? 'positive' : snapshot.alignment === 'bearish' ? 'negative' : ''}">${snapshot.alignment}</strong> (${snapshot.bullishFrames}↑ / ${snapshot.bearishFrames}↓ of ${snapshot.frames.filter(frame => frame.available).length}).</p>`;
  status(`Multi-timeframe snapshot for ${symbol} computed from provider candles.`);
}

// Market overview strip: real delayed quotes for indices and sector ETFs.
const OVERVIEW_SYMBOLS = [
  { symbol: 'SPY', label: 'S&P 500' },
  { symbol: 'QQQ', label: 'Nasdaq 100' },
  { symbol: 'DIA', label: 'Dow 30' },
  { symbol: 'IWM', label: 'Russell 2k' },
  { symbol: 'VIXY', label: 'VIX proxy' },
  { symbol: 'XLK', label: 'Tech' },
  { symbol: 'XLF', label: 'Financials' },
  { symbol: 'XLE', label: 'Energy' },
];
let overviewTimer;
async function refreshOverview() {
  const pills = $('#overview-pills');
  const statusEl = $('#overview-status');
  if (!pills) return;
  const pillFor = item => {
    let pill = pills.querySelector(`[data-overview="${item.symbol}"]`);
    if (!pill) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.dataset.overview = item.symbol;
      pill.className = 'overview-pill';
      pill.setAttribute('role', 'listitem');
      pill.addEventListener('click', () => loadSymbol(item.symbol));
      pill.innerHTML = `<span class="pill-label">${item.label}</span><strong>…</strong><span class="muted">loading</span>`;
      pills.append(pill);
    }
    return pill;
  };
  // Quotes load in parallel (the backend deduplicates and caches them), so
  // one slow symbol cannot hold the whole strip on "loading".
  const outcomes = await Promise.allSettled(OVERVIEW_SYMBOLS.map(async item => {
    const pill = pillFor(item);
    try {
      const { summary, meta } = await fetchSummary(item.symbol);
      const current = summaryPrice(summary);
      const previous = Number(summary.regular_market_previous_close ?? summary.previous_close);
      const change = Number.isFinite(previous) && previous > 0 ? (current - previous) / previous * 100 : null;
      const changeHtml = change === null ? '<span class="muted">—</span>' : `<span class="${change >= 0 ? 'positive' : 'negative'}">${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span>`;
      pill.innerHTML = `<span class="pill-label">${item.label}</span><strong>${price(current)}</strong>${changeHtml}`;
      pill.title = `${item.symbol} · ${summary.display_name || ''} · ${meta.provider || 'provider'} (${meta.realtime ? 'real-time' : 'delayed'})`;
    } catch (error) {
      pill.innerHTML = `<span class="pill-label">${item.label}</span><strong>—</strong><span class="muted">unavailable</span>`;
      pill.title = `${item.symbol}: ${error.message || 'quote unavailable'}`;
      throw error;
    }
  }));
  const failures = outcomes.filter(outcome => outcome.status === 'rejected').length;
  if (statusEl) {
    statusEl.textContent = failures ? `${OVERVIEW_SYMBOLS.length - failures}/${OVERVIEW_SYMBOLS.length} quotes` : 'delayed quotes';
    statusEl.title = failures ? (outcomes.find(outcome => outcome.status === 'rejected')?.reason?.message || '') : 'Keyless quotes are delayed; add a Finnhub or Twelve Data key for real-time.';
  }
  clearTimeout(overviewTimer);
  overviewTimer = setTimeout(refreshOverview, 60000);
}

// Watchlist editing: persisted locally, add/remove symbols.
function renderWatchlistChrome() {
  const container = $('#watchlist');
  for (const symbol of [...container.children]) {
    const row = symbol.dataset.watchSymbol ? symbol : null;
    if (row && !state.watchlistSymbols.includes(row.dataset.watchSymbol)) row.remove();
  }
}
function addWatchlistSymbol(symbol) {
  const normalized = normalize(symbol);
  if (!normalized) return false;
  if (!state.watchlistSymbols.includes(normalized)) {
    state.watchlistSymbols.push(normalized);
    saveWatchlistSymbols(state.watchlistSymbols);
    // Reuse the cached summary when we have one; otherwise fetch fresh.
    if (state.watchlist.has(normalized)) renderWatchlistItem(normalized, state.watchlist.get(normalized));
    else refreshWatchlist();
    feed.subscribe([normalized]);
    status(`${normalized} added to the watchlist (saved locally).`);
    return true;
  }
  status(`${normalized} is already on the watchlist.`);
  return false;
}
function removeWatchlistSymbol(symbol) {
  state.watchlistSymbols = state.watchlistSymbols.filter(item => item !== symbol);
  saveWatchlistSymbols(state.watchlistSymbols);
  renderWatchlistChrome();
  status(`${symbol} removed from the watchlist.`);
}
$('#watchlist-add-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('#watchlist-add-input');
  addWatchlistSymbol(input.value);
  input.value = '';
});

// Order-flow and levels panel toggles.
$('#orderflow-panel-toggle').addEventListener('click', () => setPanel('#orderflow-panel', $('#orderflow-panel').hidden, $('#orderflow-panel-toggle')));
$('#orderflow-panel-close').addEventListener('click', () => setPanel('#orderflow-panel', false, $('#orderflow-panel-toggle')));
$('#levels-panel-toggle').addEventListener('click', () => setPanel('#levels-panel', $('#levels-panel').hidden, $('#levels-panel-toggle')));
$('#levels-panel-close').addEventListener('click', () => setPanel('#levels-panel', false, $('#levels-panel-toggle')));
$('#mtf-refresh').addEventListener('click', refreshMtf);

// Backtest button: opens the full backtesting terminal (backtest.html) for the
// symbol and timeframe on screen. The terminal itself no longer runs a backtest.
const BACKTEST_INTERVALS = new Set(['1m', '5m', '15m', '30m', '1h', '1D', '1W', '1M']);
$('#backtest-toggle').addEventListener('click', () => {
  const params = new URLSearchParams({ symbol: state.symbol, interval: BACKTEST_INTERVALS.has(state.interval) ? state.interval : '1D', tab: 'strategy' });
  location.assign(`/backtest.html?${params}`);
});

function setPanel(id, open, trigger) {
  $(id).hidden = !open;
  trigger?.setAttribute('aria-expanded', String(open));
}
$('#ai-panel-toggle').addEventListener('click', () => setPanel('#ai-analysis', $('#ai-analysis').hidden, $('#ai-panel-toggle')));
$('#ai-panel-close').addEventListener('click', () => setPanel('#ai-analysis', false, $('#ai-panel-toggle')));
$('#watchlist-toggle').addEventListener('click', () => {
  $('#watchlist-panel').hidden = true;
  $('#watchlist-expand').hidden = false;
});
$('#watchlist-expand').addEventListener('click', () => {
  $('#watchlist-panel').hidden = false;
  $('#watchlist-expand').hidden = true;
});
$('#mobile-watchlist-toggle').addEventListener('click', event => setPanel('#watchlist-panel', $('#watchlist-panel').hidden, event.currentTarget));
$('#mobile-ai-toggle').addEventListener('click', event => setPanel('#ai-analysis', $('#ai-analysis').hidden, event.currentTarget));
if (location.hash === '#ai-analysis') setPanel('#ai-analysis', true, $('#ai-panel-toggle'));
$('#symbol-input').addEventListener('change', () => {
  const symbol = normalize($('#symbol-input').value);
  if ([...$('#symbol-options').options].some(option => option.value === symbol)) loadSymbol(symbol);
});

// ---------------------------------------------------------------- keyboard shortcuts
const KEYBOARD_SHORTCUTS = {
  '1': () => { chart.setChartType('candle'); activateButton('[data-chart-type="candle"]'); },
  '2': () => { chart.setChartType('line'); activateButton('[data-chart-type="line"]'); },
  '3': () => { chart.setChartType('area'); activateButton('[data-chart-type="area"]'); },
  '4': () => { chart.setChartType('bars'); activateButton('[data-chart-type="bars"]'); },
  'l': () => { chart.setScaleMode('linear'); activateButton('[data-scale-mode="linear"]'); },
  'g': () => { chart.setScaleMode('log'); activateButton('[data-scale-mode="log"]'); },
  'p': () => { chart.setScaleMode('percentage'); activateButton('[data-scale-mode="percentage"]'); },
  '0': () => { chart.zoomToFit(); },
  '-': () => { chart.zoom(0.87); },
  '=': () => { chart.zoom(1.15); },
};
function activateButton(selector) {
  const button = $(selector);
  if (!button) return;
  const group = button.dataset.chartType ? '[data-chart-type]' : '[data-scale-mode]';
  $$(group).forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
}
window.addEventListener('keydown', event => {
  if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT' || event.target.tagName === 'TEXTAREA') return;
  const key = event.key.toLowerCase();
  if (KEYBOARD_SHORTCUTS[key]) { event.preventDefault(); KEYBOARD_SHORTCUTS[key](); }
});

// ---------------------------------------------------------------- chart context menu
const contextMenu = document.createElement('div');
contextMenu.className = 'chart-context-menu';
contextMenu.hidden = true;
contextMenu.innerHTML = `
  <div class="context-menu-item" data-action="zoom-in">Zoom in</div>
  <div class="context-menu-item" data-action="zoom-out">Zoom out</div>
  <div class="context-menu-separator"></div>
  <div class="context-menu-item" data-action="type-candle">Candles</div>
  <div class="context-menu-item" data-action="type-line">Line</div>
  <div class="context-menu-item" data-action="type-area">Area</div>
  <div class="context-menu-item" data-action="type-bars">Bars</div>
  <div class="context-menu-separator"></div>
  <div class="context-menu-item" data-action="scale-linear">Linear scale</div>
  <div class="context-menu-item" data-action="scale-log">Log scale</div>
  <div class="context-menu-item" data-action="scale-pct">Percentage scale</div>
  <div class="context-menu-separator"></div>
  <div class="context-menu-item" data-action="reset">Reset view</div>
`;
$('#price-chart').parentElement.appendChild(contextMenu);

function showContextMenu(event) {
  event.preventDefault();
  const rect = $('#price-chart').getBoundingClientRect();
  contextMenu.style.left = `${Math.min(event.clientX - rect.left, rect.width - 160)}px`;
  contextMenu.style.top = `${Math.min(event.clientY - rect.top, rect.height - 240)}px`;
  contextMenu.hidden = false;
}
function hideContextMenu() { contextMenu.hidden = true; }

$('#price-chart').addEventListener('contextmenu', showContextMenu);
contextMenu.addEventListener('click', event => {
  const item = event.target.closest('[data-action]');
  if (!item) return;
  hideContextMenu();
  const action = item.dataset.action;
  if (action === 'zoom-in') { chart.zoom(1.15); }
  else if (action === 'zoom-out') { chart.zoom(0.87); }
  else if (action === 'type-candle') { chart.setChartType('candle'); activateButton('[data-chart-type="candle"]'); }
  else if (action === 'type-line') { chart.setChartType('line'); activateButton('[data-chart-type="line"]'); }
  else if (action === 'type-area') { chart.setChartType('area'); activateButton('[data-chart-type="area"]'); }
  else if (action === 'type-bars') { chart.setChartType('bars'); activateButton('[data-chart-type="bars"]'); }
  else if (action === 'scale-linear') { chart.setScaleMode('linear'); activateButton('[data-scale-mode="linear"]'); }
  else if (action === 'scale-log') { chart.setScaleMode('log'); activateButton('[data-scale-mode="log"]'); }
  else if (action === 'scale-pct') { chart.setScaleMode('percentage'); activateButton('[data-scale-mode="percentage"]'); }
  else if (action === 'reset') { chart.reset(); }
});
document.addEventListener('click', hideContextMenu);

renderAlerts();
syncDrawings();
syncIndicators();
syncReplayControls();
onCandlesChanged();
countdownTimer = setInterval(updateCountdown, 1000);
loadSymbol(state.symbol);
refreshWatchlist();
refreshOverview();
setInterval(() => checkAlerts(summaryPrice(state.summary)), 15000);
