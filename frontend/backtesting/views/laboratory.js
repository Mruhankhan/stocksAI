import { icon } from '#components/icons.js';
import { OBJECTIVES } from '#lib/quant/optimize.js';
import { DAILY_FAMILY } from '../history-data.js';
import { listExperiments, loadUi, saveUi } from '../store.js';
import { $, dateOf, escapeHtml as esc, money, pct, price, ratio, table, tone } from '../ui.js';
import { exitLabel, headlineMetrics } from './backtest.js';
import { bindCurves, comparison, curve } from './curves.js';

const action = (tab, label) => `<button class="bt-link-button" data-view="${tab}" type="button">${label}</button>`;
const note = text => `<p class="lab-note">${text}</p>`;
const signed = value => `<td class="num ${tone(value)}">${pct(value)}</td>`;
const box = (id, title, body, actions = '') => `<section class="lab-box" data-box="${id}" aria-label="${title}">
  <header class="lab-head"><h2>${title}</h2>${actions}
    <button type="button" class="bt-icon-button" data-expand title="Expand ${title}" aria-label="Expand ${title}">${icon('expand', 14)}</button>
  </header>${body}</section>`;

function stats(analytics) {
  const m = headlineMetrics(analytics);
  const hints = ['Change in equity after costs', 'Annualized compound return', 'Largest fall from a previous equity high',
    'Annualized return per unit of volatility', 'Return relative to downside deviation', 'Gross gains divided by gross losses',
    'Share of closed trades with positive net profit', 'Completed simulated trades', 'Average win divided by average loss magnitude'];
  return `<dl class="lab-metrics">${[m[0], m[2], m[5], m[3], m[4], m[7], m[6], m[8],
    { label: 'Avg win/loss', value: ratio(analytics.summary.payoffRatio) }].map((item, i) =>
    `<div title="${esc(item.note || hints[i])}"><dt>${item.label}${item.note ? '*' : ''}</dt><dd class="${item.tone || ''}">${item.value}</dd></div>`).join('')}</dl>`;
}

function distribution(s) {
  if (!s.totalTrades) return note('No trades closed in this window.');
  const loss = s.losingTrades / s.totalTrades;
  const flat = s.totalTrades - s.winningTrades - s.losingTrades;
  const entries = [['Wins', s.winningTrades, 'pos'], ['Losses', s.losingTrades, 'neg']];
  if (flat) entries.push(['Flat', flat, 'muted']);
  return `<div class="lab-distribution">
    <div class="lab-ring" style="--wins:${s.winRate * 100}%;--closed:${(s.winRate + loss) * 100}%"><strong>${s.totalTrades}</strong>Trades</div>
    <div>${entries.map(([label, n, color]) => `<div style="--key:var(--${color})" title="${n} ${label.toLowerCase()}">${label} <b>${pct(n / s.totalTrades, 1).replace('+', '')}</b></div>`).join('')}</div>
  </div>`;
}

function heat(values, columns, rows, format) {
  const peak = values.flat().reduce((max, v) => Math.max(max, Math.abs(v || 0)), 0) || 1;
  return `<div class="lab-grid-scroll"><table class="lab-heat"><thead><tr><th></th>${columns.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${values.map((row, i) => `<tr><th scope="row">${esc(rows[i])}</th>${row.map((v, j) => {
      const text = `${rows[i]} / ${columns[j]} ${format(v)}`;
      return `<td title="${esc(text)}" aria-label="${esc(text)}" style="--heat:var(--${v === 0 || v == null ? 'muted' : v > 0 ? 'pos' : 'neg'});--strength:${v == null ? 0 : 18 + 76 * Math.sqrt(Math.abs(v) / peak)}%"><span>${format(v)}</span></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function diagnostics(search) {
  const h = search?.heatmap;
  const format = search?.objective === 'totalReturn' ? pct : ratio;
  const objective = search && OBJECTIVES[search.objective].label;
  const sensitivity = h ? note(`${esc(h.xLabel)} across, ${esc(h.yLabel)} down. Training ${objective.toLowerCase()}.`) +
    heat(h.inSample, h.xs, h.ys, format) : note('Select two parameters in Optimize to map training scores across the grid.') + action('optimize', 'Set up search');
  const ranks = search?.rows.filter(r => Number.isFinite(r.isScore)).sort((a, b) => b.isScore - a.isScore).slice(0, 10);
  const results = search ? note(`${objective} ranked on training data`) + table(['Settings', 'Train', 'Test'], ranks.map(r =>
    `<tr><td title="${esc(search.params.map(p => p.label).join(' / '))}">${esc(r.combo.join(' / '))}</td><td class="num">${format(r.isScore)}</td><td class="num">${format(r.oosScore)}</td></tr>`),
  { empty: 'No trials qualified for ranking.' }) : note('Run a search to compare training scores with held-out results.') + action('optimize', 'Open Optimize');
  return box('sensitivity', 'Parameter sensitivity', sensitivity) + box('ranking', 'Optimization results', results);
}

function trades(result, intraday) {
  return table(['#', 'Entry', 'Side', 'Qty', 'Entry price', 'Exit', 'Exit price', 'Net P&L', 'Return', 'Reason'],
    result.trades.slice(-50).reverse().map(t => `<tr><th scope="row">${t.id}</th><td>${dateOf(t.entryTime, intraday)}</td>
      <td class="${t.side === 'long' ? 'positive' : 'negative'}">${esc(t.side)}</td><td class="num">${t.qty.toFixed(3)}</td>
      <td class="num">${price(t.entryPrice)}</td><td>${dateOf(t.exitTime, intraday)}</td><td class="num">${price(t.exitPrice)}</td>
      <td class="num ${tone(t.netPnl)}">${money(t.netPnl, 2)}</td>${signed(t.return)}<td>${esc(exitLabel(t.exitReason))}</td></tr>`),
    { empty: 'The rules produced no completed trades in this window.' });
}

function ledger(state, selected) {
  const { result, analytics, fingerprint } = state;
  const tabs = result ? ['Trades', 'Performance', 'Statistics', 'Log', 'Experiments'] : ['Experiments'];
  const current = tabs.includes(selected) ? selected : tabs[0];
  const buttons = tabs.map(tab => `<button type="button" data-ledger="${tab}" aria-pressed="${tab === current}">${tab}${tab === 'Trades' ? ` (${result.trades.length})` : ''}</button>`).join('');
  let content;
  if (current === 'Trades') content = trades(result, !DAILY_FAMILY.has(result.strategy.interval));
  else if (current === 'Log') {
    const messages = [...result.warnings, ...Object.values(analytics.insufficient).filter(Boolean), ...result.assumptions];
    content = note(`${esc(result.strategy.symbol)} / ${esc(result.strategy.interval)} / ${esc(result.dataMeta.provider)} / ${esc(fingerprint.runId)} / Engine ${esc(result.engineVersion)}`) +
      messages.map(message => note(esc(message))).join('');
  } else if (current === 'Experiments') {
    content = table(['Run', 'Strategy', 'Symbol', 'Period', 'Return', 'Trades'], listExperiments().map(run =>
      `<tr><th scope="row">${esc(run.runId)}</th><td>${esc(run.strategy.name)}</td><td>${esc(run.strategy.symbol)}</td><td>${dateOf(run.data.startTime)} – ${dateOf(run.data.endTime)}</td>${signed(run.summary.totalReturn)}<td class="num">${run.summary.totalTrades}</td></tr>`),
    { empty: 'Your first completed run will appear here. Open Backtest to compare saved runs or restore a setup.' });
  } else if (current === 'Performance') {
    content = table(['Series', 'Return', 'CAGR', 'Max drawdown', 'Sharpe'], [analytics.summary, analytics.benchmark].filter(Boolean).map(s =>
      `<tr><th scope="row">${esc(s.label || 'Strategy')}</th>${signed(s.totalReturn)}${signed(s.cagr)}${signed(-s.maxDrawdown)}<td class="num">${ratio(s.sharpe)}</td></tr>`));
  } else content = table(['Metric', 'Value', 'Limitations'], headlineMetrics(analytics).map(m =>
    `<tr><th scope="row">${m.label}</th><td class="num">${m.value}</td><td>${esc(m.note || '')}</td></tr>`));
  return box('ledger', 'Research records', `<div class="lab-records">${content}</div>`,
    `<div class="lab-tabs">${buttons}</div>${action('backtest', result ? 'Full report' : 'Compare runs')}`);
}

function preview(state, plots) {
  const { data, dataError, strategy, loading } = state;
  const candles = data?.candles.slice(data.tradeStart) || [];
  const message = dataError ? esc(dataError.message) : loading ? 'Loading historical bars…' : 'Run the strategy to compare returns, risk and simulated trades.';
  const summary = `<div class="lab-intro"><strong>${dataError ? 'History unavailable' : loading ? 'Checking coverage' : 'Ready for a historical run'}</strong>${note(message)}
    ${dataError ? '<button type="button" class="bt-button" data-retry>Retry history</button>' : ''}
    <dl>${[['Initial capital', money(strategy.capital.initial)], ['Benchmark', esc(strategy.benchmark || `${strategy.symbol} hold`)], ['Bars in window', data ? candles.length.toLocaleString() : '—']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
  plots.prices = { times: candles.map(c => c.time), series: [{ label: `${strategy.symbol} close`, color: 'color-ice', values: candles.map(c => c.close) }] };
  return box('stats', 'Quick stats', summary) +
    box('equity', 'Price history', data ? curve('prices', plots.prices) : note(loading ? 'Waiting for price history…' : 'No closing prices available.')) +
    box('drawdown', 'Data coverage', data ? note(`${esc(data.meta.provider)} / ${esc(data.meta.freshness)} / ${data.meta.adjusted ? 'Adjusted' : 'Unadjusted'}`) +
      note(`${dateOf(candles[0].time)} – ${dateOf(candles.at(-1).time)}`) + note(esc(data.meta.coverageNote || '')) + action('explorer', 'Inspect candles') : note(message));
}

export function mountLaboratory(root, app) {
  let search;
  let selected = 'Trades';
  function render() {
    const state = app.state;
    const { result, analytics } = state;
    const plots = {};
    let html;
    root.parentElement.classList.toggle('lab-ready', !!result);
    if (result) {
      const times = result.equity.map(point => point.time);
      plots.equity = { times, series: comparison(result, analytics) };
      plots.drawdown = { times, series: [{ label: 'From peak', color: 'neg', values: analytics.drawdown.map(p => p.value) }] };
      const months = [...analytics.monthly].reverse();
      const stale = state.runState !== 'done';
      html = box('stats', 'Quick stats', stats(analytics), `<span class="lab-fill">${stale ? 'Previous run / ' : ''}${esc(result.strategy.symbol)} ${esc(result.strategy.interval)}</span>`) +
        box('equity', 'Equity curve', curve('equity', plots.equity)) +
        box('drawdown', 'Drawdown', curve('drawdown', plots.drawdown), `<b class="negative">${pct(-analytics.summary.maxDrawdown)}</b>`) +
        box('distribution', 'Trade distribution', distribution(analytics.summary)) +
        box('months', 'Monthly returns', heat(months.map(m => m.months), 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), months.map(m => m.year), pct));
    } else html = preview(state, plots);
    root.innerHTML = html + diagnostics(search) + ledger(state, selected) +
      '<small class="lab-warning">Historical simulation only. Historical performance is not a guarantee of future results.</small>';
    bindCurves(root, plots, !DAILY_FAMILY.has((result?.strategy || state.strategy).interval));
    const strip = document.createElement('div');
    strip.className = 'lab-strip';
    root.append(strip);
    for (const id of defaults) {
      const pane = $(`[data-box="${id}"]`, root);
      if (pane) strip.append(pane);
    }
    dock();
  }

  // Reorder the analysis panes without rebuilding the form or losing its focus.
  const defaults = ['distribution', 'months', 'sensitivity', 'ranking'];
  let order = loadUi().analysisOrder;
  if (!Array.isArray(order) || order.length !== defaults.length || !defaults.every(id => order.includes(id))) order = [...defaults];
  function dock() {
    for (const id of order) {
      const pane = $(`[data-box="${id}"]`, root);
      if (!pane) continue;
      pane.style.order = order.indexOf(id);
      const head = $('.lab-head', pane);
      head.draggable = true;
      head.title = 'Drag to swap panels or use Alt and the left or right arrow key';
      head.tabIndex = 0;
    }
  }
  function swap(a, b) {
    const i = order.indexOf(a);
    const j = order.indexOf(b);
    if (i < 0 || j < 0) return;
    [order[i], order[j]] = [order[j], order[i]];
    saveUi({ ...loadUi(), analysisOrder: order });
    dock();
  }
  const paneId = event => event.target.closest('[data-box]')?.dataset.box;
  root.ondragstart = event => event.dataTransfer.setData('text/plain', paneId(event));
  root.ondragover = event => { if (order.includes(paneId(event))) event.preventDefault(); };
  root.ondrop = event => { event.preventDefault(); swap(event.dataTransfer.getData('text/plain'), paneId(event)); };
  root.onkeydown = event => {
    if (event.key === 'Escape') $('.lab-expanded [data-expand]', root)?.click();
    if (!event.altKey || !event.target.draggable || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const visible = order.filter(id => $(`[data-box="${id}"]`, root));
    const id = paneId(event);
    swap(id, visible[visible.indexOf(id) + (event.key === 'ArrowRight' ? 1 : -1)]);
  };
  root.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { view, ledger: tab, retry, expand } = button.dataset;
    if (view) app.switchTab(view);
    if (retry !== undefined) app.reload();
    if (tab) {
      selected = tab;
      $('[data-box="ledger"]', root).outerHTML = ledger(app.state, selected);
      $(`[data-ledger="${tab}"]`, root).focus({ preventScroll: true });
    }
    if (expand !== undefined) {
      const pane = button.closest('[data-box]');
      const open = pane.classList.toggle('lab-expanded');
      button.title = `${open ? 'Restore' : 'Expand'} ${pane.getAttribute('aria-label')}`;
      button.setAttribute('aria-label', button.title);
      button.innerHTML = icon(open ? 'close' : 'expand', 14);
    }
  };
  app.on('optimization', result => { search = result; render(); });
  app.on('strategy', () => { search = null; render(); });
  app.on('loading', () => { search = null; render(); });
  app.on('data', render);
  app.on('runState', status => { if (status !== 'done') render(); });
  app.on('result', () => {
    selected = 'Trades';
    render();
    if (app.state.tab === 'strategy' && matchMedia('(max-width: 960px)').matches) $('[data-box="stats"]', root).scrollIntoView({ block: 'start' });
  });
  app.on('show', tab => { if (tab === 'strategy') render(); });
  render();
}
