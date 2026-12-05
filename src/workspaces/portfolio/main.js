// Portfolio research workspace: allocation, risk and correlation analytics
// computed from REAL daily candles fetched through the unified market-data
// engine (/api/chart?interval=1D). Statistics come from src/research/portfolio.js
// which reuses the audited backtesting metrics (calculateMetrics,
// historicalTailRisk). No synthetic prices anywhere: if a symbol's candles
// fail to load the report says so per-symbol and the metrics only use
// symbols that actually loaded.
import { BACKEND_UNREACHABLE, apiError } from '../../charts/data.js';
import '../../../styles/terminal.css';
import { renderPortfolio } from './page.js';
import { LineChart } from '../../charts/LineChart.js';
import { buildPortfolioReport, diversificationStats } from '../../research/portfolio.js';

const $ = selector => document.querySelector(selector);
const normalize = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);
const percentOr = (value, digits = 2) => Number.isFinite(value) ? `${(value * 100).toFixed(digits)}%` : '—';
const ratioOr = value => Number.isFinite(value) ? Number(value).toFixed(2) : '—';

document.querySelector('#app').innerHTML = renderPortfolio();

const DEFAULT_ALLOCATIONS = [
  { symbol: 'SPY', weight: 60 },
  { symbol: 'QQQ', weight: 25 },
  { symbol: 'GLD', weight: 15 },
];
const state = {
  allocations: loadAllocations(),
  candles: new Map(),      // symbol -> daily candles
  providerMeta: new Map(), // symbol -> provider envelope meta
  report: null,
};
const equityChart = new LineChart($('#equity-chart'));
const drawdownChart = new LineChart($('#drawdown-chart'));
let runToken = 0;

function loadAllocations() {
  try {
    const saved = JSON.parse(localStorage.getItem('stocksai.portfolio'));
    if (Array.isArray(saved) && saved.length && saved.every(item => item?.symbol && Number.isFinite(Number(item.weight)))) return saved;
  } catch { /* fall through to defaults */ }
  return DEFAULT_ALLOCATIONS.map(item => ({ ...item }));
}
function saveAllocations() {
  try { localStorage.setItem('stocksai.portfolio', JSON.stringify(state.allocations)); } catch { /* private mode */ }
}
function setStatus(message, { busy = false } = {}) {
  const el = $('#portfolio-status');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('busy', busy);
}

function renderAllocations() {
  const body = $('#allocation-body');
  body.replaceChildren();
  if (!state.allocations.length) {
    const row = document.createElement('tr');
    row.innerHTML = '<td colspan="5" class="muted">Add at least two tickers to build a portfolio.</td>';
    body.append(row);
    $('#allocation-summary').textContent = '';
    return;
  }
  const totalWeight = state.allocations.reduce((sum, item) => sum + item.weight, 0);
  for (const item of state.allocations) {
    const row = document.createElement('tr');
    const share = totalWeight > 0 ? item.weight / totalWeight : 0;
    const meta = state.providerMeta.get(item.symbol);
    const dataLabel = state.candles.has(item.symbol)
      ? `<span class="badge badge-ok">${meta?.stale ? 'STALE' : meta?.delayed ? 'DELAYED' : 'OK'} · ${meta?.provider || 'provider'}</span>`
      : meta?.error
        ? `<span class="badge badge-error">failed</span>`
        : '<span class="badge">not loaded</span>';
    row.innerHTML = `
      <td><strong>${item.symbol}</strong></td>
      <td><input type="number" min="0" max="100" step="0.5" value="${item.weight}" data-weight-for="${item.symbol}" inputmode="decimal" aria-label="Weight for ${item.symbol}"></td>
      <td>${(share * 100).toFixed(1)}%</td>
      <td>${dataLabel}</td>
      <td><button type="button" class="row-remove" data-remove="${item.symbol}" aria-label="Remove ${item.symbol}">×</button></td>`;
    body.append(row);
  }
  $('#allocation-summary').textContent = `${state.allocations.length} asset${state.allocations.length === 1 ? '' : 's'} · raw weights sum to ${totalWeight.toFixed(1)}% (normalized on run)`;
  body.querySelectorAll('[data-weight-for]').forEach(input => input.addEventListener('change', () => {
    const symbol = input.dataset.weightFor;
    const value = Number(input.value);
    const item = state.allocations.find(entry => entry.symbol === symbol);
    if (item && Number.isFinite(value) && value >= 0) { item.weight = value; saveAllocations(); renderAllocations(); }
  }));
  body.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => {
    state.allocations = state.allocations.filter(entry => entry.symbol !== button.dataset.remove);
    state.candles.delete(button.dataset.remove);
    state.providerMeta.delete(button.dataset.remove);
    saveAllocations();
    renderAllocations();
  }));
}

async function fetchSymbolCandles(symbol, rangeDays) {
  let response;
  try {
    response = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=1D`, { cache: 'no-store' });
  } catch {
    throw Object.assign(new Error(BACKEND_UNREACHABLE), { kind: 'backend' });
  }
  if (!response.ok) throw await apiError(response, `${symbol}: market data unavailable (${response.status})`);
  const data = await response.json();
  const result = data?.chart?.result?.[0];
  if (!result) throw new Error(`${symbol}: no chart data.`);
  const quote = result.indicators?.quote?.[0] || {};
  const candles = (result.timestamp || []).map((time, index) => ({
    time,
    open: quote.open?.[index],
    high: quote.high?.[index],
    low: quote.low?.[index],
    close: quote.close?.[index],
    volume: quote.volume?.[index] || 0,
  })).filter(candle => Number.isFinite(candle.close) && Number.isFinite(candle.time));
  return { candles: candles.slice(-rangeDays - 1), meta: data.providerMeta || {} };
}

async function buildReport() {
  runToken += 1;
  const token = runToken;
  const symbols = [...new Set(state.allocations.map(item => item.symbol))].filter(Boolean);
  if (!symbols.length) { setStatus('Add at least one ticker.'); return; }
  const range = Number($('#portfolio-range').value) || 504;
  const benchmark = normalize($('#portfolio-benchmark').value) || 'SPY';
  const initialCapital = Number($('#portfolio-capital').value) || 10000;
  const loadSymbol = async symbol => {
    try {
      const { candles, meta } = await fetchSymbolCandles(symbol, range);
      if (token !== runToken) return;
      if (candles.length > 30) {
        state.candles.set(symbol, candles);
        state.providerMeta.set(symbol, meta);
      } else {
        state.candles.delete(symbol);
        state.providerMeta.set(symbol, { ...meta, error: `${candles.length} usable daily candles` });
      }
    } catch (error) {
      if (token !== runToken) return;
      state.candles.delete(symbol);
      state.providerMeta.set(symbol, { error: error.kind === 'not_found' ? 'ticker not found' : error.message.slice(0, 80), kind: error.kind });
    }
    renderAllocations();
  };
  setStatus(`Loading daily candles for ${symbols.join(', ')}…`, { busy: true });
  await Promise.all(symbols.map(loadSymbol));
  if (token !== runToken) return;
  if (!state.candles.has(benchmark)) await loadSymbol(benchmark);
  if (token !== runToken) return;
  const loaded = symbols.filter(symbol => state.candles.has(symbol));
  const missing = symbols.filter(symbol => !loaded.includes(symbol));
  if (!loaded.length) {
    const backendDown = missing.some(symbol => state.providerMeta.get(symbol)?.kind === 'backend');
    setStatus(backendDown ? BACKEND_UNREACHABLE : `No usable daily candles loaded${missing.length ? ` (${missing.join(', ')} failed)` : ''}. Check the ticker spellings.`);
    return;
  }
  const candlesBySymbol = Object.fromEntries(loaded.map(symbol => [symbol, state.candles.get(symbol)]));
  const weights = Object.fromEntries(state.allocations.filter(item => state.candles.has(item.symbol)).map(item => [item.symbol, item.weight]));
  const benchmarkLoaded = state.candles.has(benchmark) && !candlesBySymbol[benchmark];
  if (benchmarkLoaded) {
    candlesBySymbol[benchmark] = state.candles.get(benchmark);
    weights[benchmark] = 0; // aligned for comparison, excluded from allocation
  }
  let report;
  try {
    report = buildPortfolioReport(candlesBySymbol, weights, {
      initialCapital,
      benchmarkSymbol: benchmarkLoaded ? benchmark : null,
      periods: 252,
    });
  } catch (error) {
    setStatus(error.message);
    return;
  }
  state.report = report;
  renderReport(report, { benchmark, missing });
  setStatus(`Report built from ${report.observations} shared daily closes (${new Date(report.firstTime * 1000).toLocaleDateString()} – ${new Date(report.lastTime * 1000).toLocaleDateString()}).${missing.length ? ` Unavailable: ${missing.join(', ')}.` : ''}`);
}

function drawdownSeries(equity) {
  let peak = -Infinity;
  const points = [];
  for (const point of equity) {
    peak = Math.max(peak, point.value);
    points.push({ time: point.time, value: peak > 0 ? point.value / peak - 1 : 0 });
  }
  return points;
}

function benchmarkEquitySeries(report, benchmark, initialCapital) {
  const candles = state.candles.get(benchmark);
  if (!candles?.length) return null;
  const closeByTime = new Map(candles.map(candle => [candle.time, candle.close]));
  const times = report.equity.map(point => point.time).filter(time => closeByTime.has(time));
  if (times.length < 10) return null;
  const base = closeByTime.get(times[0]);
  if (!(base > 0)) return null;
  return times.map(time => ({ time, value: initialCapital * closeByTime.get(time) / base }));
}

function correlationTable(report) {
  const { symbols, correlationMatrix } = report;
  const header = `<tr><th></th>${symbols.map(symbol => `<th>${symbol}</th>`).join('')}</tr>`;
  const rows = symbols.map(a => `<tr><th>${a}</th>${symbols.map(b => {
    const value = correlationMatrix[a][b];
    const intensity = a === b ? 1 : Math.abs(value ?? 0);
    const hue = (value ?? 0) >= 0 ? 'var(--color-positive)' : 'var(--color-negative)';
    return `<td style="background: color-mix(in srgb, ${hue} ${(intensity * 26).toFixed(0)}%, transparent)">${value == null ? '—' : value.toFixed(2)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="data-table correlation"><thead>${header}</thead><tbody>${rows}</tbody></table>`;
}

function renderReport(report, { benchmark, missing = [] }) {
  renderAllocations();
  const initialCapital = Number($('#portfolio-capital').value) || 10000;
  // Equity + drawdown charts. The benchmark curve is rebuilt on the same
  // shared timestamps from its real daily closes (never invented).
  const benchmarkEquity = benchmarkEquitySeries(report, benchmark, initialCapital);
  equityChart.setData([
    { points: report.equity.map(point => ({ time: point.time, value: point.value })), color: 'var(--color-accent)', label: 'Portfolio', fill: true },
    ...(benchmarkEquity ? [{ points: benchmarkEquity, color: 'var(--color-muted)', label: benchmark, dashed: true }] : []),
  ], { currency: true });
  drawdownChart.setData([
    { points: drawdownSeries(report.equity), color: 'var(--color-negative)', label: 'Drawdown', fill: true },
  ]);
  $('#equity-note').textContent = `${report.symbols.filter(symbol => (report.weights[symbol] ?? 0) > 0).join(' · ')}${benchmarkEquity ? ` vs ${benchmark}` : ''}`;
  // Risk metrics (from the audited backtesting metrics via buildPortfolioReport).
  const metrics = report.metrics;
  const riskRows = [
    ['Total return', percentOr(metrics.totalReturn)],
    ['CAGR', percentOr(metrics.cagr)],
    ['Volatility (ann.)', percentOr(metrics.volatility)],
    ['Sharpe', ratioOr(metrics.sharpe)],
    ['Sortino', ratioOr(metrics.sortino)],
    ['Max drawdown', percentOr(-Math.abs(metrics.maxDrawdown))],
    ['Calmar', ratioOr(metrics.calmar)],
    ['VaR 95% (daily)', percentOr(-Math.abs(report.tailRisk.valueAtRisk))],
    ['CVaR 95% (daily)', percentOr(-Math.abs(report.tailRisk.conditionalValueAtRisk))],
    ['Final value', `$${report.finalCapital.toFixed(0)}`],
  ];
  $('#risk-metrics').innerHTML = riskRows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  $('#risk-observations').textContent = `${report.observations} daily closes`;
  $('#risk-caveats').textContent = report.caveats.join(' ');
  // Positions (allocated assets only; the zero-weight benchmark row is hidden).
  const riskBySymbol = Object.fromEntries(report.riskContributions.map(item => [item.symbol, item.shareOfRisk]));
  $('#positions-body').innerHTML = report.positions.filter(position => position.weight > 0).map(position => `<tr>
    <td><strong>${position.symbol}</strong></td>
    <td>${percentOr(position.weight, 1)}</td>
    <td class="${position.totalReturn >= 0 ? 'positive' : 'negative'}">${percentOr(position.totalReturn)}</td>
    <td>${percentOr(position.volatility)}</td>
    <td>${ratioOr(position.sharpe)}</td>
    <td>${percentOr(-Math.abs(position.maxDrawdown))}</td>
    <td>${percentOr(-Math.abs(position.valueAtRisk))}</td>
    <td class="${position.contribution >= 0 ? 'positive' : 'negative'}">${percentOr(position.contribution)}</td>
    <td>${percentOr(riskBySymbol[position.symbol])}</td>
  </tr>`).join('');
  // Correlation over the full aligned universe (the benchmark row is a useful
  // cross-check), diversification over the allocated symbols only so the
  // zero-weight benchmark cannot skew concentration stats.
  $('#correlation-holder').innerHTML = correlationTable(report);
  const allocationSymbols = report.symbols.filter(symbol => (report.weights[symbol] ?? 0) > 0);
  const subset = matrix => Object.fromEntries(allocationSymbols.map(a => [a, Object.fromEntries(allocationSymbols.map(b => [b, matrix[a][b]]))]));
  const div = diversificationStats(
    Object.fromEntries(allocationSymbols.map(symbol => [symbol, report.weights[symbol]])),
    subset(report.covarianceMatrix),
    subset(report.correlationMatrix),
    allocationSymbols,
  );
  $('#diversification-metrics').innerHTML = [
    ['Effective positions', Number.isFinite(div.effectivePositions) ? div.effectivePositions.toFixed(2) : '—'],
    ['HHI concentration', Number.isFinite(div.hhi) ? div.hhi.toFixed(3) : '—'],
    ['Avg pair correlation', div.averagePairCorrelation == null ? '—' : div.averagePairCorrelation.toFixed(2)],
    ['Diversification ratio', Number.isFinite(div.diversificationRatio) ? div.diversificationRatio.toFixed(2) : div.portfolioVolatility === 0 ? '∞' : '—'],
    ['Portfolio volatility', percentOr(div.portfolioVolatility)],
  ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  // Benchmark.
  const bench = report.benchmark;
  $('#benchmark-metrics').innerHTML = bench ? [
    [`Beta vs ${benchmark}`, ratioOr(bench.beta)],
    [`Alpha vs ${benchmark} (ann.)`, percentOr(bench.alpha)],
    ['Correlation', ratioOr(bench.correlation)],
    ['Tracking error (ann.)', percentOr(bench.trackingError)],
    ['Portfolio return', percentOr(bench.portfolioTotalReturn)],
    [`${benchmark} return`, percentOr(bench.benchmarkTotalReturn)],
  ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')
    : `<div><dt>Benchmark</dt><dd>${benchmark} data unavailable</dd></div>`;
  if (missing.length) setStatus(`Report built. Unavailable symbols: ${missing.join(', ')}.`, { busy: false });
}

function addSymbol(symbol, weight) {
  const normalized = normalize(symbol);
  if (!normalized) return;
  if (state.allocations.some(item => item.symbol === normalized)) {
    setStatus(`${normalized} is already in the portfolio.`);
    return;
  }
  state.allocations.push({ symbol: normalized, weight: Number.isFinite(weight) && weight > 0 ? weight : 25 });
  saveAllocations();
  renderAllocations();
  setStatus(`${normalized} added. Run the report to include it.`);
}

$('#allocation-form').addEventListener('submit', event => {
  event.preventDefault();
  addSymbol($('#alloc-symbol').value, Number($('#alloc-weight').value));
  $('#alloc-symbol').value = '';
});
$('#portfolio-run').addEventListener('click', () => buildReport().catch(error => setStatus(error.message)));
$('#portfolio-reset').addEventListener('click', () => {
  state.allocations = DEFAULT_ALLOCATIONS.map(item => ({ ...item }));
  state.candles.clear();
  state.providerMeta.clear();
  saveAllocations();
  renderAllocations();
  setStatus('Portfolio reset to the default research basket.');
});
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); buildReport().catch(error => setStatus(error.message)); }
});

// Symbol search suggestions (same endpoint as the terminal).
let searchTimer;
$('#alloc-symbol').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const value = normalize($('#alloc-symbol').value);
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
    } catch { /* suggestions are optional */ }
  }, 220);
});

renderAllocations();
setStatus('Ready. Press "Build report" to fetch daily candles and compute risk metrics.');
