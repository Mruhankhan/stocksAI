import { mountGridResizing } from '#components/grid-panel-resize.js';
// Portfolio research workspace: allocation, risk and correlation analytics
// computed from REAL daily candles fetched through the unified market-data
// engine (fetchMarketChart, /api/chart?interval=1D). Statistics come from frontend/lib/portfolio.js
// which reuses the audited backtesting metrics (calculateMetrics,
// historicalTailRisk). No synthetic prices anywhere: if a symbol's candles
// fail to load the report says so per-symbol and the metrics only use
// symbols that actually loaded.
import { BACKEND_UNREACHABLE, fetchMarketChart, fetchSummary, searchSymbols } from '#services/market-data.js';
import '#app/shell/shell.css';
import '#styles/tokens.css';
import '#styles/base.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import { mountShell } from '#app/shell/shell.js';
import { mountAllocation, mountCorrelation, allocationGroups, loadAllocations, DEFAULT_ALLOCATIONS } from '#components/allocation.js';
import './portfolio.css';
import { renderPortfolio, setupPanels } from './page.js';
import { LineChart } from '#components/charts/LineChart.js';
import { buildPortfolioReport, diversificationStats } from '#lib/portfolio.js';

const $ = selector => document.querySelector(selector);
const normalize = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);
const percentOr = (value, digits = 2) => Number.isFinite(value) ? `${(value * 100).toFixed(digits)}%` : '—';
const ratioOr = value => Number.isFinite(value) ? Number(value).toFixed(2) : '—';

document.querySelector('#app').innerHTML = renderPortfolio();
mountShell({ workspace: 'portfolio' });

setupPanels($('.pf-work'));
const state = {
  allocations: loadAllocations(),
  candles: new Map(),      // symbol -> daily candles
  providerMeta: new Map(), // symbol -> provider envelope meta
  report: null,
};
const equityChart = new LineChart($('#equity-chart'));
const drawdownChart = new LineChart($('#drawdown-chart'));
let runToken = 0;


let clearAllocation;
let clearMatrix;
const classifications = new Map();

function renderExposure() {
  const items = state.allocations.map(({ symbol, weight }) => ({
    symbol, weight, ...classifications.get(symbol),
  }));
  clearAllocation?.();
  const capital = $('#portfolio-capital');
  clearAllocation = mountAllocation($('#pf-ring'), items, capital.validity.valid ? capital.valueAsNumber : null);
  const sectors = $('#pf-sectors');
  sectors.replaceChildren();
  const groups = allocationGroups(items, 'sector');
  if (!items.some(item => item.weight > 0 && item.sector)) {
    sectors.textContent = 'No provider sector classifications available. Fund holdings are not inferred.';
    return;
  }
  const tree = document.createElement('div');
  tree.className = 'pf-tree';
  // Binary partition along the longest axis. Every area is a normalized weight.
  function place(rows, x, y, w, h) {
    if (rows.length === 1) {
      const [row] = rows;
      const tile = document.createElement('span');
      Object.assign(tile.style, { left: x + '%', top: y + '%', width: w + '%', height: h + '%' });
      tile.style.setProperty('--tile', row.color);
      tile.textContent = row.label + ' ' + percentOr(row.share, 1);
      tile.title = tile.textContent + ' / ' + row.members.join(', ');
      tree.append(tile);
      return;
    }
    const sum = rows.reduce((total, row) => total + row.share, 0);
    let split = 1;
    let fraction = rows[0].share / sum;
    while (split < rows.length - 1 && fraction < .5) fraction += rows[split++].share / sum;
    const a = rows.slice(0, split);
    const b = rows.slice(split);
    if (w * 2 >= h) {
      place(a, x, y, w * fraction, h);
      place(b, x + w * fraction, y, w * (1 - fraction), h);
    } else {
      place(a, x, y, w, h * fraction);
      place(b, x, y + h * fraction, w, h * (1 - fraction));
    }
  }
  place(groups, 0, 0, 100, 100);
  sectors.append(tree, 'Provider categories by target weight. No fund look-through.');
}

function clearReport() {
  runToken++;
  state.report = null;
  clearMatrix?.();
  $('#correlation-holder').textContent = 'Build a report to compare daily returns on shared dates.';
  $('#pf-equity-content').hidden = true;
  $('.pf-placeholder').hidden = false;
  $('#risk-observations').textContent = '';
  $('#risk-caveats').textContent = 'At least 21 shared daily returns are required. Unavailable assets are excluded.';
  $('#positions-body').innerHTML = '<tr><td colspan="9">Build a report for individual returns and risk.</td></tr>';
  for (const [id, description] of [['risk', 'volatility and drawdown'], ['diversification', 'concentration and shared risk'], ['benchmark', 'relative performance']]) {
    $('#' + id + '-metrics').innerHTML = `<div><dt>Build a report to measure ${description}.</dt></div>`;
  }
}

function changed() {
  clearReport();
  saveAllocations();
  renderAllocations();
  setStatus('Inputs changed. Build the report to update historical results.');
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

function renderAllocations(refresh = true) {
  if (refresh) renderExposure();
  const body = $('#allocation-body');
  body.replaceChildren();
  if (!state.allocations.length) {
    const row = document.createElement('tr');
    row.innerHTML = '<td colspan="5" class="muted">Add a ticker to build a portfolio.</td>';
    body.append(row);
    $('#allocation-summary').textContent = $('#pf-weight-note').textContent = '';
    return;
  }
  const totalWeight = state.allocations.reduce((sum, item) => sum + item.weight, 0);
  for (const item of state.allocations) {
    const row = document.createElement('tr');
    const share = totalWeight > 0 ? item.weight / totalWeight : 0;
    const meta = state.providerMeta.get(item.symbol);
    const dataLabel = state.candles.has(item.symbol)
      ? [meta?.provider || 'Loaded', meta?.stale ? 'stale' : meta?.delayed ? 'delayed' : meta?.cached ? 'cached' : ''].filter(Boolean).join(' ')
      : meta?.error ? 'Failed' : 'Pending';
    row.innerHTML = `
      <td><strong>${item.symbol}</strong></td>
      <td><input type="number" min="0" max="100" step="any" required value="${item.weight}" data-weight-for="${item.symbol}" inputmode="decimal" aria-label="Weight for ${item.symbol}"></td>
      <td>${(share * 100).toFixed(1)}%</td>
      <td></td>
      <td><button type="button" class="row-remove" data-remove="${item.symbol}" aria-label="Remove ${item.symbol}">×</button></td>`;
    row.cells[3].textContent = dataLabel;
    row.cells[3].title = meta?.error || dataLabel;
    body.append(row);
  }
  $('#allocation-summary').textContent = state.allocations.length + (state.allocations.length === 1 ? ' asset' : ' assets');
  $('#pf-weight-note').textContent = `Weights total ${totalWeight.toFixed(1)}%. Exposure uses normalized weights and initial capital.`;
  body.querySelectorAll('[data-weight-for]').forEach(input => input.addEventListener('change', () => {
    const symbol = input.dataset.weightFor;
    const value = Number(input.value);
    const item = state.allocations.find(entry => entry.symbol === symbol);
    if (!input.reportValidity()) { input.value = item.weight; return; }
    if (item && value !== item.weight) { item.weight = value; changed(); }
  }));
  body.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => {
    state.allocations = state.allocations.filter(entry => entry.symbol !== button.dataset.remove);
    state.candles.delete(button.dataset.remove);
    state.providerMeta.delete(button.dataset.remove);
    changed();
  }));
}

async function fetchSymbolCandles(symbol, rangeDays) {
  let candles;
  try {
    candles = await fetchMarketChart(symbol, '1D');
  } catch (error) {
    if (error.kind !== 'backend' && !error.message.startsWith(symbol)) error.message = `${symbol}: ${error.message}`;
    throw error;
  }
  return { candles: candles.slice(-rangeDays - 1), meta: candles.providerMeta || {} };
}

async function buildReport() {
  if (!$('#portfolio-capital').reportValidity()) return;
  clearReport();
  state.candles.clear();
  state.providerMeta.clear();
  renderAllocations(false);
  const token = runToken;
  const symbols = [...new Set(state.allocations.map(item => item.symbol))].filter(Boolean);
  if (!symbols.length) { setStatus('Add at least one ticker.'); return; }
  if (!state.allocations.some(item => item.weight > 0)) { setStatus('Set at least one positive weight.'); return; }
  const range = Number($('#portfolio-range').value) || 504;
  const benchmark = normalize($('#portfolio-benchmark').value) || 'SPY';
  const initialCapital = Number($('#portfolio-capital').value) || 10000;
  for (const symbol of symbols) {
    if (classifications.has(symbol)) continue;
    fetchSummary(symbol).then(({ summary }) => {
      if (token !== runToken) return;
      classifications.set(symbol, { sector: summary.sector, assetClass: summary.asset_class || summary.instrument_type || summary.quote_type });
      renderExposure();
    }).catch(() => { /* Optional provider classifications. */ });
  }
  const loadSymbol = async symbol => {
    try {
      const { candles, meta } = await fetchSymbolCandles(symbol, range);
      if (token !== runToken) return;
      if (candles.length >= 22) {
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
    renderAllocations(false);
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
  const benchmarkLoaded = state.candles.has(benchmark);
  if (benchmarkLoaded && !candlesBySymbol[benchmark]) {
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
  renderReport(report, { benchmark });
  setStatus(`Report built from ${report.observations} shared daily closes (${new Date(report.firstTime * 1000).toLocaleDateString([], {timeZone:'UTC'})} – ${new Date(report.lastTime * 1000).toLocaleDateString([], {timeZone:'UTC'})}).${missing.length ? ` Excluded and reweighted without ${missing.join(', ')}.` : ''}`);
}

function drawdownSeries(equity) {
  let peak = -Infinity;
  return equity.map(({time, value}) => {
    peak = Math.max(peak, value);
    return {time, value: value / peak - 1};
  });
}

function renderReport(report, { benchmark }) {
  $('#pf-equity-content').hidden = false;
  $('.pf-placeholder').hidden = true;
  const origin = { time: report.firstTime, value: report.initialCapital };
  const equity = [origin, ...report.equity];
  const colors = getComputedStyle(document.documentElement);
  const color = name => colors.getPropertyValue('--color-' + name).trim();
  let amount = report.initialCapital;
  const comparison = report.benchmarkReturns?.map((r, i) => {
    amount *= 1 + r;
    return { time: report.equity[i].time, value: amount };
  });
  equityChart.setData([
    { points: equity, color: color('accent'), label: 'Portfolio', fill: true },
    ...(comparison ? [{ points: [origin, ...comparison], color: color('ice'), label: benchmark, dashed: true }] : []),
  ], { currency: true });
  drawdownChart.setData([
    { points: drawdownSeries(equity), color: color('negative'), label: 'Drawdown', fill: true },
  ]);
  $('#equity-note').innerHTML = `<span>Portfolio <b>${percentOr(report.metrics.totalReturn)}</b></span>
    <span>${benchmark} <b>${percentOr(report.benchmark?.benchmarkTotalReturn)}</b></span>`;
  $('#equity-chart').setAttribute('aria-label', `Portfolio from $${report.initialCapital} to $${report.finalCapital.toFixed(2)}. ${benchmark} return ${percentOr(report.benchmark?.benchmarkTotalReturn)}`);
  $('#drawdown-chart').setAttribute('aria-label', 'Maximum drawdown ' + percentOr(report.metrics.maxDrawdown));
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
    ['VaR 95% (daily)', percentOr(report.tailRisk.valueAtRisk)],
    ['CVaR 95% (daily)', percentOr(report.tailRisk.conditionalValueAtRisk)],
    ['Final value', `$${report.finalCapital.toFixed(0)}`],
  ];
  $('#risk-metrics').innerHTML = riskRows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  $('#risk-observations').textContent = `${report.observations} daily closes`;
  $('#risk-caveats').textContent = report.caveats.join(' ') + ' VaR and CVaR use a loss convention. Negative values indicate gains at the stated threshold.';
  // Positions (allocated assets only; the zero-weight benchmark row is hidden).
  const riskBySymbol = Object.fromEntries(report.riskContributions.map(item => [item.symbol, item.shareOfRisk]));
  $('#positions-body').innerHTML = report.positions.filter(position => position.weight > 0).map(position => `<tr>
    <td><strong>${position.symbol}</strong></td>
    <td>${percentOr(position.weight, 1)}</td>
    <td class="${position.totalReturn >= 0 ? 'positive' : 'negative'}">${percentOr(position.totalReturn)}</td>
    <td>${percentOr(position.volatility)}</td>
    <td>${ratioOr(position.sharpe)}</td>
    <td>${percentOr(-Math.abs(position.maxDrawdown))}</td>
    <td>${percentOr(position.valueAtRisk)}</td>
    <td class="${position.contribution >= 0 ? 'positive' : 'negative'}">${percentOr(position.contribution)}</td>
    <td>${percentOr(riskBySymbol[position.symbol])}</td>
  </tr>`).join('');
  // Correlation over the full aligned universe (the benchmark row is a useful
  // cross-check), diversification over the allocated symbols only so the
  // zero-weight benchmark cannot skew concentration stats.
  clearMatrix = mountCorrelation($('#correlation-holder'), new Map(report.symbols.map(symbol => [symbol, state.candles.get(symbol)])));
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

}

function addSymbol(symbol, weight) {
  const normalized = normalize(symbol);
  if (!normalized) return;
  if (state.allocations.some(item => item.symbol === normalized)) {
    setStatus(`${normalized} is already in the portfolio.`);
    return;
  }
  state.allocations.push({ symbol: normalized, weight });
  changed();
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
  changed();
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
      const symbols = await searchSymbols(value);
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

for (const input of [$('#portfolio-capital'), $('#portfolio-range'), $('#portfolio-benchmark')]) {
  input.addEventListener('input', () => {
    clearReport();
    renderExposure();
    setStatus('Inputs changed. Build the report to update historical results.');
  });
}
renderAllocations();
buildReport().catch(error => setStatus(error.message));


mountGridResizing(document.querySelector('.pf-grid'));
