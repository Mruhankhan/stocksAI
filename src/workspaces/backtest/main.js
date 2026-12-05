// StocksAI Backtesting Terminal — controller.
// Owns the shared state (strategy, loaded data, last result) and wires the
// eight workspaces together so a configuration flows from the builder to the
// backtest, analytics, optimisation, replay and paper trading without being
// re-entered. Engine code lives in src/quant (no DOM); views render only.
import '../../../styles/terminal.css';
import '../../shell/shell.css';
import '../../../styles/backtest.css';
import { mountShell } from '../../shell/shell.js';
import { renderBacktestTerminal, TABS } from './page.js';
import { DAILY_FAMILY, loadCandles, loadQuote, searchSymbols } from './data.js';
import { $, $$, dateOf, escapeHtml, money, pct, price } from './ui.js';
import * as store from './store.js';
import { cloneStrategy, conditionLabel as conditionText, defaultStrategy, validateStrategy, warmupBars } from '../../quant/strategy.js';
import { runStrategyBacktest } from '../../quant/backtest.js';
import { analyzeBacktest } from '../../quant/analytics.js';
import { fingerprint } from '../../quant/hash.js';
import { isRegularSession } from '../../quant/time.js';
import { mountStrategy } from './views/strategy.js';
import { mountExplorer } from './views/explorer.js';
import { mountBacktest } from './views/backtest.js';
import { mountReplay } from './views/replay.js';
import { mountAnalytics } from './views/analytics.js';
import { mountRisk } from './views/risk.js';
import { mountOptimize } from './views/optimize.js';
import { mountPaper } from './views/paper.js';

document.querySelector('#app').innerHTML = renderBacktestTerminal();
mountShell({ workspace: 'backtest' });

const params = new URLSearchParams(location.search);
const listeners = new Map();
const MARKET_FIELDS = ['symbol', 'interval', 'start', 'end'];

function initialStrategy() {
  const draft = store.loadDraft();
  const base = draft && !validateStrategy(draft).errors.some(error => /symbol|Timeframe/.test(error)) ? draft : defaultStrategy(params.get('symbol')?.toUpperCase() || 'AAPL');
  const symbol = params.get('symbol')?.toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
  const interval = params.get('interval');
  if (symbol && symbol !== base.symbol) base.symbol = symbol;
  if (interval && ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'].includes(interval) && interval !== base.interval) {
    base.interval = interval;
    if (!DAILY_FAMILY.has(interval)) { base.start = ''; base.end = ''; }
  }
  return base;
}

const state = {
  strategy: initialStrategy(),
  data: null,          // { candles, meta, tradeStart, key }
  dataError: null,
  loading: false,
  quote: null,
  result: null,        // engine result
  analytics: null,
  fingerprint: null,
  runState: 'idle',
  tab: TABS.some(tab => tab.key === params.get('tab')) ? params.get('tab') : (store.loadUi().tab || 'strategy'),
  exchange: null,
};

const app = {
  state,
  on(event, handler) { if (!listeners.has(event)) listeners.set(event, []); listeners.get(event).push(handler); },
  emit(event, payload) { (listeners.get(event) || []).forEach(handler => { try { handler(payload); } catch (error) { console.error(error); } }); },
  toast,
  confirm: confirmDialog,
  switchTab,
  run: runBacktest,
  reload: () => loadData(true),
  intraday: () => !DAILY_FAMILY.has(state.strategy.interval),
  /** Update the strategy. Market fields trigger a data reload; a changed strategy invalidates the last result. */
  setStrategy(next, { silent = false } = {}) {
    const previous = state.strategy;
    state.strategy = typeof next === 'function' ? next(cloneStrategy(previous)) : next;
    store.saveDraft(state.strategy);
    const marketChanged = MARKET_FIELDS.some(key => previous[key] !== state.strategy[key]);
    if (state.result) setRunState('stale');
    renderRail();
    renderHeader();
    if (!silent) app.emit('strategy', state.strategy);
    if (marketChanged) loadData();
  },
};

// ---------------------------------------------------------------- data
let loadController = null;
function rangeForLoad(strategy) {
  if (!DAILY_FAMILY.has(strategy.interval) || !strategy.start) return { start: strategy.start, end: strategy.end };
  // Load extra history before the start date so indicators are warmed up
  // with real past bars (never future ones).
  const bars = warmupBars(strategy) + 5;
  const daysPerBar = strategy.interval === '1W' ? 7 : strategy.interval === '1M' ? 31 : 1.5;
  const start = new Date(`${strategy.start}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - Math.ceil(bars * daysPerBar) - 7);
  return { start: start.toISOString().slice(0, 10), end: strategy.end };
}

async function loadData(force = false) {
  const strategy = state.strategy;
  const range = rangeForLoad(strategy);
  const key = `${strategy.symbol}|${strategy.interval}|${range.start || ''}|${range.end || ''}`;
  if (!force && state.data?.key === key) return state.data;
  loadController?.abort();
  loadController = new AbortController();
  const signal = loadController.signal;
  state.loading = true;
  state.dataError = null;
  renderHeader();
  app.emit('loading', true);
  try {
    const { candles, meta } = await loadCandles({ symbol: strategy.symbol, interval: strategy.interval, start: range.start, end: range.end }, signal);
    const startTime = strategy.start ? Date.parse(`${strategy.start}T00:00:00Z`) / 1000 : null;
    let tradeStart = startTime ? candles.findIndex(candle => candle.time >= startTime) : Math.min(candles.length - 1, warmupBars(strategy));
    if (tradeStart < 0) tradeStart = candles.length - 1;
    state.data = { candles, meta, tradeStart, key };
    state.loading = false;
    renderHeader();
    app.emit('data', state.data);
    refreshQuote();
    return state.data;
  } catch (error) {
    if (error.name === 'AbortError') return null;
    state.loading = false;
    state.data = null;
    state.dataError = error;
    renderHeader();
    app.emit('data', null);
    return null;
  }
}

async function refreshQuote() {
  const symbol = state.strategy.symbol;
  try {
    const quote = await loadQuote(symbol);
    if (symbol !== state.strategy.symbol) return;
    state.quote = quote;
  } catch {
    state.quote = null;
  }
  renderHeader();
}

// ---------------------------------------------------------------- backtest
function setRunState(next, text) {
  state.runState = next;
  const el = $('#bt-run-status');
  el.dataset.state = next;
  el.textContent = text || { idle: 'Not run', running: 'Running…', done: 'Results current', stale: 'Settings changed — rerun', error: 'Run failed' }[next];
}

async function runBacktest({ switchTo = 'backtest' } = {}) {
  const { errors } = validateStrategy(state.strategy);
  if (errors.length) {
    setRunState('error', 'Fix strategy errors');
    toast(errors[0], 'error');
    switchTab('strategy');
    return null;
  }
  setRunState('running');
  const data = await loadData();
  if (!data) { setRunState('error', 'No data'); toast(state.dataError?.message || 'Historical data is unavailable for this selection.', 'error'); return null; }
  // Yield so the "Running…" state paints before the synchronous engine run.
  await new Promise(resolve => setTimeout(resolve, 16));
  try {
    const strategy = cloneStrategy(state.strategy);
    let benchmarkCandles = null;
    const benchmarkSymbol = (strategy.benchmark || '').toUpperCase();
    if (benchmarkSymbol && benchmarkSymbol !== strategy.symbol) {
      try {
        const range = rangeForLoad(strategy);
        benchmarkCandles = (await loadCandles({ symbol: benchmarkSymbol, interval: strategy.interval, start: range.start, end: range.end })).candles;
      } catch (error) {
        toast(`Benchmark ${benchmarkSymbol} unavailable (${error.message}); comparing with buy & hold of ${strategy.symbol}.`, 'warn');
      }
    }
    const result = runStrategyBacktest(data.candles, strategy, { tradeStart: data.tradeStart, benchmarkCandles, benchmarkSymbol: benchmarkCandles ? benchmarkSymbol : null });
    result.dataMeta = data.meta;
    const analytics = analyzeBacktest(result);
    const print = await fingerprint(strategy, result.candles, result.engineVersion);
    state.result = result;
    state.analytics = analytics;
    state.fingerprint = print;
    store.saveExperiment({
      runId: print.runId,
      configHash: print.configHash,
      dataHash: print.dataHash,
      createdAt: new Date().toISOString(),
      strategy,
      data: { provider: data.meta.provider, adjusted: data.meta.adjusted, freshness: data.meta.freshness, bars: result.window.bars, startTime: result.window.startTime, endTime: result.window.endTime },
      summary: analytics.summary && Object.fromEntries(Object.entries(analytics.summary).filter(([, value]) => typeof value === 'number' || value === null)),
      benchmark: analytics.benchmark ? { label: analytics.benchmark.label, totalReturn: analytics.benchmark.totalReturn } : null,
      equity: store.downsample(result.equity.map(point => ({ time: point.time, value: point.equity }))),
    });
    setRunState('done');
    renderRail();
    app.emit('result', result);
    if (switchTo && state.tab !== switchTo && ['strategy', 'explorer'].includes(state.tab)) switchTab(switchTo);
    toast(`Backtest complete: ${result.trades.length} trades, ${pct(analytics.summary.totalReturn)} total return.`);
    return result;
  } catch (error) {
    console.error(error);
    setRunState('error');
    toast(error.message, 'error');
    return null;
  }
}

// ---------------------------------------------------------------- header / rail
function renderHeader() {
  const { strategy, data, quote } = state;
  $('#bt-ticker').textContent = strategy.symbol;
  if (document.activeElement !== $('#bt-symbol')) $('#bt-symbol').value = strategy.symbol;
  $('#bt-interval').value = strategy.interval;
  const summary = quote?.summary;
  $('#bt-exchange').textContent = state.exchange || summary?.full_exchange_name || '—';
  const badge = $('#data-provider');
  badge.className = 'data-provider';
  if (state.loading) {
    badge.textContent = 'LOADING…';
  } else if (state.dataError) {
    badge.textContent = 'UNAVAILABLE';
    badge.classList.add('feed-offline');
  } else if (data) {
    const meta = data.meta;
    const label = meta.freshness === 'historical' ? 'HISTORICAL' : meta.stale ? 'STALE' : (meta.freshness || 'DELAYED').toUpperCase();
    badge.textContent = `${label} · ${meta.provider}`;
    badge.classList.add(meta.stale ? 'feed-stale' : meta.freshness === 'live' ? 'feed-live' : 'feed-delayed');
    badge.title = `${meta.source}${meta.adjusted ? ', split/dividend adjusted' : ', unadjusted'}`;
  }
  const last = data?.candles.at(-1);
  if (summary?.current_price) {
    $('#bt-price').textContent = price(summary.current_price);
    const change = summary.previous_close ? summary.current_price / summary.previous_close - 1 : null;
    $('#bt-price-note').innerHTML = `${change === null ? '' : `<span class="${change >= 0 ? 'positive' : 'negative'}">${pct(change)}</span> `}${escapeHtml(quote.meta?.freshness || 'delayed')}`;
  } else if (last) {
    $('#bt-price').textContent = price(last.close);
    $('#bt-price-note').textContent = `last close ${dateOf(last.time, app.intraday())}`;
  } else {
    $('#bt-price').textContent = '—';
    $('#bt-price-note').textContent = '';
  }
  $('#bt-coverage').textContent = data
    ? `${dateOf(data.candles[0].time, false)} → ${dateOf(last.time, false)} · ${data.candles.length.toLocaleString()} bars`
    : state.loading ? 'Loading history…' : state.dataError ? 'No data' : '—';
  $('#bt-coverage').title = data ? `${data.meta.coverageNote}. ${data.meta.adjusted ? 'Adjusted for splits and dividends.' : 'Not dividend-adjusted.'}` : '';
  const open = isRegularSession(Date.now() / 1000);
  $('#market-state').textContent = open ? 'Regular session' : 'Market closed';
  document.title = `${strategy.symbol} · Backtesting terminal · StocksAI`;
}

function ruleText(rule) {
  if (!rule?.conditions?.length) return '<em>none</em>';
  return rule.conditions.map(condition => escapeHtml(conditionText(condition))).join(` <b>${rule.logic}</b> `);
}

function renderRail() {
  const s = state.strategy;
  $('#bt-rail-name').textContent = s.name || 'Untitled strategy';
  const sides = s.direction === 'both' ? ['long', 'short'] : [s.direction];
  const sizing = s.sizing.mode === 'riskPct' ? `${s.sizing.value}% equity at risk per trade` : s.sizing.mode === 'equityPct' ? `${s.sizing.value}% of equity per position` : `${money(s.sizing.value)} per position`;
  const result = state.result && state.analytics;
  $('#bt-rail-body').innerHTML = `
    <dl class="bt-rail-list">
      <div><dt>Market</dt><dd>${escapeHtml(s.symbol)} · ${escapeHtml(s.interval)} · ${escapeHtml(s.direction)}</dd></div>
      <div><dt>Range</dt><dd>${escapeHtml(s.start || 'provider start')} → ${escapeHtml(s.end || 'latest')}</dd></div>
      ${sides.map(side => `<div><dt>${side === 'long' ? 'Long' : 'Short'} entry</dt><dd>${ruleText(s.rules[`${side}Entry`])}</dd></div><div><dt>${side === 'long' ? 'Long' : 'Short'} exit</dt><dd>${ruleText(s.rules[`${side}Exit`])}</dd></div>`).join('')}
      <div><dt>Risk</dt><dd>SL ${s.risk.stopLossPct || 'off'}${s.risk.stopLossPct ? '%' : ''} · TP ${s.risk.takeProfitPct || 'off'}${s.risk.takeProfitPct ? '%' : ''} · trail ${s.risk.trailingStopPct || 'off'}${s.risk.trailingStopPct ? '%' : ''} · max ${s.risk.maxPositions} pos.</dd></div>
      <div><dt>Sizing</dt><dd>${escapeHtml(sizing)} · capital ${money(s.capital.initial)}</dd></div>
      <div><dt>Costs</dt><dd>${s.costs.commissionBps} bps comm. · ${s.costs.slippageBps} bps slip · ${s.costs.spreadBps} bps spread · fill ${s.execution.fill === 'close' ? 'signal close' : 'next open'}</dd></div>
      <div><dt>Benchmark</dt><dd>${escapeHtml(s.benchmark || `${s.symbol} buy & hold`)}</dd></div>
    </dl>
    ${result ? `<div class="bt-rail-result"><span>Last run</span><strong class="${state.analytics.summary.totalReturn >= 0 ? 'positive' : 'negative'}">${pct(state.analytics.summary.totalReturn)}</strong><span>${state.result.trades.length} trades · id ${escapeHtml(state.fingerprint?.runId || '')}</span></div>` : ''}`;
}

// ---------------------------------------------------------------- tabs / feedback
function switchTab(key) {
  if (!TABS.some(tab => tab.key === key)) return;
  state.tab = key;
  store.saveUi({ ...store.loadUi(), tab: key });
  $$('#bt-tabs [role="tab"]').forEach(button => {
    const active = button.dataset.tab === key;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
  $$('.bt-panel').forEach(panel => { panel.hidden = panel.id !== `panel-${key}`; });
  document.body.dataset.btTab = key;
  const url = new URL(location.href);
  url.searchParams.set('tab', key);
  url.searchParams.set('symbol', state.strategy.symbol);
  url.searchParams.set('interval', state.strategy.interval);
  history.replaceState(null, '', url);
  app.emit('show', key);
}

let toastTimer = null;
function toast(message, kind = 'info') {
  const el = $('#bt-toast');
  el.textContent = message;
  el.dataset.kind = kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 7000 : 4000);
}

function confirmDialog(text, okLabel = 'Confirm') {
  const dialog = $('#bt-dialog');
  $('#bt-dialog-text').textContent = text;
  $('#bt-dialog-ok').textContent = okLabel;
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    dialog.showModal();
  });
}

// ---------------------------------------------------------------- wiring
$('#bt-tabs').addEventListener('click', event => {
  const button = event.target.closest('[role="tab"]');
  if (button) switchTab(button.dataset.tab);
});
$('#bt-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const keys = TABS.map(tab => tab.key);
  let index = keys.indexOf(state.tab);
  if (event.key === 'ArrowLeft') index = (index - 1 + keys.length) % keys.length;
  if (event.key === 'ArrowRight') index = (index + 1) % keys.length;
  if (event.key === 'Home') index = 0;
  if (event.key === 'End') index = keys.length - 1;
  switchTab(keys[index]);
  $(`#tab-${keys[index]}`).focus();
});
$('#bt-symbol-form').addEventListener('submit', event => {
  event.preventDefault();
  const symbol = $('#bt-symbol').value.trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
  if (!symbol) return;
  const option = [...$('#bt-symbol-options').options].find(item => item.value === symbol);
  state.exchange = option?.dataset.exchange || null;
  state.quote = null;
  app.setStrategy(strategy => ({ ...strategy, symbol }));
  $('#bt-symbol').blur();
});
let symbolSearch = null;
$('#bt-symbol').addEventListener('input', event => {
  const query = event.target.value.trim();
  clearTimeout(symbolSearch);
  if (query.length < 1) return;
  symbolSearch = setTimeout(async () => {
    const results = await searchSymbols(query).catch(() => []);
    $('#bt-symbol-options').innerHTML = results.slice(0, 12).map(item => `<option value="${escapeHtml(item.symbol)}" data-exchange="${escapeHtml(item.exchange || '')}">${escapeHtml(item.description || '')}</option>`).join('');
  }, 200);
});
$('#bt-interval').addEventListener('change', event => {
  const interval = event.target.value;
  // Intraday history is a recent provider window, so daily date bounds are cleared.
  app.setStrategy(strategy => ({ ...strategy, interval, start: DAILY_FAMILY.has(interval) ? (strategy.start || '2015-01-01') : '', end: DAILY_FAMILY.has(interval) ? strategy.end : '' }));
});
$('#bt-run').addEventListener('click', () => runBacktest());
$('#bt-save').addEventListener('click', () => {
  const saved = store.saveStrategy(state.strategy);
  app.setStrategy(saved, { silent: true });
  app.emit('library');
  toast(`Saved "${saved.name}".`);
});
$('#bt-open-paper').addEventListener('click', () => switchTab('paper'));
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); runBacktest(); }
});

const views = [
  mountStrategy($('#panel-strategy'), app),
  mountExplorer($('#panel-explorer'), app),
  mountBacktest($('#panel-backtest'), app),
  mountReplay($('#panel-replay'), app),
  mountAnalytics($('#panel-analytics'), app),
  mountRisk($('#panel-risk'), app),
  mountOptimize($('#panel-optimize'), app),
  mountPaper($('#panel-paper'), app),
];
window.__stocksaiBacktest = { app, views };

renderHeader();
renderRail();
// On narrow screens the strategy summary starts collapsed so the workspace is visible first.
if (matchMedia('(max-width: 900px)').matches) $('#bt-rail-details').open = false;
switchTab(state.tab);
loadData();
setInterval(() => { if (!document.hidden) refreshQuote(); }, 60000);
