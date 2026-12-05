// Performance analytics for the last backtest: full metric set (with
// insufficiency notes), monthly return heatmap, distributions, long/short,
// weekday and exit-reason breakdowns, and rolling statistics.
import { LineChart } from '../../../charts/LineChart.js';
import { SeriesChart } from '../chart.js';
import { barChartSvg, columnChartSvg } from '../../../backtesting/research/charts.js';
import { heatCell } from './shared.js';
import { $, emptyState, formatInteger, metricList, money, pct, ratio, section, table } from '../ui.js';
import { exitLabel } from './backtest.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toneOf = value => (value === null || value === undefined ? '' : value >= 0 ? 'positive' : 'negative');
const plain = value => pct(value, 1).replace('+', '');

export function mountAnalytics(panel, app) {
  panel.innerHTML = `<div class="bt-analytics"><div id="an-empty"></div><div id="an-body" hidden>
    <div class="bt-grid-3" id="an-metrics"></div>
    <div id="an-monthly"></div>
    <div class="bt-grid-2" id="an-dist"></div>
    <div class="bt-grid-3" id="an-breakdown"></div>
    <div class="bt-section"><header class="bt-section-head"><h2>Rolling statistics</h2><span class="bt-section-note" id="an-rolling-note"></span></header>
      <div class="bt-grid-2">
        <div><h3 class="bt-subhead">Rolling return, volatility and drawdown</h3><div class="bt-chart-holder bt-chart-small"><canvas id="an-roll-ret" aria-label="Rolling return and drawdown"></canvas></div></div>
        <div><h3 class="bt-subhead">Rolling Sharpe ratio</h3><div class="bt-chart-holder bt-chart-small"><canvas id="an-roll-sharpe" aria-label="Rolling Sharpe ratio"></canvas></div></div>
      </div>
      <div id="an-roll-win"></div>
    </div>
  </div></div>`;
  const rollReturn = new LineChart($('#an-roll-ret', panel));
  const rollSharpe = new SeriesChart($('#an-roll-sharpe', panel), value => value.toFixed(2));

  function render() {
    const { result, analytics } = app.state;
    $('#an-body', panel).hidden = !result;
    $('#an-empty', panel).innerHTML = result ? '' : emptyState('No results to analyse', 'Run a backtest to see the full performance breakdown.', '<button class="bt-button bt-primary" type="button" data-run>Run backtest</button>');
    if (!result) return;
    const s = analytics.summary;
    const b = analytics.benchmark;
    const flag = analytics.insufficient;
    $('#an-metrics', panel).innerHTML = section('Returns', metricList([
      { label: 'Initial capital', value: money(s.initialCapital) },
      { label: 'Final equity', value: money(s.finalEquity) },
      { label: 'Net profit', value: money(s.netProfit), tone: toneOf(s.netProfit) },
      { label: 'Total return', value: pct(s.totalReturn), tone: toneOf(s.totalReturn) },
      { label: 'CAGR', value: pct(s.cagr), tone: toneOf(s.cagr), note: flag.cagr },
      { label: 'Annualised return', value: pct(s.annualizedReturn), note: flag.cagr },
      { label: 'Span', value: `${s.spanDays.toFixed(0)} days` },
      { label: b ? `Benchmark (${b.label})` : 'Benchmark', value: b ? pct(b.totalReturn) : '—', tone: toneOf(b?.totalReturn) },
      { label: 'Excess return', value: b ? pct(b.excessReturn) : '—', tone: toneOf(b?.excessReturn) },
    ])) + section('Risk-adjusted', metricList([
      { label: 'Volatility (ann.)', value: plain(s.volatility), note: flag.sharpe },
      { label: 'Sharpe', value: ratio(s.sharpe), note: flag.sharpe },
      { label: 'Sortino', value: ratio(s.sortino), note: flag.sharpe },
      { label: 'Calmar', value: ratio(s.calmar), note: flag.cagr },
      { label: 'Max drawdown', value: pct(-s.maxDrawdown), tone: 'negative' },
      { label: 'Longest drawdown', value: `${analytics.maxDrawdownDurationDays.toFixed(0)} days` },
      { label: 'Beta', value: ratio(b?.beta) },
      { label: 'Alpha (ann.)', value: pct(b?.alpha) },
      { label: 'Information ratio', value: ratio(b?.informationRatio) },
    ])) + section('Trades', metricList([
      { label: 'Trades', value: formatInteger(s.totalTrades), note: flag.trades },
      { label: 'Win rate', value: plain(s.winRate), note: flag.trades },
      { label: 'Profit factor', value: ratio(s.profitFactor), note: flag.trades },
      { label: 'Expectancy / trade', value: money(s.expectancy, 2), tone: toneOf(s.expectancy) },
      { label: 'Average win', value: money(s.averageWin, 2), tone: 'positive' },
      { label: 'Average loss', value: money(s.averageLoss, 2), tone: 'negative' },
      { label: 'Payoff ratio', value: ratio(s.payoffRatio) },
      { label: 'Best trade', value: s.bestTrade ? pct(s.bestTrade.return) : '—', tone: 'positive' },
      { label: 'Worst trade', value: s.worstTrade ? pct(s.worstTrade.return) : '—', tone: 'negative' },
      { label: 'Avg holding', value: s.averageHoldDays === null ? '—' : `${s.averageBarsHeld.toFixed(1)} bars · ${s.averageHoldDays.toFixed(1)} days` },
      { label: 'Max consecutive W / L', value: `${s.maxConsecutiveWins} / ${s.maxConsecutiveLosses}` },
      { label: 'Exposure', value: plain(s.exposure) },
      { label: 'Turnover (ann.)', value: s.annualTurnover === null ? '—' : `${s.annualTurnover.toFixed(1)}×`, note: flag.cagr },
      { label: 'Costs paid', value: money(s.totalCommission + s.totalSlippage, 2) },
    ]));

    const monthly = analytics.monthly;
    $('#an-monthly', panel).innerHTML = section('Monthly returns', monthly.length ? `<div class="bt-table-wrap"><table class="bt-table bt-heat"><thead><tr><th scope="col">Year</th>${MONTHS.map(month => `<th scope="col">${month}</th>`).join('')}<th scope="col">Year</th></tr></thead><tbody>
      ${monthly.map(row => `<tr><th scope="row">${row.year}</th>${row.months.map((value, index) => heatCell(value, 0.1, `${MONTHS[index]} ${row.year}`)).join('')}${heatCell(row.total, 0.3, `${row.year} total`, 'bt-heat-total')}</tr>`).join('')}
    </tbody></table></div>` : '<p class="bt-empty-inline">Not enough history for monthly returns.</p>', { note: 'Month-end equity, New York dates. Partial first and last months.' });

    const dist = analytics.distributions;
    const columns = (bins, format) => bins.map(bin => ({ label: format((bin.from + bin.to) / 2), value: bin.count, color: (bin.from + bin.to) / 2 >= 0 ? 'rgba(56,192,138,.6)' : 'rgba(224,93,107,.6)' }));
    $('#an-dist', panel).innerHTML = section('Trade return distribution', dist.tradeReturns.length ? columnChartSvg({ items: columns(dist.tradeReturns, value => `${(value * 100).toFixed(1)}%`), format: value => `${value} trades`, labelEvery: 4 }) : '<p class="bt-empty-inline">No closed trades.</p>')
      + section('Daily return distribution', dist.dailyReturns.length ? columnChartSvg({ items: columns(dist.dailyReturns, value => `${(value * 100).toFixed(1)}%`), format: value => `${value} days`, labelEvery: 5 }) : '<p class="bt-empty-inline">No daily returns.</p>')
      + section('Holding period', dist.holdingBars.length ? columnChartSvg({ items: dist.holdingBars.map(bin => ({ label: `${Math.round((bin.from + bin.to) / 2)}`, value: bin.count, color: 'rgba(167,139,250,.6)' })), format: value => `${value} trades`, labelEvery: 2 }) : '<p class="bt-empty-inline">No closed trades.</p>', { note: 'Bars held' })
      + section('Trade P&L distribution', dist.tradePnl.length ? columnChartSvg({ items: columns(dist.tradePnl, value => money(value)), format: value => `${value} trades`, labelEvery: 4 }) : '<p class="bt-empty-inline">No closed trades.</p>');

    $('#an-breakdown', panel).innerHTML = section('Long vs short', table(['Side', 'Trades', 'Win rate', 'Net P&L', 'Avg return', 'PF'], analytics.bySide.map(row => `<tr><td>${row.side}</td><td class="num">${row.trades}</td><td class="num">${plain(row.winRate)}</td><td class="num ${toneOf(row.netPnl)}">${money(row.netPnl)}</td><td class="num">${pct(row.averageReturn)}</td><td class="num">${ratio(row.profitFactor)}</td></tr>`)))
      + section('By entry weekday', analytics.byWeekday.length ? barChartSvg({ items: analytics.byWeekday.map(row => ({ label: `${row.name} (${row.trades})`, value: row.netPnl, note: `win rate ${plain(row.winRate)}` })), format: value => money(value), labelWidth: 80 }) : '<p class="bt-empty-inline">No trades.</p>', { note: 'Net P&L, New York weekday' })
      + section('Exit reasons', analytics.byExitReason.length ? barChartSvg({ items: analytics.byExitReason.map(row => ({ label: exitLabel(row.reason), value: row.count, color: 'rgba(167,139,250,.55)' })), format: value => `${value}`, labelWidth: 120 }) : '<p class="bt-empty-inline">No trades.</p>');

    const rolling = analytics.rolling;
    $('#an-rolling-note', panel).textContent = rolling ? `${rolling.window}-day windows` : `Needs at least ${2 * 63} daily observations; this run has ${s.dailyObservations}.`;
    rollReturn.setData(rolling ? [
      { label: 'Return', color: '#a78bfa', points: rolling.returns },
      { label: 'Volatility', color: '#6fb6c9', points: rolling.volatility },
      { label: 'Drawdown', color: '#e05d6b', points: rolling.drawdown },
    ] : []);
    rollSharpe.setData(rolling ? [
      { label: 'Sharpe', color: '#d8a548', points: rolling.sharpe.filter(point => point.value !== null) },
      { label: 'Zero', color: '#4a5468', dashed: true, points: rolling.sharpe.map(point => ({ time: point.time, value: 0 })) },
    ] : []);
    const win = analytics.rollingWinRate;
    $('#an-roll-win', panel).innerHTML = win ? `<p class="bt-note">Rolling ${win.window}-trade win rate ranged from ${plain(Math.min(...win.series.map(point => point.value)))} to ${plain(Math.max(...win.series.map(point => point.value)))}; latest ${plain(win.series.at(-1).value)}.</p>` : `<p class="bt-note">Rolling win rate needs at least 20 closed trades.</p>`;
  }

  panel.addEventListener('click', event => { if (event.target.closest('[data-run]')) app.run({ switchTo: null }); });
  app.on('result', render);
  app.on('show', key => { if (key === 'analytics') requestAnimationFrame(() => { rollReturn.render(); rollSharpe.render(); }); });
  render();
  return {};
}

