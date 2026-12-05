// Portfolio research workspace: allocation, risk and correlation analytics
// computed from REAL daily candles fetched through the unified market-data
// engine (/api/chart?interval=1D). Statistics come from src/research/portfolio.js
// which reuses the audited backtesting metrics. No synthetic prices anywhere:
// if a symbol's candles fail to load the report says so and stops.
import '../../../styles/terminal.css';
import { buildPortfolioReport } from '../../research/portfolio.js';
import { aggregateCandles } from '../../charts/math.js';

const SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'SPY'];
const DEFAULT_WEIGHTS = { AAPL: 0.35, MSFT: 0.30, NVDA: 0.25, SPY: 0.10 };
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const pct = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const num = value => Number.isFinite(value) ? value.toFixed(2) : '—';

const app = document.querySelector('#app');
app.innerHTML = `
  <div class="terminal-app">
    <header class="app-bar">
      <a class="brand" href="/"><span>stocks<span>AI</span></span></a>
      <span class="workspace-title">Portfolio research</span>
      <span id="data-provider" class="data-provider">LOADING…</span>
      <a class="app-icon" href="/" aria-label="Back to homepage">⌂</a>
    </header>
    <section class="quote-header">
      <div class="quote-identity">
        <span class="quote-symbol">PORT</span>
        <span>Daily close-to-close returns on shared timestamps · real provider data</span>
        <span id="portfolio-window" class="quote-exchange">—</span>
      </div>
    </section>
    <div class="terminal-grid" style="grid-template-columns: minmax(0, 1fr);">
      <main class="chart-workspace" style="padding: var(--space-md); gap: var(--space-md); overflow-y: auto;">
        <section class="ai-results" id="weights-panel">
          <h3 style="margin-bottom: 8px;">Allocation</h3>
          <div style="display: flex; gap: 16px; flex-wrap: wrap;">
            ${SYMBOLS.map(symbol => `
              <label style="display: grid; gap: 4px; font-size: 12px;">
                ${symbol} weight
                <input id="weight-${symbol}" type="number" min="0" max="1" step="0.05" value="${DEFAULT_WEIGHTS[symbol]}" style="width: 90px;">
              </label>`).join('')}
            <button id="run-report" type="button" style="align-self: end; padding: 8px 16px; cursor: pointer;">Recompute</button>
          </div>
        </section>
        <div id="report">Loading daily candles through the market-data engine…</div>
      </main>
    </div>
  </div>
`;

function setBadge(meta) {
  const badge = document.querySelector('#data-provider');
  if (!badge) return;
  const provider = meta?.provider || 'engine';
  if (meta?.stale) { badge.textContent = `STALE · ${provider}`; badge.className = 'data-provider feed-stale'; }
  else if (meta?.delayed) { badge.textContent = `DELAYED · ${provider}`; badge.className = 'data-provider feed-delayed'; }
  else { badge.textContent = `OK · ${provider}`; badge.className = 'data-provider feed-live'; }
}

async function fetchDaily(symbol) {
  const response = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=1D`, { cache: 'no-store' });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(`${symbol}: ${error.detail || response.status}`);
  }
  const body = await response.json();
  const result = body?.chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0] || {};
  const candles = (result?.timestamp || []).map((time, index) => ({
    time,
    open: quote.open?.[index],
    high: quote.high?.[index],
    low: quote.low?.[index],
    close: quote.close?.[index],
    volume: quote.volume?.[index] || 0,
  })).filter(candle => ['time', 'open', 'high', 'low', 'close'].every(key => Number.isFinite(candle[key])));
  return { candles: aggregateCandles(candles, '1D'), meta: body.providerMeta || {} };
}

function renderReport(report) {
  const metrics = report.metrics || {};
  const benchmark = report.benchmark;
  const rows = [
    ['Total return', pct(metrics.totalReturn)],
    ['CAGR', pct(metrics.cagr)],
    ['Volatility (ann.)', pct(metrics.volatility)],
    ['Sharpe', num(metrics.sharpe)],
    ['Sortino', num(metrics.sortino)],
    ['Max drawdown', pct(metrics.maxDrawdown)],
    ['VaR 95% (daily)', pct(report.tailRisk?.valueAtRisk)],
    ['CVaR 95% (daily)', pct(report.tailRisk?.conditionalValueAtRisk)],
    ['Diversification ratio', num(report.diversification?.ratio)],
    ['Effective bets', num(report.diversification?.effectiveBets)],
  ];
  const benchmarkRow = benchmark ? [['vs benchmark (SPY) alpha', pct(benchmark.alpha)], ['beta', num(benchmark.beta)]] : [];
  const symbols = report.symbols;
  const header = ['', ...symbols];
  const correlationRows = symbols.map(row => [row, ...symbols.map(column => num(report.correlationMatrix?.[row]?.[column]))]);
  const riskRows = symbols.map(symbol => [symbol, pct(report.riskContributions?.[symbol])]);

  document.querySelector('#report').innerHTML = `
    <section class="ai-results">
      <h3>Portfolio metrics</h3>
      <dl class="backtest-metrics" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
        ${[...rows, ...benchmarkRow].map(([label, value]) => `<div><dt style="color: var(--color-muted); font-size: 11px;">${label}</dt><dd style="margin: 0; font-variant-numeric: tabular-nums;">${value}</dd></div>`).join('')}
      </dl>
    </section>
    <section class="ai-results">
      <h3>Correlation matrix (daily returns)</h3>
      <table style="border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 12px;">
        <thead><tr>${header.map(cell => `<th style="padding: 4px 10px; text-align: left; color: var(--color-muted);">${cell}</th>`).join('')}</tr></thead>
        <tbody>${correlationRows.map(row => `<tr>${row.map((cell, index) => `<td style="padding: 4px 10px; ${index === 0 ? 'color: var(--color-muted);' : ''}">${cell}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>
    <section class="ai-results">
      <h3>Risk contribution by position</h3>
      <table style="border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 12px;">
        <tbody>${riskRows.map(([symbol, value]) => `<tr><td style="padding: 4px 10px; color: var(--color-muted);">${symbol}</td><td style="padding: 4px 10px;">${value}</td></tr>`).join('')}</tbody>
      </table>
    </section>
    <section class="ai-results">
      <h3>Caveats</h3>
      <ul style="color: var(--color-muted); font-size: 12px; line-height: 1.6;">
        ${report.caveats.map(caveat => `<li>${caveat}</li>`).join('')}
        <li>${report.observations} shared daily observations between ${new Date(report.firstTime * 1000).toLocaleDateString()} and ${new Date(report.lastTime * 1000).toLocaleDateString()}.</li>
      </ul>
    </section>`;
}

async function run() {
  const reportEl = document.querySelector('#report');
  reportEl.textContent = 'Loading daily candles through the market-data engine…';
  const candlesBySymbol = {};
  let meta = {};
  try {
    for (const symbol of SYMBOLS) {
      const { candles, meta: providerMeta } = await fetchDaily(symbol);
      if (!candles.length) throw new Error(`${symbol}: no daily candles available from any provider.`);
      candlesBySymbol[symbol] = candles;
      meta = providerMeta;
    }
    setBadge(meta);
    const weights = Object.fromEntries(SYMBOLS.map(symbol => [symbol, Number(document.querySelector(`#weight-${symbol}`).value) || 0]));
    const report = buildPortfolioReport(candlesBySymbol, weights, { benchmarkSymbol: 'SPY' });
    document.querySelector('#portfolio-window').textContent = `${report.observations} shared observations · final ${compact.format(report.finalCapital)}`;
    renderReport(report);
  } catch (error) {
    setBadge({ provider: meta.provider || 'engine', delayed: true });
    reportEl.innerHTML = `<section class="ai-results"><h3>Report unavailable</h3><p style="color: var(--color-negative);">${error.message}</p><p style="color: var(--color-muted);">The engine never substitutes synthetic prices; start the backend or add a provider key in .env and retry.</p></section>`;
  }
}

document.querySelector('#run-report').addEventListener('click', run);
run();
