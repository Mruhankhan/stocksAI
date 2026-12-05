// Risk analysis for the last backtest: tail risk (historical VaR / CVaR),
// drawdown episodes and underwater curve, exposure over time, concentration,
// correlation and an explicitly-labelled risk-of-ruin estimate.
import { LineChart } from '../../../charts/LineChart.js';
import { columnChartSvg } from '../../../backtesting/research/charts.js';
import { historicalVaR } from '../../../quant/analytics.js';
import { nyMonth } from '../../../quant/time.js';
import { correlationTable } from './shared.js';
import { $, dateOf, emptyState, escapeHtml, metricList, money, pct, section, table } from '../ui.js';

const plain = (value, digits = 2) => pct(value, digits).replace('+', '');

function worstWindow(returns, times, size) {
  let worst = null;
  for (let index = size - 1; index < returns.length; index += 1) {
    let growth = 1;
    for (let k = index - size + 1; k <= index; k += 1) growth *= 1 + returns[k];
    if (worst === null || growth - 1 < worst.value) worst = { value: growth - 1, time: times[index] };
  }
  return worst;
}

export function mountRisk(panel, app) {
  panel.innerHTML = `<div class="bt-risk"><div id="rk-empty"></div><div id="rk-body" hidden>
    <div class="bt-grid-3" id="rk-top"></div>
    <div class="bt-grid-2">
      <div class="bt-chart-card"><header class="bt-section-head"><h2>Underwater curve</h2><span class="bt-section-note">Distance below the running equity peak</span></header><div class="bt-chart-holder bt-chart-small"><canvas id="rk-under" aria-label="Underwater equity chart"></canvas></div></div>
      <div class="bt-chart-card"><header class="bt-section-head"><h2>Exposure</h2><span class="bt-section-note">Long and short market value as a share of equity</span></header><div class="bt-chart-holder bt-chart-small"><canvas id="rk-exposure" aria-label="Exposure over time"></canvas></div></div>
    </div>
    <div class="bt-grid-2" id="rk-mid"></div>
    <div class="bt-grid-2" id="rk-bottom"></div>
  </div></div>`;
  const under = new LineChart($('#rk-under', panel));
  const exposure = new LineChart($('#rk-exposure', panel));

  function render() {
    const { result, analytics } = app.state;
    $('#rk-body', panel).hidden = !result;
    $('#rk-empty', panel).innerHTML = result ? '' : emptyState('No risk profile yet', 'Run a backtest to measure drawdowns, tail risk and exposure.', '<button class="bt-button bt-primary" type="button" data-run>Run backtest</button>');
    if (!result) return;
    const s = analytics.summary;
    const returns = analytics.dailyReturns;
    const v95 = historicalVaR(returns, 0.95);
    const v99 = historicalVaR(returns, 0.99);
    const equity = result.equity;
    // Daily times aligned with returns (returns[i] is the change into day i).
    const dayTimes = [];
    const seen = new Set();
    for (const point of equity) { const key = Math.floor(point.time / 86400); if (!seen.has(key)) { seen.add(key); dayTimes.push(point.time); } }
    const times = dayTimes.slice(-returns.length);
    const worstDay = worstWindow(returns, times, 1);
    const worstWeek = worstWindow(returns, times, 5);
    const worstMonth = worstWindow(returns, times, 21);
    const insufficient = returns.length < 30;
    const intraday = app.intraday();
    const capital = s.finalEquity;

    $('#rk-top', panel).innerHTML = section('Tail risk (1-day, historical)', metricList([
      { label: 'VaR 95%', value: plain(v95.valueAtRisk), tone: 'negative', note: insufficient ? analytics.insufficient.sharpe : '' },
      { label: 'CVaR 95%', value: plain(v95.conditionalValueAtRisk), tone: 'negative', note: insufficient ? analytics.insufficient.sharpe : '' },
      { label: 'VaR 99%', value: plain(v99.valueAtRisk), tone: 'negative', note: insufficient ? analytics.insufficient.sharpe : '' },
      { label: 'CVaR 99%', value: plain(v99.conditionalValueAtRisk), tone: 'negative', note: insufficient ? analytics.insufficient.sharpe : '' },
      { label: 'VaR 95% in dollars', value: v95.valueAtRisk === null ? '—' : money(v95.valueAtRisk * capital), note: 'At final equity' },
      { label: 'Daily observations', value: String(returns.length) },
    ]) + '<p class="bt-note">Historical simulation on the strategy\'s own daily returns: no normality assumption, but only as good as the history it saw.</p>')
      + section('Drawdown', metricList([
        { label: 'Max drawdown', value: pct(-s.maxDrawdown), tone: 'negative' },
        { label: 'Longest drawdown', value: `${analytics.maxDrawdownDurationDays.toFixed(0)} days` },
        { label: 'Downside deviation', value: plain(s.downsideDeviation), note: analytics.insufficient.sharpe },
        { label: 'Worst day', value: worstDay ? `${pct(worstDay.value)} <small>${dateOf(worstDay.time, false)}</small>` : '—', tone: 'negative' },
        { label: 'Worst 5 days', value: worstWeek ? `${pct(worstWeek.value)} <small>to ${dateOf(worstWeek.time, false)}</small>` : '—', tone: 'negative' },
        { label: 'Worst 21 days', value: worstMonth ? `${pct(worstMonth.value)} <small>to ${dateOf(worstMonth.time, false)}</small>` : '—', tone: 'negative' },
      ]))
      + section('Risk of ruin', analytics.riskOfRuin ? metricList([
        { label: 'Estimated probability', value: analytics.riskOfRuin.estimate === null ? '—' : plain(analytics.riskOfRuin.estimate, 1), tone: analytics.riskOfRuin.estimate > 0.05 ? 'negative' : '' },
        { label: 'Risk per trade used', value: plain(analytics.riskOfRuin.riskPerTrade, 2) },
        { label: 'Win rate / payoff', value: `${plain(s.winRate, 1)} / ${s.payoffRatio === null ? '—' : s.payoffRatio.toFixed(2)}` },
      ]) + `<p class="bt-note">${escapeHtml(analytics.riskOfRuin.warning)} Method: ${escapeHtml(analytics.riskOfRuin.method)}.</p>` : `<p class="bt-empty-inline">${escapeHtml(analytics.insufficient.ruin)}</p>`);

    under.setData([
      { label: 'Strategy', color: '#E2584F', points: analytics.drawdown },
      ...(analytics.benchmarkDrawdown.length ? [{ label: analytics.benchmark?.label || 'Benchmark', color: '#6F9BD2', dashed: true, points: analytics.benchmarkDrawdown }] : []),
    ]);
    exposure.setData([
      { label: 'Long %', color: '#3DB27E', fill: true, points: equity.map(point => ({ time: point.time, value: point.equity > 0 ? point.longValue / point.equity : 0 })) },
      { label: 'Short %', color: '#E2584F', fill: true, points: equity.map(point => ({ time: point.time, value: point.equity > 0 ? -point.shortValue / point.equity : 0 })) },
    ]);

    const periods = analytics.drawdownPeriods;
    const bins = analytics.distributions.dailyReturns;
    const varLine = v95.valueAtRisk === null ? null : -v95.valueAtRisk;
    $('#rk-mid', panel).innerHTML = section('Largest drawdown episodes', table(['Depth', 'Peak', 'Trough', 'Recovered', 'Duration'], periods.map(period => `
        <tr><td class="num negative">${pct(period.depth)}</td><td>${dateOf(period.peakTime, intraday)}</td><td>${dateOf(period.troughTime, intraday)}</td><td>${period.recovered ? dateOf(period.recoveryTime, intraday) : '<em>not yet</em>'}</td><td class="num">${period.durationDays.toFixed(0)} d</td></tr>`), { empty: 'Equity never fell below a prior peak.' }))
      + section('Daily return distribution', bins.length ? columnChartSvg({ items: bins.map(bin => { const mid = (bin.from + bin.to) / 2; return { label: `${(mid * 100).toFixed(1)}%`, value: bin.count, color: varLine !== null && bin.to <= varLine + 1e-12 ? 'rgba(226,88,79,.85)' : mid >= 0 ? 'rgba(61,178,126,.5)' : 'rgba(226,88,79,.4)' }; }), format: value => `${value} days`, labelEvery: 5 }) : '<p class="bt-empty-inline">No daily returns.</p>', { note: 'Bars at or beyond the 95% VaR are highlighted' });

    const s2 = result.strategy;
    const maxGross = Math.max(0, ...equity.map(point => (point.equity > 0 ? point.gross / point.equity : 0)));
    const months = new Set(result.trades.map(trade => nyMonth(trade.entryTime))).size;
    $('#rk-bottom', panel).innerHTML = section('Correlation (daily returns)', analytics.correlations.labels.length > 1 ? correlationTable(analytics.correlations.labels, analytics.correlations.matrix) : '<p class="bt-empty-inline">Needs a benchmark or the underlying series.</p>')
      + section('Concentration and sizing', metricList([
        { label: 'Instruments', value: `1 (${escapeHtml(s2.symbol)})` },
        { label: 'Single-name weight', value: '100% of risk' },
        { label: 'Peak gross exposure', value: plain(maxGross, 0) },
        { label: 'Time in market', value: plain(s.exposure, 1) },
        { label: 'Max concurrent positions', value: String(Math.max(0, ...equity.map(point => point.positions))) },
        { label: 'Months with new trades', value: String(months) },
      ]) + '<p class="bt-note">Single-symbol strategy, so all risk sits in one name. Sector and factor exposure are not shown because no sector classification is loaded for this data source.</p>');
  }

  panel.addEventListener('click', event => { if (event.target.closest('[data-run]')) app.run({ switchTo: null }); });
  app.on('result', render);
  app.on('show', key => { if (key === 'risk') requestAnimationFrame(() => { under.render(); exposure.render(); }); });
  render();
  return {};
}
