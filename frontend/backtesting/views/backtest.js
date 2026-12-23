// Backtest results: headline metrics, price chart with executed trades,
// equity vs benchmark, drawdown, assumptions + provenance, trade log and the
// experiment history (compare two runs side by side, reload a past setup).
import { ResearchChart, OVERLAY_COLORS } from '../chart.js';
import { LineChart } from '#components/charts/LineChart.js';
import { operandLabel, operandSeries, strategyOverlays, conditionLabel } from '#lib/quant/strategy.js';
import * as store from '../store.js';
import { $, dateOf, downloadText, emptyState, escapeHtml, formatInteger, metricList, money, pct, price, ratio, section, table } from '../ui.js';

const PAGE = 50;
const EXIT_LABELS = {
  signal: 'Exit signal', reverse: 'Reversed', 'stop-loss': 'Stop-loss', 'stop-loss-gap': 'Stop-loss (gap)', 'trailing-stop': 'Trailing stop',
  'trailing-stop-gap': 'Trailing stop (gap)', 'take-profit': 'Take-profit', 'take-profit-gap': 'Take-profit (gap)', 'end-of-data': 'End of data', 'end-of-window': 'End of window',
};
export const exitLabel = reason => EXIT_LABELS[reason] || reason;
const toneOf = value => (value === null || value === undefined ? '' : value >= 0 ? 'positive' : 'negative');

export function headlineMetrics(analytics) {
  const s = analytics.summary;
  const b = analytics.benchmark;
  const flag = analytics.insufficient;
  return [
    { label: 'Total return', value: pct(s.totalReturn), tone: toneOf(s.totalReturn) },
    { label: 'Net profit', value: money(s.netProfit), tone: toneOf(s.netProfit) },
    { label: 'CAGR', value: pct(s.cagr), tone: toneOf(s.cagr), note: flag.cagr },
    { label: 'Sharpe', value: ratio(s.sharpe), note: flag.sharpe },
    { label: 'Sortino', value: ratio(s.sortino), note: flag.sharpe },
    { label: 'Max drawdown', value: pct(-s.maxDrawdown), tone: 'negative' },
    { label: 'Win rate', value: pct(s.winRate, 1).replace('+', ''), note: flag.trades },
    { label: 'Profit factor', value: ratio(s.profitFactor), note: flag.trades },
    { label: 'Trades', value: formatInteger(s.totalTrades) },
    { label: 'Exposure', value: pct(s.exposure, 1).replace('+', '') },
    { label: b ? `vs ${b.label}` : 'Benchmark', value: b ? pct(b.excessReturn) : '—', tone: toneOf(b?.excessReturn) },
  ];
}

/** Result statement: four lead figures, then the secondary figures as a ledger.
 * Two structures for two levels of importance. */
export function statement(analytics) {
  const [total, net, cagr, sharpe, sortino, maxDd, ...rest] = headlineMetrics(analytics);
  const lead = [total, cagr, sharpe, maxDd];
  return `<div class="bt-statement">
    <dl class="bt-lead">${lead.map(item => `<div${item.note ? ` title="${escapeHtml(item.note)}"` : ''}><dt>${escapeHtml(item.label)}</dt><dd class="${item.tone || ''}">${item.value}${item.note ? '<span class="bt-metric-flag" aria-label="Insufficient data">*</span>' : ''}</dd></div>`).join('')}</dl>
    ${metricList([net, sortino, ...rest], 'bt-ledger-cols')}
  </div>`;
}

export function mountBacktest(panel, app) {
  panel.innerHTML = `
  <div class="bt-results">
    <div id="bt-res-empty"></div>
    <div id="bt-res-body" hidden>
      <div id="bt-res-headline"></div>
      <div id="bt-res-warnings"></div>
      <div class="bt-grid-2-1">
        <div class="bt-chart-card">
          <header class="bt-section-head"><h2>Price and executed trades</h2><span class="bt-section-note bt-legend"><span class="bt-key bt-key-entry"></span>Entry <span class="bt-key bt-key-exit"></span>Exit, coloured by outcome <span class="bt-key bt-key-level"></span>Stop and target</span></header>
          <div class="bt-data-window" id="bt-res-window"></div>
          <div class="bt-chart-holder bt-chart-main"><canvas id="bt-res-chart" tabindex="0" aria-label="Price chart with backtest trades"></canvas></div>
        </div>
        <div class="bt-stack">
          <div class="bt-chart-card"><header class="bt-section-head"><h2>Equity vs benchmark</h2></header><div class="bt-chart-holder bt-chart-small"><canvas id="bt-res-equity" aria-label="Equity curve compared with benchmark"></canvas></div></div>
          <div class="bt-chart-card"><header class="bt-section-head"><h2>Drawdown</h2></header><div class="bt-chart-holder bt-chart-small"><canvas id="bt-res-dd" aria-label="Drawdown from peak"></canvas></div></div>
        </div>
      </div>
      <div id="bt-res-trades"></div>
      <div class="bt-grid-2" id="bt-res-meta"></div>
    </div>
    <div id="bt-res-history"></div>
  </div>`;

  const chart = new ResearchChart($('#bt-res-chart', panel), $('#bt-res-window', panel));
  const equityChart = new LineChart($('#bt-res-equity', panel));
  const ddChart = new LineChart($('#bt-res-dd', panel));
  let page = 0;
  let sort = { key: 'entryTime', dir: 1 };
  let compare = new Set();

  function renderEmpty() {
    const has = Boolean(app.state.result);
    $('#bt-res-body', panel).hidden = !has;
    $('#bt-res-empty', panel).innerHTML = has ? '' : emptyState('No backtest yet', app.state.data ? 'Run the active strategy on the loaded history to see trades and performance.' : 'Historical data has not loaded yet for this symbol and timeframe.', `<button class="bt-button bt-primary" type="button" data-run>Run backtest</button>`);
  }

  function renderTrades() {
    const result = app.state.result;
    if (!result) return;
    const trades = [...result.trades].sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * sort.dir);
    const pages = Math.max(1, Math.ceil(trades.length / PAGE));
    page = Math.min(page, pages - 1);
    const intraday = app.intraday();
    const rows = trades.slice(page * PAGE, page * PAGE + PAGE).map(trade => `
      <tr data-trade="${trade.id}" tabindex="0">
        <td>${trade.id}</td><td class="${trade.side === 'long' ? 'positive' : 'negative'}">${trade.side}</td>
        <td>${dateOf(trade.entryTime, intraday)}</td><td class="num">${price(trade.entryPrice)}</td>
        <td>${dateOf(trade.exitTime, intraday)}</td><td class="num">${price(trade.exitPrice)}</td>
        <td>${escapeHtml(exitLabel(trade.exitReason))}</td><td class="num">${trade.qty.toFixed(trade.qty < 10 ? 3 : 0)}</td>
        <td class="num ${toneOf(trade.netPnl)}">${money(trade.netPnl, 2)}</td><td class="num ${toneOf(trade.return)}">${pct(trade.return)}</td>
        <td class="num">${trade.barsHeld}</td><td class="num">${money(trade.commission + trade.slippageCost, 2)}</td>
        <td class="num negative">${pct(-trade.mae)}</td><td class="num positive">${pct(trade.mfe)}</td>
      </tr>`);
    const headers = [['id', '#'], ['side', 'Side'], ['entryTime', 'Entry'], ['entryPrice', 'Entry price'], ['exitTime', 'Exit'], ['exitPrice', 'Exit price'], ['exitReason', 'Exit reason'], ['qty', 'Qty'], ['netPnl', 'Net P&L'], ['return', 'Return'], ['barsHeld', 'Bars'], ['commission', 'Costs'], ['mae', 'MAE'], ['mfe', 'MFE']];
    const head = `<tr>${headers.map(([key, label]) => `<th scope="col"><button type="button" data-sort="${key}" aria-sort="${sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}">${label}${sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr>`;
    $('#bt-res-trades', panel).innerHTML = section('Trade history', trades.length
      ? `<div class="bt-table-wrap"><table class="bt-table bt-trades"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></div>
         <div class="bt-pager"><button class="bt-button" type="button" data-page="-1" ${page === 0 ? 'disabled' : ''}>Previous</button><span>Page ${page + 1} of ${pages}, ${trades.length} trades</span><button class="bt-button" type="button" data-page="1" ${page >= pages - 1 ? 'disabled' : ''}>Next</button></div>`
      : '<p class="bt-empty-inline">The rules produced no completed trades in this window. Try a longer range or looser conditions.</p>',
    { note: 'Select a row to locate it on the chart. MAE/MFE are the worst and best excursions while open.', actions: `<button class="bt-button" type="button" data-export="csv">Export CSV</button><button class="bt-button" type="button" data-export="json">Export run</button>` });
  }

  function renderMeta() {
    const { result, fingerprint: print, analytics } = app.state;
    const meta = result.dataMeta || {};
    const s = result.strategy;
    $('#bt-res-meta', panel).innerHTML = section('Execution assumptions', `<ul class="bt-assumptions">${result.assumptions.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>${metricList([
      { label: 'Commission', value: `${s.costs.commissionBps} bps + ${money(s.costs.commissionPerOrder, 2)}/order` },
      { label: 'Slippage / spread', value: `${s.costs.slippageBps} / ${s.costs.spreadBps} bps` },
      { label: 'Commission paid', value: money(analytics.summary.totalCommission, 2) },
      { label: 'Slippage + spread paid', value: money(analytics.summary.totalSlippage, 2) },
    ])}`)
      + section('Data provenance and reproducibility', metricList([
        { label: 'Provider', value: escapeHtml(meta.provider || '—') },
        { label: 'Data status', value: escapeHtml(meta.freshness || '—') },
        { label: 'Prices', value: meta.adjusted ? 'Split & dividend adjusted' : 'Unadjusted' },
        { label: 'Trading window', value: `${dateOf(result.window.startTime, app.intraday())} → ${dateOf(result.window.endTime, app.intraday())}` },
        { label: 'Bars traded', value: formatInteger(result.window.bars) },
        { label: 'Warm-up bars', value: formatInteger(result.window.tradeStart) },
        { label: 'Engine', value: `${escapeHtml(result.engine)} ${escapeHtml(result.engineVersion)}` },
        { label: 'Run id', value: `<code>${escapeHtml(print?.runId || '—')}</code>` },
        { label: 'Config hash', value: `<code title="${escapeHtml(print?.configHash || '')}">${escapeHtml((print?.configHash || '').slice(0, 16))}</code>` },
        { label: 'Data hash', value: `<code title="${escapeHtml(print?.dataHash || '')}">${escapeHtml((print?.dataHash || '').slice(0, 16))}</code>` },
        { label: 'Dropped candles', value: formatInteger(result.dataQuality.invalid + result.dataQuality.duplicates) },
        { label: 'Fetched', value: meta.fetchedAt ? escapeHtml(new Date(meta.fetchedAt).toLocaleString()) : '—' },
      ]) + `<p class="bt-note">The same configuration on the same candles always gives the same run id and the same trades. ${escapeHtml(meta.coverageNote || '')}.</p>`);
  }

  function renderResult() {
    renderEmpty();
    const { result, analytics } = app.state;
    if (!result) return;
    $('#bt-res-headline', panel).innerHTML = statement(analytics);
    const warnings = [...result.warnings, ...Object.values(analytics.insufficient).filter(Boolean)];
    $('#bt-res-warnings', panel).innerHTML = warnings.length ? `<details class="bt-callout"><summary>${warnings.length} note${warnings.length === 1 ? '' : 's'} on this result</summary><ul>${warnings.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : '';
    const cache = new Map();
    chart.overlays = strategyOverlays(result.strategy)
      .filter(operand => !['rsi', 'macd', 'atr', 'volumeSma'].includes(operand.name))
      .map((operand, index) => ({ label: operandLabel(operand), values: operandSeries(result.candles, operand, cache), color: OVERLAY_COLORS[index % OVERLAY_COLORS.length] }));
    chart.trades = result.trades;
    chart.setDaily(!app.intraday());
    chart.setData(result.candles, true);
    if (result.window.tradeStart > 0) chart.goToTime(result.candles[result.window.tradeStart].time);
    const benchmark = result.benchmark.external || result.benchmark.sameAsset || [];
    const theme = getComputedStyle(panel);
    const gold = theme.getPropertyValue('--color-accent').trim();
    const ice = theme.getPropertyValue('--color-ice').trim() || theme.getPropertyValue('--color-positive').trim();
    equityChart.setData([
      { label: 'Strategy', color: gold, fill: true, points: result.equity.map(point => ({ time: point.time, value: point.equity })) },
      { label: analytics.benchmark?.label || 'Benchmark', color: ice, points: benchmark.filter(point => point.value !== null) },
    ], { currency: true });
    ddChart.setData([
      { label: 'Strategy', color: theme.getPropertyValue('--color-negative').trim(), points: analytics.drawdown },
      ...(analytics.benchmarkDrawdown.length ? [{ label: analytics.benchmark?.label || 'Benchmark', color: ice, dashed: true, points: analytics.benchmarkDrawdown }] : []),
    ]);
    page = 0;
    renderTrades();
    renderMeta();
    renderHistory();
  }

  function renderHistory() {
    const runs = store.listExperiments();
    const picked = runs.filter(run => compare.has(run.runId));
    const compareBlock = picked.length === 2 ? compareRuns(picked) : `<p class="bt-note">Select two runs to compare them side by side.</p>`;
    $('#bt-res-history', panel).innerHTML = section('Experiment history', runs.length ? `
      ${table(['', 'When', 'Strategy', 'Market', 'Run id', 'Return', 'Sharpe', 'Max DD', 'Trades', ''], runs.map(run => `
        <tr>
          <td><input type="checkbox" data-compare="${escapeHtml(run.runId)}" ${compare.has(run.runId) ? 'checked' : ''} aria-label="Compare run ${escapeHtml(run.runId)}"></td>
          <td>${escapeHtml(new Date(run.createdAt).toLocaleString())}</td>
          <td>${escapeHtml(run.strategy.name)}</td>
          <td>${escapeHtml(run.strategy.symbol)} ${escapeHtml(run.strategy.interval)}</td>
          <td><code>${escapeHtml(run.runId)}</code></td>
          <td class="num ${toneOf(run.summary?.totalReturn)}">${pct(run.summary?.totalReturn)}</td>
          <td class="num">${ratio(run.summary?.sharpe)}</td>
          <td class="num negative">${pct(run.summary?.maxDrawdown === undefined ? null : -run.summary.maxDrawdown)}</td>
          <td class="num">${run.summary?.totalTrades ?? '—'}</td>
          <td class="bt-row-actions"><button class="bt-link" type="button" data-load-run="${escapeHtml(run.runId)}">Load setup</button><button class="bt-link" type="button" data-delete-run="${escapeHtml(run.runId)}" aria-label="Delete run ${escapeHtml(run.runId)}">Delete</button></td>
        </tr>`))}
      ${compareBlock}` : '<p class="bt-empty-inline">Each run is saved here with its configuration, data hash and headline results.</p>', { note: `${runs.length} saved (latest 40 kept in this browser)` });
  }

  function compareRuns([a, b]) {
    const rows = [
      ['Strategy', run => escapeHtml(run.strategy.name)],
      ['Market', run => `${escapeHtml(run.strategy.symbol)} ${escapeHtml(run.strategy.interval)}`],
      ['Window', run => `${dateOf(run.data.startTime, false)} → ${dateOf(run.data.endTime, false)}`],
      ['Entry (long)', run => escapeHtml(run.strategy.rules.longEntry.conditions.map(conditionLabel).join(` ${run.strategy.rules.longEntry.logic} `) || '—')],
      ['Stop / target', run => `${run.strategy.risk.stopLossPct || 'off'} / ${run.strategy.risk.takeProfitPct || 'off'}`],
      ['Costs (bps)', run => `${run.strategy.costs.commissionBps} + ${run.strategy.costs.slippageBps} + ${run.strategy.costs.spreadBps}`],
      ['Total return', run => pct(run.summary.totalReturn)],
      ['CAGR', run => pct(run.summary.cagr)],
      ['Sharpe', run => ratio(run.summary.sharpe)],
      ['Max drawdown', run => pct(-run.summary.maxDrawdown)],
      ['Win rate', run => pct(run.summary.winRate, 1)],
      ['Profit factor', run => ratio(run.summary.profitFactor)],
      ['Trades', run => run.summary.totalTrades],
      ['Data hash', run => `<code>${escapeHtml(run.dataHash.slice(0, 12))}</code>`],
    ];
    const spark = run => {
      const values = run.equity.map(point => point.value);
      const min = Math.min(...values); const max = Math.max(...values);
      const d = values.map((value, index) => `${index ? 'L' : 'M'}${(index / Math.max(1, values.length - 1) * 240).toFixed(1)},${(46 - (value - min) / Math.max(1e-9, max - min) * 42).toFixed(1)}`).join('');
      return `<svg viewBox="0 0 240 48" class="bt-spark" role="img" aria-label="Equity curve"><path d="${d}" fill="none" stroke="#D6A64A" stroke-width="1.5"/></svg>`;
    };
    return `<div class="bt-compare"><table class="bt-table"><thead><tr><th scope="col">Metric</th><th scope="col">${escapeHtml(a.runId)}</th><th scope="col">${escapeHtml(b.runId)}</th></tr></thead><tbody>
      <tr><th scope="row">Equity</th><td>${spark(a)}</td><td>${spark(b)}</td></tr>
      ${rows.map(([label, get]) => `<tr><th scope="row">${label}</th><td>${get(a)}</td><td>${get(b)}</td></tr>`).join('')}</tbody></table>
      ${a.dataHash !== b.dataHash ? '<p class="bt-note">These runs used different data (different hashes), so differences are not only due to settings.</p>' : ''}</div>`;
  }

  function exportTrades(kind) {
    const { result, analytics, fingerprint: print } = app.state;
    if (!result) return;
    if (kind === 'csv') {
      const fields = ['id', 'side', 'entryTime', 'entryPrice', 'exitTime', 'exitPrice', 'exitReason', 'qty', 'grossPnl', 'netPnl', 'return', 'barsHeld', 'commission', 'slippageCost', 'mae', 'mfe'];
      const csv = [fields.join(','), ...result.trades.map(trade => fields.map(field => (field.endsWith('Time') ? new Date(trade[field] * 1000).toISOString() : trade[field])).join(','))].join('\n');
      downloadText(`${result.strategy.symbol}-${print?.runId || 'run'}-trades.csv`, csv, 'text/csv');
    } else {
      downloadText(`${result.strategy.symbol}-${print?.runId || 'run'}.json`, JSON.stringify({ fingerprint: print, strategy: result.strategy, window: result.window, assumptions: result.assumptions, dataMeta: result.dataMeta, summary: analytics.summary, benchmark: analytics.benchmark, trades: result.trades }, null, 2));
    }
  }

  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    const row = event.target.closest('tr[data-trade]');
    if (row && !button) {
      const trade = app.state.result.trades.find(item => item.id === Number(row.dataset.trade));
      if (trade) { chart.goToTime(app.state.result.candles[Math.max(0, trade.entryIndex - 10)].time); chart.canvas.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      return;
    }
    if (!button) return;
    if (button.dataset.run !== undefined) app.run();
    if (button.dataset.sort) { sort = { key: button.dataset.sort, dir: sort.key === button.dataset.sort ? -sort.dir : 1 }; renderTrades(); }
    if (button.dataset.page) { page += Number(button.dataset.page); renderTrades(); }
    if (button.dataset.export) exportTrades(button.dataset.export);
    if (button.dataset.loadRun) {
      const run = store.listExperiments().find(item => item.runId === button.dataset.loadRun);
      if (run) { app.setStrategy(run.strategy); app.toast(`Loaded the setup of run ${run.runId}. Run it again to reproduce.`); app.switchTab('strategy'); }
    }
    if (button.dataset.deleteRun) {
      if (await app.confirm('Delete this run from the experiment history?', 'Delete')) { store.deleteExperiment(button.dataset.deleteRun); compare.delete(button.dataset.deleteRun); renderHistory(); }
    }
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('tr[data-trade]')) event.target.click();
  });
  panel.addEventListener('change', event => {
    const id = event.target.dataset.compare;
    if (!id) return;
    if (event.target.checked) {
      compare.add(id);
      if (compare.size > 2) compare = new Set([...compare].slice(-2));
    } else compare.delete(id);
    renderHistory();
  });

  app.on('result', renderResult);
  app.on('data', renderEmpty);
  app.on('show', key => { if (key === 'backtest') { renderHistory(); requestAnimationFrame(() => { chart.render(); equityChart.render(); ddChart.render(); }); } });
  renderEmpty();
  renderHistory();
  return { chart };
}
