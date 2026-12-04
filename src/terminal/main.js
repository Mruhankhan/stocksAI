import '../../styles/terminal.css';
import { renderTerminal } from './page.js';
import { TerminalChart } from '../charts/TerminalChart.js';
import { fetchMarketChart } from '../charts/data.js';
import { intervalSeconds, technicalSnapshot } from '../charts/math.js';
import { AIAnalysis } from '../ai/AIAnalysis.js';
import { runEmaCrossoverBacktest } from '../backtesting/engine.js';
import { loadDrawings, saveDrawings, loadAlerts, saveAlerts, loadBacktestSettings, saveBacktestSettings } from './storage.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const query = new URLSearchParams(location.search);
const normalize = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12);
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const formatTime = value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const price = value => Number.isFinite(Number(value)) ? currency.format(Number(value)) : '—';

document.querySelector('#app').innerHTML = renderTerminal();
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
};
const chart = new TerminalChart($('#price-chart'), $('#data-window'));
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
  };
  chart.render();
}
function setLoading(value) {
  state.loading = value;
  $('#chart-loading').hidden = !value;
}
function chartError(message) {
  $('#chart-error-message').textContent = message;
  $('#chart-error').hidden = false;
  status(message);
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

function setDataBadge(meta = {}) {
  const badge = $('#data-provider');
  if (!badge) return;
  const provider = meta.provider || meta.feed || 'engine';
  const stale = meta.stale === true;
  const delayed = meta.delayed === true || meta.realtime === false || stale;
  badge.classList.remove('feed-live', 'feed-delayed', 'feed-stale', 'feed-offline');
  if (stale) {
    badge.textContent = `STALE · ${provider}`;
    badge.classList.add('feed-stale');
  } else if (delayed) {
    badge.textContent = `DELAYED · ${provider}`;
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

async function fetchSummary(symbol, signal) {
  const response = await fetch(`/api/summary?symbol=${encodeURIComponent(symbol)}`, { signal, cache: 'no-store' });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || 'Summary feed unavailable');
  }
  const body = await response.json();
  return { summary: body.result || body, meta: body.providerMeta || {} };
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
    setDataBadge({ provider: chartMeta.provider, delayed: chartMeta.delayed, stale: chartMeta.stale });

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
    feed.subscribe([state.symbol, ...WATCHLIST.filter(item => item !== state.symbol)]);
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
    chartError(error.message || `Could not load ${normalized}.`);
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
      if (summaryResult) renderSummary(summaryResult.summary, { ...summaryResult.meta, stale: chartMeta.stale, delayed: summaryResult.meta.delayed || chartMeta.delayed });
      else setDataBadge({ provider: chartMeta.provider, delayed: true, stale: chartMeta.stale });
      if (!chartMeta.stale && marketSession().live) {
        status(`${state.symbol} candles refreshed ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.`);
      }
    } catch {
      status(`Waiting to reconnect ${state.symbol} market data — live feed keeps streaming.`);
    }
  }, 30000);
}

const WATCHLIST = ['SPY', 'QQQ', 'DIA', 'AAPL', 'NVDA', 'MSFT', 'TSLA'];

// LiveFeed: WebSocket client for the backend quote hub. Auto-reconnects with
// exponential backoff and forces a reconnect when the server heartbeat (15s
// pings) goes silent, so the UI never shows a dead feed as live.
class LiveFeed {
  constructor() {
    this.socket = null;
    this.symbols = new Set();
    this.attempt = 0;
    this.closedByUser = false;
    this.lastMessageAt = 0;
    this.watchdog = null;
  }
  subscribe(symbols) {
    const next = new Set(symbols.map(item => normalize(item)).filter(Boolean));
    const added = [...next].filter(item => !this.symbols.has(item));
    const changed = added.length > 0 || next.size !== this.symbols.size;
    this.symbols = new Set([...this.symbols, ...next]);
    if (!this.socket && changed) this.connect();
    else if (this.socket && added.length) this.send({ type: 'subscribe', symbols: [...this.symbols] });
    else if (!this.socket) this.connect();
  }
  send(payload) {
    try { this.socket?.send(JSON.stringify(payload)); } catch { /* socket closing */ }
  }
  connect() {
    if (this.socket || !this.symbols.size) return;
    this.closedByUser = false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.socket = new WebSocket(`${protocol}//${location.host}/ws/quotes`);
    this.socket.onopen = () => {
      this.attempt = 0;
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
      const delay = Math.min(30000, 1000 * 2 ** this.attempt);
      this.attempt += 1;
      status(`Live quote feed reconnecting in ${Math.round(delay / 1000)}s…`);
      setTimeout(() => this.connect(), delay);
    };
    this.socket.onerror = () => this.socket?.close();
  }
  reconnect() {
    this.socket?.close();
    this.socket = null;
    this.connect();
  }
  handle(message) {
    if (message.type === 'ping') { this.send({ type: 'pong' }); return; }
    if (message.type === 'status') { setDataBadge({ feed: 'engine', provider: message.provider, realtime: message.realtime }); return; }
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
    if (!state.replay && state.fullCandles.length) {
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
    row = document.createElement('button');
    row.type = 'button';
    row.dataset.watchSymbol = symbol;
    row.className = 'watchlist-row';
    row.addEventListener('click', () => loadSymbol(symbol));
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
  row.classList.toggle('selected', symbol === state.symbol);
  row.setAttribute('aria-label', `${symbol} ${price(current)} ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)} percent`);
}
async function refreshWatchlist() {
  clearTimeout(watchlistTimer);
  watchlistTimer = setTimeout(async () => {
    const symbols = WATCHLIST.filter(symbol => symbol !== state.symbol);
    for (const symbol of symbols) {
      if (state.watchlist.has(symbol)) continue;
      try {
        const { summary } = await fetchSummary(symbol);
        renderWatchlistItem(symbol, summary);
      } catch { renderWatchlistItem(symbol, { display_name: symbol }); }
    }
    feed.subscribe(WATCHLIST);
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
      const response = await fetch(`/api/symbols?q=${encodeURIComponent(value)}`);
      if (!response.ok) return;
      const symbols = await response.json();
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
['ema9', 'ema21', 'vwap', 'volume'].forEach(name => $(`#${name}-toggle`).addEventListener('change', syncIndicators));
$('#scale-input').addEventListener('input', event => { chart.padding = Number(event.target.value); chart.render(); });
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

// Backtesting window: the quantitative engine runs on the loaded candles while
// the chart and its drawing tools stay on the normal page.
const backtestDefaults = { fast: 9, slow: 21, feeBps: 5, slippageBps: 2, stopLoss: 0.08, takeProfit: 0.16, positionSize: 0.95 };
let backtestSettings = { ...backtestDefaults, ...loadBacktestSettings() };
let backtestLastFocus = null;
const ratio = value => Number.isFinite(value) ? Number(value).toFixed(2) : '—';
const percentOr = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const barsPerDay = () => (390 * 60) / (intervalSeconds[state.interval] || 60);

function backtestDataMode() {
  return { mode: 'historical', label: `Real market data via ${state.summary ? 'provider feed' : 'loaded candles'}` };
}

function readBacktestOptions() {
  return {
    fast: Number($('#bt-fast').value),
    slow: Number($('#bt-slow').value),
    feeBps: Number($('#bt-fees').value),
    slippageBps: Number($('#bt-slippage').value),
    stopLoss: Number($('#bt-stop').value) || null,
    takeProfit: Number($('#bt-target').value) || null,
    positionSize: Number($('#bt-size').value),
  };
}

function openBacktest() {
  backtestLastFocus = document.activeElement;
  $('#backtest-overlay').hidden = false;
  $('#backtest-toggle').setAttribute('aria-expanded', 'true');
  $('#bt-fast').value = backtestSettings.fast;
  $('#bt-slow').value = backtestSettings.slow;
  $('#bt-fees').value = backtestSettings.feeBps;
  $('#bt-slippage').value = backtestSettings.slippageBps;
  $('#bt-stop').value = backtestSettings.stopLoss ?? 0;
  $('#bt-target').value = backtestSettings.takeProfit ?? 0;
  $('#bt-size').value = backtestSettings.positionSize;
  $('#bt-size-out').textContent = `${Math.round(backtestSettings.positionSize * 100)}%`;
  document.body.classList.add('backtest-open');
  runBacktest();
  $('#bt-fast').focus();
}

function closeBacktest() {
  $('#backtest-overlay').hidden = true;
  $('#backtest-toggle').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('backtest-open');
  backtestLastFocus?.focus?.();
}

function backtestEquitySvg(result) {
  const width = 720;
  const height = 210;
  const padX = 8;
  const padY = 12;
  const values = [...result.equity.map(point => point.value), ...result.benchmarkEquity.map(point => point.value)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const x = index => padX + index / Math.max(1, result.equity.length - 1) * (width - padX * 2);
  const y = value => padY + (1 - (value - min) / range) * (height - padY * 2);
  const line = points => points.map((point, index) => `${index ? 'L' : 'M'}${x(point.index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(' ');
  const strategy = line(result.equity);
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Backtest equity curve versus buy-and-hold benchmark">
    <path d="${strategy}L${x(result.equity.at(-1).index).toFixed(1)} ${height - padY}L${padX} ${height - padY}Z" fill="rgba(140,66,232,0.14)" stroke="none"></path>
    <path d="${line(result.benchmarkEquity)}" fill="none" stroke="var(--color-muted)" stroke-width="1.4" stroke-dasharray="5 5" opacity="0.7"></path>
    <path d="${strategy}" fill="none" stroke="var(--color-accent)" stroke-width="2" stroke-linejoin="round"></path>
  </svg>
  <div class="backtest-legend"><span><i class="bt-strategy"></i>Strategy equity</span><span><i class="bt-benchmark"></i>Buy &amp; hold</span><span>Initial ${price(result.initialCapital)} → Final ${price(result.finalCapital)}</span></div>`;
}

function backtestMetricsHtml(result) {
  const metrics = [
    ['Total return', percentOr(result.totalReturn)],
    ['Benchmark', percentOr(result.benchmarkReturn)],
    ['CAGR', percentOr(result.cagr)],
    ['Sharpe', ratio(result.sharpe)],
    ['Sortino', ratio(result.sortino)],
    ['Max drawdown', percentOr(result.maxDrawdown)],
    ['Recovery factor', ratio(result.recoveryFactor)],
    ['Profit factor', ratio(result.profitFactor)],
    ['Win rate', percentOr(result.winRate)],
    ['Expectancy', percentOr(result.expectancyReturn)],
    ['Trades', String(result.totalTrades)],
    ['Exposure', percentOr(result.exposure)],
    ['VaR 95%', percentOr(result.valueAtRisk)],
    ['Losing streak', String(result.maxConsecutiveLosses)],
  ];
  const rows = result.trades.slice(-40).reverse().map(trade => `<tr>
    <td>${formatTime(trade.entryTime)}</td><td>${formatTime(trade.exitTime)}</td>
    <td>${price(trade.entryPrice)}</td><td>${price(trade.exitPrice)}</td>
    <td class="${trade.netPnl >= 0 ? 'positive' : 'negative'}">${percentOr(trade.return)}</td>
    <td>${trade.exitReason}</td></tr>`).join('');
  const tradesBlock = result.totalTrades
    ? `<details class="backtest-trades"><summary>Trade history (${result.totalTrades})</summary><div class="backtest-trade-scroll"><table><thead><tr><th>Entry</th><th>Exit</th><th>Entry</th><th>Exit</th><th>Return</th><th>Reason</th></tr></thead><tbody>${rows}</tbody></table></div></details>`
    : '<p class="backtest-empty">No crossover entries occurred on this window. Adjust the EMA pair and run again; nothing was inferred.</p>';
  const warnings = result.warnings.length ? `<ul class="backtest-warnings">${result.warnings.map(warning => `<li>${warning}</li>`).join('')}</ul>` : '';
  return `<dl class="backtest-metrics">${metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <figure class="backtest-equity">${backtestEquitySvg(result)}</figure>
    ${tradesBlock}${warnings}`;
}

function runBacktest() {
  const subject = `${state.symbol} · ${state.interval} · ${state.fullCandles.length} candles`;
  $('#backtest-subject').textContent = subject;
  const dataMode = backtestDataMode();
  $('#bt-data-note').textContent = `Signals evaluate at candle close and fill at the next open. Running on ${dataMode.label}. Not investment advice.`;
  const results = $('#bt-results');
  const options = readBacktestOptions();
  if (!Number.isFinite(options.fast) || !Number.isFinite(options.slow) || options.fast >= options.slow) {
    results.innerHTML = '<p class="backtest-error">The fast EMA must be a positive integer below the slow EMA.</p>';
    return;
  }
  try {
    const result = runEmaCrossoverBacktest(state.fullCandles, {
      ...options,
      dataMode: dataMode.mode,
      annualization: Math.max(2, Math.round(252 * barsPerDay())),
    });
    backtestSettings = options;
    saveBacktestSettings(options);
    results.innerHTML = backtestMetricsHtml(result);
    status(`Backtest on ${state.symbol} ${state.interval}: ${result.totalTrades} closed trade${result.totalTrades === 1 ? '' : 's'}, total return ${percentOr(result.totalReturn)}.`);
  } catch (error) {
    results.innerHTML = `<p class="backtest-error">${error.message} Load more candles or adjust the EMA pair.</p>`;
  }
}

$('#backtest-toggle').addEventListener('click', () => ($('#backtest-overlay').hidden ? openBacktest() : closeBacktest()));
$('#backtest-close').addEventListener('click', closeBacktest);
$('#backtest-overlay').addEventListener('pointerdown', event => { if (event.target === $('#backtest-overlay')) closeBacktest(); });
$('#backtest-form').addEventListener('submit', event => { event.preventDefault(); runBacktest(); });
$('#bt-size').addEventListener('input', event => { $('#bt-size-out').textContent = `${Math.round(Number(event.target.value) * 100)}%`; });
$('#backtest-overlay').addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeBacktest(); return; }
  if (event.key !== 'Tab') return;
  const focusable = [...$('#backtest-overlay').querySelectorAll('button, input, select, [href]')].filter(element => !element.disabled && element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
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

renderAlerts();
syncDrawings();
syncIndicators();
syncReplayControls();
countdownTimer = setInterval(updateCountdown, 1000);
loadSymbol(state.symbol);
refreshWatchlist();
setInterval(() => checkAlerts(summaryPrice(state.summary)), 15000);
