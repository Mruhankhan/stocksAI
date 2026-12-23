import { dateOf, escapeHtml, pct, price } from '../ui.js';

// Keep the benchmark on the engine's aligned timeline, including gaps.
export function comparison(result, analytics) {
  const reference = result.benchmark.external || result.benchmark.sameAsset;
  const series = [{
    label: 'Strategy', color: 'accent',
    values: result.equity.map(point => point.equity / result.initialCapital - 1),
  }];
  if (analytics.benchmark) series.push({
    label: analytics.benchmark.label, color: 'color-ice',
    values: reference.map(point => Number.isFinite(point.value) ? point.value / result.initialCapital - 1 : null),
  });
  return series;
}

export function curve(id, { times, series }) {
  const format = id === 'prices' ? price : pct;
  const points = series.flatMap(line => line.values).filter(Number.isFinite);
  if (points.length < 2 || times.length < 2) return '<p class="lab-note">Two observations are needed to draw a curve.</p>';
  let min = points.reduce((a, b) => Math.min(a, b), id === 'prices' ? points[0] : 0);
  let max = points.reduce((a, b) => Math.max(a, b), id === 'prices' ? points[0] : 0);
  if (max === min) {
    if (id !== 'drawdown') max += 0.01;
    min -= 0.01;
  }
  const range = max - min;
  const y = v => (100 * (max - v) / range).toFixed(3);
  const floor = id === 'drawdown' ? 0 : 100;
  const lines = series.map(({ values, color }, index) => {
    const gradient = `lab-${id}-${index}`;
    let paths = '';
    let path = '';
    let first;
    let last;
    const finish = () => {
      if (!path) return;
      paths += `<path d="${path} L${last},${floor} ${first},${floor}Z" fill="url(#${gradient})"/>
        <path d="${path}" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="1.8" stroke-linejoin="round" fill="none"/>`;
      path = '';
    };
    values.forEach((value, i) => {
      if (!Number.isFinite(value)) { finish(); return; }
      last = (1000 * i / (times.length - 1)).toFixed(2);
      if (!path) first = last;
      path += `${path ? 'L' : 'M'}${last},${y(value)}`;
    });
    finish();
    return `<g style="color:var(--${color})"><defs><linearGradient id="${gradient}" x1="0%" x2="0%" y1="${floor ? 0 : 100}%" y2="${floor}%">
      <stop stop-color="currentColor" stop-opacity=".46"/><stop offset="1" stop-color="currentColor" stop-opacity=".025"/>
      </linearGradient></defs>${paths}</g>`;
  }).reverse().join('');
  const legend = series.map(line => `<span style="--key:var(--${line.color})">${escapeHtml(line.label)} <b>${format(line.values.at(-1))}</b></span>`).join('');
  const text = series.map(line => `${line.label} ${format(line.values.at(-1))}`).join(', ');
  const span = times.at(-1) - times[0];
  const options = span > 6 * 365 * 86400 ? { year: 'numeric' } : span < 86400 ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', year: '2-digit' };
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const v = max - range * i / 4;
    const t = new Date(times[Math.round((times.length - 1) * i / 4)] * 1000);
    const label = t.toLocaleString('en-US', { timeZone: 'America/New_York', ...options });
    return `<span class="lab-y" style="top:${i * 25}%">${format(v, range < .05 ? 2 : 1)}</span><span class="lab-x" style="left:${i * 25}%">${label}</span>`;
  }).join('');
  return `<div class="lab-legend">${legend}</div><div class="lab-plot" data-plot="${id}" tabindex="0" role="group" aria-label="${escapeHtml(text)}. Use arrow keys to inspect each bar.">
    ${ticks}<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
    <output hidden></output></div>`;
}

export function bindCurves(root, plots, intraday) {
  const charts = [...root.querySelectorAll('[data-plot]')];
  let index;
  function inspect(next) {
    index = next;
    for (const chart of charts) {
      const { times, series } = plots[chart.dataset.plot];
      const output = chart.querySelector('output');
      output.hidden = next == null;
      if (output.hidden) continue;
      const position = next / (times.length - 1);
      output.style.left = `${position * 100}%`;
      output.classList.toggle('lab-left', position > .5);
      const format = chart.dataset.plot === 'prices' ? price : pct;
      output.textContent = [dateOf(times[next], intraday), ...series.map(line => `${line.label} ${format(line.values[next])}`)].join('\n');
    }
  }
  for (const chart of charts) {
    const end = plots[chart.dataset.plot].times.length - 1;
    const pointer = event => {
      const rect = chart.getBoundingClientRect();
      inspect(Math.max(0, Math.min(end, Math.round(end * (event.clientX - rect.left) / rect.width))));
    };
    chart.onpointermove = chart.onpointerdown = pointer;
    chart.onpointerleave = chart.onblur = () => inspect(null);
    chart.onkeydown = event => {
      const keys = { ArrowLeft: Math.max(0, (index ?? end) - 1), ArrowRight: Math.min(end, (index ?? -1) + 1), Home: 0, End: end, Escape: null };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      inspect(keys[event.key]);
    };
  }
}
