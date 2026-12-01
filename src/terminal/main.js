import '../../styles/terminal.css';
import { renderTerminal } from './page.js';
import { TerminalChart } from '../charts/TerminalChart.js';
import { fetchMarketChart, createIllustrativeCandles } from '../charts/data.js';
import { intervalSeconds, technicalSnapshot } from '../charts/math.js';
import { AIAnalysis } from '../ai/AIAnalysis.js';
import { loadDrawings, saveDrawings, loadAlerts, saveAlerts } from './storage.js';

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
function renderSummary(summary, { fallback = false } = {}) {
  state.summary = summary;
  const last = state.fullCandles.at(-1);
  const current = summaryPrice(summary);
  const previous = Number(summary.regular_market_previous_close ?? summary.previous_close ?? state.fullCandles.at(-2)?.close ?? current);
  const change = current - previous;
  const percentage = previous ? change / previous * 100 : 0;
  $('#quote-symbol').textContent = state.symbol;
  
  // Show if data is illustrative
  const displayName = summary.display_name || summary.short_name || summary.long_name || state.symbol;
  if (summary.is_illustrative) {
    $('#quote-name').textContent = `${displayName} (Illustrative)`;
  } else {
    $('#quote-name').textContent = displayName;
  }
  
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
  
  // Update market state indicator
  let marketStateText = marketSession().label;
  if (fallback || summary.is_illustrative) {
    marketStateText = 'Illustrative Data';
    $('#market-state').classList.add('illustrative');
  } else {
    $('#market-state').classList.remove('illustrative');
  }
  $('#market-state').textContent = marketStateText;
  
  $('#quote-range').textContent = state.interval;
  updateCountdown();
  renderWatchlistItem(state.symbol, { ...summary, current_price: current, previous_close: previous, display_name: $('#quote-name').textContent });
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
  if (!response.ok) throw new Error('Summary feed unavailable');
  const body = await response.json();
  return body.result || body;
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
    const result = await fetchMarketChart(normalized, state.interval, state.request.signal);
    state.fullCandles = result;
    state.candles = state.fullCandles;
    chart.setData(state.candles, true);
    syncDrawings();
    if (!state.fullCandles.length) throw new Error(`No chart candles are available for ${normalized}.`);
    
    // Check if we're using illustrative data
    const isIllustrative = result.providerMeta?.provider === 'illustrative' || result.is_illustrative;
    
    try {
      const summary = await fetchSummary(normalized, state.request.signal);
      // If we got illustrative data but have a real summary, mark it
      if (isIllustrative && summary) {
        summary.is_illustrative = true;
      }
      renderSummary(summary, { fallback: isIllustrative });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      const fallbackSummary = summaryFromCandles();
      fallbackSummary.is_illustrative = true;
      renderSummary(fallbackSummary, { fallback: true });
      status(`${normalized} chart loaded. Using illustrative data - all providers unavailable.`);
    }
    clearError();
    ai.reset();
    startRefresh();
    const url = new URL(location.href);
    url.searchParams.set('symbol', state.symbol);
    url.searchParams.set('interval', state.interval);
    history.replaceState(null, '', url);
    
    const session = marketSession();
    if (isIllustrative) {
      status(`${normalized} loaded with illustrative data (all providers unavailable). Chart is fully functional.`);
    } else if (session.live) {
      status(`${normalized} loaded. Latest provider data refreshes every 15 seconds.`);
    } else {
      status(`${normalized} loaded. ${session.label}; showing latest available candles.`);
    }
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
      const [candles, summary] = await Promise.all([fetchMarketChart(state.symbol, state.interval), fetchSummary(state.symbol)]);
      state.fullCandles = candles;
      state.candles = candles;
      chart.setData(candles);
      
      // Check if we're using illustrative data
      const isIllustrative = candles.providerMeta?.provider === 'illustrative' || candles.is_illustrative;
      if (isIllustrative && summary) {
        summary.is_illustrative = true;
      }
      
      renderSummary(summary, { fallback: isIllustrative });
      
      const session = marketSession();
      if (isIllustrative) {
        status(`${state.symbol} updated with illustrative data (providers unavailable).`);
      } else if (session.live) {
        status(`${state.symbol} updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.`);
      }
    } catch {
      status(`Waiting to reconnect ${state.symbol} market data.`);
    }
  }, 15000);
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
    const symbols = ['SPY', 'QQQ', 'DIA', 'AAPL', 'NVDA', 'MSFT', 'TSLA'].filter(symbol => symbol !== state.symbol);
    for (const symbol of symbols) {
      if (state.watchlist.has(symbol)) continue;
      try { renderWatchlistItem(symbol, await fetchSummary(symbol)); }
      catch { renderWatchlistItem(symbol, { display_name: symbol }); }
    }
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
    
    const isIllustrative = compareData.providerMeta?.provider === 'illustrative' || compareData.is_illustrative;
    if (isIllustrative) {
      status(`${symbol} comparison loaded with illustrative data (providers unavailable).`);
    } else {
      status(`${symbol} comparison normalized to ${state.symbol}'s visible price scale.`);
    }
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
document.addEventListener('visibilitychange', () => { if (!document.hidden && !state.replay) loadSymbol(state.symbol, { silent: true }); });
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
