// Historical Market Explorer: real provider candles with zoom/pan/crosshair,
// overlays, an oscillator pane, drawing tools, date navigation, strategy
// trade markers, and a "what happened on this date" inspector.
import { ResearchChart, OVERLAY_COLORS, SeriesChart } from '../chart.js';
import { bollinger, ema, macd, rsi, sma, vwap } from '#lib/quant/indicators.js';
import { operandLabel, operandSeries, strategyOverlays } from '#lib/quant/strategy.js';
import { icon } from '#components/icons.js';
import { $, $$, dateOf, emptyState, escapeHtml, formatInteger, isoDate, metricList, pct, price, section } from '../ui.js';
import { nyDate } from '#lib/quant/time.js';

const STUDIES = [
  ['ema20', 'EMA 20'], ['sma50', 'SMA 50'], ['sma200', 'SMA 200'], ['bb', 'Bollinger 20/2'], ['vwap', 'VWAP'],
];
const RANGES = [['1M', 30], ['3M', 91], ['6M', 182], ['1Y', 365], ['5Y', 1826], ['All', Infinity]];

export function mountExplorer(panel, app) {
  panel.innerHTML = `
  <div class="bt-explorer">
    <div class="bt-toolbar" role="toolbar" aria-label="Chart tools">
      <div class="bt-segmented" role="group" aria-label="Visible range">${RANGES.map(([label]) => `<button type="button" data-range="${label}">${label}</button>`).join('')}</div>
      <label class="bt-inline-field">Go to<input type="date" id="ex-goto" aria-label="Go to date"></label>
      <div class="bt-segmented" role="group" aria-label="Drawing tools">
        ${[['cursor', 'Pan / inspect'], ['trend', 'Trend line'], ['level', 'Horizontal level'], ['box', 'Box']].map(([tool, label]) => `<button type="button" data-tool="${tool}" aria-pressed="${tool === 'cursor'}" title="${label}" aria-label="${label}">${icon(tool === 'cursor' ? 'cursor' : tool, 15)}</button>`).join('')}
        <button type="button" data-tool-clear title="Clear drawings" aria-label="Clear drawings">${icon('trash', 15)}</button>
      </div>
      <details class="bt-menu"><summary>Studies</summary><div class="bt-menu-body">
        <label><input type="checkbox" id="ex-strategy-overlays" checked> Strategy indicators</label>
        ${STUDIES.map(([key, label]) => `<label><input type="checkbox" data-study="${key}"> ${label}</label>`).join('')}
        <label><input type="checkbox" id="ex-volume" checked> Volume</label>
        <label><input type="checkbox" id="ex-trades" checked> Backtest trades</label>
        <label>Oscillator <select id="ex-osc"><option value="rsi">RSI 14</option><option value="macd">MACD 12/26/9</option><option value="none">None</option></select></label>
      </div></details>
    </div>
    <div class="bt-chart-stack">
      <div class="bt-data-window" id="ex-data-window">Move over the chart to inspect a candle</div>
      <div class="bt-chart-holder bt-chart-main"><canvas id="ex-chart" tabindex="0" aria-label="Historical candlestick chart. Arrow keys pan, plus and minus zoom."></canvas><div class="bt-chart-state" id="ex-state" hidden></div></div>
      <div class="bt-chart-holder bt-chart-osc" id="ex-osc-holder"><canvas id="ex-osc-chart" aria-label="Oscillator for the visible range"></canvas></div>
    </div>
    <div class="bt-explorer-side">
      <div id="ex-coverage"></div>
      ${section('What happened on a date', `<form class="bt-inline-form" id="ex-inspect-form" data-tour="ex-inspect-form"><input type="date" id="ex-inspect-date" required aria-label="Date to inspect"><button class="bt-button" type="submit">Inspect</button></form><div id="ex-inspect"></div>`)}
    </div>
  </div>`;

  const chart = new ResearchChart($('#ex-chart', panel), $('#ex-data-window', panel));
  const osc = new SeriesChart($('#ex-osc-chart', panel), value => value.toFixed(2));
  const studies = new Set();
  let drawings = [];
  chart.onDrawing = drawing => { drawings.push(drawing); chart.drawings = drawings; chart.render(); };
  let oscFrame = null;
  const baseRender = chart.render.bind(chart);
  chart.render = () => {
    baseRender();
    cancelAnimationFrame(oscFrame);
    oscFrame = requestAnimationFrame(renderOscillator);
  };

  function candles() { return app.state.data?.candles || []; }

  function overlays() {
    const list = [];
    const data = candles();
    if (!data.length) return list;
    const closes = data.map(candle => candle.close);
    let color = 0;
    if ($('#ex-strategy-overlays', panel).checked) {
      const cache = new Map();
      for (const operand of strategyOverlays(app.state.strategy)) {
        if (['rsi', 'macd', 'atr', 'volumeSma'].includes(operand.name)) continue; // not on the price scale
        list.push({ label: operandLabel(operand), values: operandSeries(data, operand, cache), color: OVERLAY_COLORS[color++ % OVERLAY_COLORS.length] });
      }
    }
    if (studies.has('ema20')) list.push({ label: 'EMA 20', values: ema(closes, 20), color: OVERLAY_COLORS[color++ % 6] });
    if (studies.has('sma50')) list.push({ label: 'SMA 50', values: sma(closes, 50), color: OVERLAY_COLORS[color++ % 6] });
    if (studies.has('sma200')) list.push({ label: 'SMA 200', values: sma(closes, 200), color: OVERLAY_COLORS[color++ % 6] });
    if (studies.has('bb')) {
      const bands = bollinger(closes, 20, 2);
      const bandColor = OVERLAY_COLORS[color++ % 6];
      list.push({ label: 'BB 20/2', values: bands.upper, color: bandColor, dashed: true }, { values: bands.middle, color: bandColor }, { values: bands.lower, color: bandColor, dashed: true });
    }
    if (studies.has('vwap')) list.push({ label: 'VWAP', values: vwap(data), color: OVERLAY_COLORS[color++ % 6] });
    return list;
  }

  function renderOscillator() {
    const kind = $('#ex-osc', panel).value;
    $('#ex-osc-holder', panel).hidden = kind === 'none';
    const data = candles();
    if (kind === 'none' || !chart.frame || data.length < 2) return;
    const { first, last } = chart.frame;
    const closes = data.map(candle => candle.close);
    const slice = (values, from = first, to = last) => values.slice(from, to).map((value, index) => ({ time: data[from + index].time, value: value ?? NaN }));
    if (kind === 'rsi') {
      const values = rsi(closes, 14);
      const points = slice(values);
      osc.setData([
        { label: 'RSI 14', color: '#D6A64A', points },
        { label: '70', color: 'rgba(217,119,112,.6)', dashed: true, points: points.map(point => ({ time: point.time, value: 70 })) },
        { label: '30', color: 'rgba(103,183,194,.6)', dashed: true, points: points.map(point => ({ time: point.time, value: 30 })) },
      ]);
    } else {
      const m = macd(closes);
      osc.setData([
        { label: 'MACD', color: '#D6A64A', points: slice(m.macd) },
        { label: 'Signal', color: '#BFAF8C', points: slice(m.signal) },
      ]);
    }
  }

  function renderCoverage() {
    const data = app.state.data;
    const el = $('#ex-coverage', panel);
    if (!data) { el.innerHTML = ''; return; }
    const meta = data.meta;
    const list = data.candles;
    const intraday = app.intraday();
    el.innerHTML = section('Data coverage', metricList([
      { label: 'First candle', value: dateOf(list[0].time, intraday) },
      { label: 'Last candle', value: dateOf(list.at(-1).time, intraday) },
      { label: 'Candles', value: formatInteger(list.length) },
      { label: 'Provider', value: escapeHtml(meta.provider) },
      { label: 'Status', value: escapeHtml(meta.freshness) },
      { label: 'Prices', value: meta.adjusted ? 'Split & dividend adjusted' : 'Unadjusted' },
    ]) + `<p class="bt-note">${escapeHtml(meta.coverageNote)}.${meta.aggregatedFrom ? ` Built from ${escapeHtml(meta.aggregatedFrom)} bars.` : ''} ${meta.gaps?.gapsOver7Days ? `${meta.gaps.gapsOver7Days} gap(s) longer than 7 days in the provider data.` : ''}</p>`
      + (meta.warnings?.length ? `<ul class="bt-warnings">${meta.warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>` : ''));
  }

  function inspect(date) {
    const data = candles();
    const target = $('#ex-inspect', panel);
    const index = data.findIndex(candle => nyDate(candle.time) >= date);
    if (index < 0) { target.innerHTML = '<p class="bt-empty-inline">That date is after the loaded data.</p>'; return; }
    const candle = data[index];
    const previous = data[index - 1];
    const sameDay = nyDate(candle.time) === date;
    const avgVolume = data.slice(Math.max(0, index - 20), index).reduce((sum, item) => sum + (item.volume || 0), 0) / Math.max(1, Math.min(20, index));
    const forward = steps => (data[index + steps] ? data[index + steps].close / candle.close - 1 : null);
    target.innerHTML = `${sameDay ? '' : `<p class="bt-note">No candle on ${escapeHtml(date)} (market closed or outside coverage); showing the next one.</p>`}`
      + metricList([
        { label: 'Candle', value: dateOf(candle.time, app.intraday()) },
        { label: 'Open / close', value: `${price(candle.open)} → ${price(candle.close)}` },
        { label: 'High / low', value: `${price(candle.high)} / ${price(candle.low)}` },
        { label: 'Change vs prior close', value: previous ? pct(candle.close / previous.close - 1) : '—', tone: previous && candle.close >= previous.close ? 'positive' : 'negative' },
        { label: 'Range', value: pct((candle.high - candle.low) / candle.open) },
        { label: 'Volume vs 20-bar avg', value: avgVolume ? `${(candle.volume / avgVolume).toFixed(2)}×` : '—' },
        { label: 'Next 5 bars', value: pct(forward(5)), tone: forward(5) >= 0 ? 'positive' : 'negative' },
        { label: 'Next 20 bars', value: pct(forward(20)), tone: forward(20) >= 0 ? 'positive' : 'negative' },
      ]) + '<p class="bt-note">Forward returns are hindsight for study only; the backtest and replay never use them for decisions.</p>';
    chart.goToTime(candle.time);
  }

  function refresh(resetView = false) {
    const data = app.state.data;
    const stateEl = $('#ex-state', panel);
    if (!data) {
      chart.setData([]);
      stateEl.hidden = false;
      stateEl.innerHTML = app.state.loading ? '<p>Loading historical candles…</p>' : emptyState('No candles loaded', app.state.dataError?.message || 'Choose a symbol and timeframe.', '<button class="bt-button" type="button" data-retry>Retry</button>');
      renderCoverage();
      return;
    }
    stateEl.hidden = true;
    chart.indicators.volume = $('#ex-volume', panel).checked;
    chart.overlays = overlays();
    const result = app.state.result;
    chart.trades = $('#ex-trades', panel).checked && result && result.candles.length === data.candles.length && result.candles[0].time === data.candles[0].time ? result.trades : [];
    chart.setDaily(!app.intraday());
    chart.setData(data.candles, resetView);
    renderCoverage();
    $('#ex-goto', panel).min = isoDate(data.candles[0].time);
    $('#ex-goto', panel).max = isoDate(data.candles.at(-1).time);
  }

  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.retry !== undefined) app.reload();
    if (button.dataset.range) {
      const days = RANGES.find(([label]) => label === button.dataset.range)[1];
      const data = candles();
      if (!data.length) return;
      const from = days === Infinity ? data[0].time : data.at(-1).time - days * 86400;
      const index = Math.max(0, data.findIndex(candle => candle.time >= from));
      const count = data.length - index;
      chart.spacing = Math.max(1, Math.min(48, chart.plotWidth / Math.max(10, count)));
      chart.followLive = true;
      chart.clampViewport();
      chart.render();
    }
    if (button.dataset.tool) {
      chart.tool = button.dataset.tool;
      $$('[data-tool]', panel).forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    }
    if (button.dataset.toolClear !== undefined) { drawings = []; chart.drawings = []; chart.render(); }
  });
  panel.addEventListener('change', event => {
    if (event.target.dataset.study) {
      if (event.target.checked) studies.add(event.target.dataset.study); else studies.delete(event.target.dataset.study);
      refresh();
    } else if (['ex-strategy-overlays', 'ex-volume', 'ex-trades'].includes(event.target.id)) refresh();
    else if (event.target.id === 'ex-osc') renderOscillator();
    else if (event.target.id === 'ex-goto' && event.target.value) {
      if (!chart.goToTime(Date.parse(`${event.target.value}T00:00:00Z`) / 1000)) app.toast('That date is outside the loaded data.', 'warn');
    }
  });
  $('#ex-inspect-form', panel).addEventListener('submit', event => { event.preventDefault(); inspect($('#ex-inspect-date', panel).value); });

  app.on('data', () => refresh(true));
  app.on('loading', () => refresh());
  app.on('result', () => refresh());
  app.on('strategy', () => { if (app.state.data) refresh(); });
  app.on('show', key => { if (key === 'explorer') requestAnimationFrame(() => chart.render()); });
  refresh(true);
  return { chart };
}
