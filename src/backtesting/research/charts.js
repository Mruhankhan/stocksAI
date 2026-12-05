// Compact SVG chart toolkit for the research workspace.
//
// The charts are pure functions over the numbers the research engine returned.
// They never interpolate a missing value: a cell without a statistic renders
// as an empty slot, not as a zero bar.
//
// `ResearchLineChart` extends the committed multi-series line chart instead of
// duplicating it. The only addition is a value formatter hook, because the
// shared chart formats its axis as percentages or currency and walk-forward
// statistics are neither.

import { LineChart } from '../../charts/LineChart.js';
import { escapeHtml, numberOrNull } from './format.js';

const POSITIVE = '56, 192, 138';
const NEGATIVE = '224, 93, 107';
const NEUTRAL = '135, 148, 163';
const ACCENT = '216, 165, 72';
const ACCENT_2 = '111, 182, 201';

export class ResearchLineChart extends LineChart {
  constructor(canvas, { format } = {}) {
    super(canvas);
    this.formatter = format;
  }

  format(value) {
    if (typeof this.formatter === 'function') return this.formatter(value);
    return super.format(value);
  }
}

/** Diverging heat colour around zero, using the design system semantics. */
export function heatColor(value, min, max) {
  const number = numberOrNull(value);
  if (number === null) return `rgba(${NEUTRAL}, 0.10)`;
  const reference = Math.max(Math.abs(numberOrNull(min) ?? 0), Math.abs(numberOrNull(max) ?? 0), 1e-9);
  const depth = Math.min(1, Math.abs(number) / reference);
  const alpha = (0.10 + depth * 0.58).toFixed(3);
  if (number > 0) return `rgba(${POSITIVE}, ${alpha})`;
  if (number < 0) return `rgba(${NEGATIVE}, ${alpha})`;
  return `rgba(${NEUTRAL}, 0.22)`;
}

/**
 * Parameter grid heatmap. `heatmap.values` is a matrix indexed by
 * [yAxis.values][xAxis.values]; `heatmap.cells` carries the trade count and
 * error for each cell.
 */
export function heatmapSvg({ heatmap, valueFormat = value => value.toFixed(2), cellWidth = 54, cellHeight = 28 }) {
  if (!heatmap || !Array.isArray(heatmap.values) || !heatmap.values.length) return '';
  const xValues = heatmap.xAxis?.values || [];
  const yValues = heatmap.yAxis?.values || [];
  const cells = new Map((heatmap.cells || []).map(cell => [`${cell.x}:${cell.y}`, cell]));
  const left = 40;
  const top = 8;
  const bottom = 22;
  const width = left + xValues.length * cellWidth + 6;
  const height = top + yValues.length * cellHeight + bottom;
  const flat = heatmap.values.flat().filter(value => numberOrNull(value) !== null);
  const min = flat.length ? Math.min(...flat) : 0;
  const max = flat.length ? Math.max(...flat) : 0;
  const best = flat.length ? Math.max(...flat) : null;

  const xLabels = xValues.map((value, index) => (
    `<text class="research-heat-axis" x="${left + index * cellWidth + cellWidth / 2}" y="${height - 7}" text-anchor="middle">${escapeHtml(value)}</text>`
  )).join('');

  const yLabels = yValues.map((value, index) => (
    `<text class="research-heat-axis" x="${left - 6}" y="${top + index * cellHeight + cellHeight / 2 + 3}" text-anchor="end">${escapeHtml(value)}</text>`
  )).join('');

  const body = heatmap.values.map((row, rowIndex) => row.map((value, columnIndex) => {
    const x = xValues[columnIndex];
    const y = yValues[rowIndex];
    const cell = cells.get(`${x}:${y}`);
    const numeric = numberOrNull(value);
    const isBest = numeric !== null && best !== null && numeric === best;
    const title = `${heatmap.yAxis?.key || 'y'} ${y} / ${heatmap.xAxis?.key || 'x'} ${x}: ${numeric === null ? 'no result' : valueFormat(numeric)}`
      + (cell?.trades !== undefined ? ` (${cell.trades} trades)` : '')
      + (cell?.error ? ` - ${cell.error}` : '');
    return `<g class="research-heat-cell${isBest ? ' is-best' : ''}" data-x="${escapeHtml(x)}" data-y="${escapeHtml(y)}">`
      + `<title>${escapeHtml(title)}</title>`
      + `<rect x="${left + columnIndex * cellWidth}" y="${top + rowIndex * cellHeight}" width="${cellWidth - 2}" height="${cellHeight - 2}" rx="2" fill="${heatColor(numeric, min, max)}"></rect>`
      + `<text class="research-heat-value" x="${left + columnIndex * cellWidth + (cellWidth - 2) / 2}" y="${top + rowIndex * cellHeight + cellHeight / 2 + 3}" text-anchor="middle">${numeric === null ? '' : escapeHtml(valueFormat(numeric))}</text>`
      + '</g>';
  }).join('')).join('');

  return `<svg class="research-heatmap" viewBox="0 0 ${width} ${height}" role="img" aria-label="Parameter sensitivity heatmap">`
    + `<text class="research-heat-title" x="${left - 6}" y="${top - 1}" text-anchor="end">${escapeHtml(heatmap.yAxis?.key || '')}</text>`
    + body + yLabels + xLabels
    + `<text class="research-heat-title" x="${left + xValues.length * cellWidth / 2}" y="${height - 7}" text-anchor="middle" opacity="0">${escapeHtml(heatmap.xAxis?.key || '')}</text>`
    + '</svg>';
}

/**
 * Quantile distribution built from the summary statistics the Monte Carlo
 * engine reports (min, p05, p25, p50, p75, p95, max, mean).
 */
export function distributionSvg({ summary, observed = null, format = value => value.toFixed(2), height = 84, observedLabel = 'observed' }) {
  if (!summary) return '';
  const min = numberOrNull(summary.min);
  const max = numberOrNull(summary.max);
  if (min === null || max === null) return '';
  const p05 = numberOrNull(summary.p05) ?? min;
  const p25 = numberOrNull(summary.p25) ?? p05;
  const p50 = numberOrNull(summary.p50) ?? p25;
  const p75 = numberOrNull(summary.p75) ?? p50;
  const p95 = numberOrNull(summary.p95) ?? max;
  const mean = numberOrNull(summary.mean);
  const observedValue = numberOrNull(observed);
  const left = 10;
  const right = 10;
  const width = 380;
  const axis = 54;
  const span = max - min || Math.abs(max) || 1;
  const x = value => left + (value - min) / span * (width - left - right);
  const meanMark = mean === null ? '' : `<circle class="research-dist-mean" cx="${x(mean).toFixed(1)}" cy="${axis - 14}" r="3"></circle>`;
  const observedMark = observedValue === null || observedValue < min || observedValue > max ? '' :
    `<g class="research-dist-observed"><line x1="${x(observedValue).toFixed(1)}" y1="${axis - 26}" x2="${x(observedValue).toFixed(1)}" y2="${axis + 6}"></line>`
    + `<text x="${x(observedValue).toFixed(1)}" y="${axis - 30}" text-anchor="middle">${escapeHtml(format(observedValue))}</text></g>`;
  const tick = (value, label) => `<g class="research-dist-tick"><line x1="${x(value).toFixed(1)}" y1="${axis}" x2="${x(value).toFixed(1)}" y2="${axis + 4}"></line>`
    + `<text x="${x(value).toFixed(1)}" y="${axis + 15}" text-anchor="middle">${escapeHtml(label ?? format(value))}</text></g>`;
  return `<svg class="research-distribution" viewBox="0 0 ${width} ${height}" role="img" aria-label="Simulated distribution with the observed value marked">`
    + `<rect class="research-dist-band" x="${x(p05).toFixed(1)}" y="${axis - 20}" width="${Math.max(1, x(p95) - x(p05)).toFixed(1)}" height="14" rx="2"></rect>`
    + `<rect class="research-dist-box" x="${x(p25).toFixed(1)}" y="${axis - 20}" width="${Math.max(1, x(p75) - x(p25)).toFixed(1)}" height="14" rx="2"></rect>`
    + `<line class="research-dist-median" x1="${x(p50).toFixed(1)}" y1="${axis - 23}" x2="${x(p50).toFixed(1)}" y2="${axis - 3}"></line>`
    + meanMark + observedMark
    + `<line class="research-dist-axis" x1="${left}" y1="${axis}" x2="${width - right}" y2="${axis}"></line>`
    + tick(min) + tick(p50, format(p50)) + tick(max)
    + `<text class="research-dist-label" x="${left}" y="${height - 6}">${escapeHtml(observedLabel)} marked; box = p25-p75, band = p05-p95</text>`
    + '</svg>';
}

/** Horizontal bar chart. Negative values share one zero axis. */
export function barChartSvg({ items, format = value => value.toFixed(2), rowHeight = 22, labelWidth = 116, reference = null, referenceLabel = '', emptyText = 'No data' }) {
  const rows = (items || []).filter(item => item && item.label !== undefined);
  if (!rows.length) return `<p class="research-empty-inline">${escapeHtml(emptyText)}</p>`;
  const values = rows.map(item => numberOrNull(item.value)).filter(value => value !== null);
  const referenceValue = numberOrNull(reference);
  if (referenceValue !== null) values.push(referenceValue);
  if (!values.length) return `<p class="research-empty-inline">${escapeHtml(emptyText)}</p>`;
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const width = 400;
  const plotLeft = labelWidth;
  const plotWidth = width - labelWidth - 62;
  const height = rows.length * rowHeight + 12;
  const x = value => plotLeft + (value - min) / span * plotWidth;
  const zero = x(0);
  const body = rows.map((item, index) => {
    const value = numberOrNull(item.value);
    const top = 6 + index * rowHeight;
    if (value === null) {
      return `<text class="research-bar-label" x="${plotLeft - 8}" y="${top + 13}" text-anchor="end">${escapeHtml(item.label)}</text>`
        + `<text class="research-bar-value" x="${width - 6}" y="${top + 13}" text-anchor="end">—</text>`;
    }
    const start = Math.min(zero, x(value));
    const barWidth = Math.max(1.5, Math.abs(x(value) - zero));
    const fill = item.color || (value >= 0 ? `rgba(${POSITIVE}, 0.55)` : `rgba(${NEGATIVE}, 0.55)`);
    const note = item.note ? `<title>${escapeHtml(`${item.label}: ${format(value)}${item.note ? ` - ${item.note}` : ''}`)}</title>` : `<title>${escapeHtml(`${item.label}: ${format(value)}`)}</title>`;
    return `<g class="research-bar-row">${note}`
      + `<text class="research-bar-label" x="${plotLeft - 8}" y="${top + 13}" text-anchor="end">${escapeHtml(item.label)}</text>`
      + `<rect x="${start.toFixed(1)}" y="${top + 3}" width="${barWidth.toFixed(1)}" height="${rowHeight - 10}" rx="2" fill="${fill}"></rect>`
      + `<text class="research-bar-value" x="${width - 6}" y="${top + 13}" text-anchor="end">${escapeHtml(format(value))}</text>`
      + '</g>';
  }).join('');
  const referenceMark = referenceValue === null ? '' :
    `<g class="research-bar-reference"><line x1="${x(referenceValue).toFixed(1)}" y1="2" x2="${x(referenceValue).toFixed(1)}" y2="${height - 6}"></line>`
    + `<text x="${x(referenceValue).toFixed(1)}" y="${height - 1}" text-anchor="middle">${escapeHtml(referenceLabel || format(referenceValue))}</text></g>`;
  return `<svg class="research-bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="Comparison bar chart">`
    + `<line class="research-bar-zero" x1="${zero.toFixed(1)}" y1="2" x2="${zero.toFixed(1)}" y2="${height - 8}"></line>`
    + body + referenceMark + '</svg>';
}

/** Vertical column chart with a shared baseline. */
export function columnChartSvg({ items, format = value => value.toFixed(2), height = 132, labelEvery = 1, emptyText = 'No data' }) {
  const rows = (items || []).filter(item => item && item.label !== undefined);
  if (!rows.length) return `<p class="research-empty-inline">${escapeHtml(emptyText)}</p>`;
  const values = rows.map(item => numberOrNull(item.value)).filter(value => value !== null);
  if (!values.length) return `<p class="research-empty-inline">${escapeHtml(emptyText)}</p>`;
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const width = 400;
  const left = 6;
  const right = 6;
  const top = 12;
  const bottom = 26;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const slot = plotWidth / rows.length;
  const barWidth = Math.max(1.5, slot - 2);
  const zero = top + (1 - (0 - min) / span) * plotHeight;
  const body = rows.map((item, index) => {
    const value = numberOrNull(item.value);
    const x = left + index * slot + 1;
    if (value === null) return '';
    const y = top + (1 - (value - min) / span) * plotHeight;
    const fill = item.color || (value >= 0 ? `rgba(${POSITIVE}, 0.55)` : `rgba(${NEGATIVE}, 0.55)`);
    const label = index % labelEvery === 0
      ? `<text class="research-column-label" x="${(x + barWidth / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle">${escapeHtml(item.label)}</text>`
      : '';
    return `<g class="research-column"><title>${escapeHtml(`${item.label}: ${format(value)}`)}</title>`
      + `<rect x="${x.toFixed(1)}" y="${Math.min(y, zero).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(1.5, Math.abs(zero - y)).toFixed(1)}" rx="1.5" fill="${fill}"></rect>`
      + label + '</g>';
  }).join('');
  return `<svg class="research-columns" viewBox="0 0 ${width} ${height}" role="img" aria-label="Comparison column chart">`
    + `<line class="research-bar-zero" x1="${left}" y1="${zero.toFixed(1)}" x2="${width - right}" y2="${zero.toFixed(1)}"></line>`
    + body + '</svg>';
}

/** Point estimate with a confidence interval, several rows on one scale. */
export function intervalPlotSvg({ rows, format = value => value.toFixed(3), emptyText = 'No intervals available' }) {
  const usable = (rows || []).filter(row => row && numberOrNull(row.lower) !== null && numberOrNull(row.upper) !== null);
  if (!usable.length) return `<p class="research-empty-inline">${escapeHtml(emptyText)}</p>`;
  const bounds = usable.flatMap(row => [numberOrNull(row.lower), numberOrNull(row.upper)]);
  const points = usable.map(row => numberOrNull(row.point)).filter(value => value !== null);
  const min = Math.min(...bounds);
  const max = Math.max(...bounds);
  const span = max - min || Math.abs(max) || 1;
  const width = 400;
  const labelWidth = 128;
  const rowHeight = 30;
  const height = usable.length * rowHeight + 8;
  const x = value => labelWidth + (value - min) / span * (width - labelWidth - 56);
  const body = usable.map((row, index) => {
    const lower = numberOrNull(row.lower);
    const upper = numberOrNull(row.upper);
    const point = numberOrNull(row.point);
    const top = 6 + index * rowHeight;
    const zero = min <= 0 && max >= 0 ? x(0) : null;
    return `<g class="research-interval"><title>${escapeHtml(`${row.label}: ${format(point ?? lower)} [${format(lower)}, ${format(upper)}]`)}</title>`
      + `<text class="research-bar-label" x="${labelWidth - 8}" y="${top + 14}" text-anchor="end">${escapeHtml(row.label)}</text>`
      + (zero === null ? '' : `<line class="research-interval-zero" x1="${zero.toFixed(1)}" y1="${top + 2}" x2="${zero.toFixed(1)}" y2="${top + rowHeight - 6}"></line>`)
      + `<line class="research-interval-range" x1="${x(lower).toFixed(1)}" y1="${top + 10}" x2="${x(upper).toFixed(1)}" y2="${top + 10}"></line>`
      + `<line class="research-interval-cap" x1="${x(lower).toFixed(1)}" y1="${top + 5}" x2="${x(lower).toFixed(1)}" y2="${top + 15}"></line>`
      + `<line class="research-interval-cap" x1="${x(upper).toFixed(1)}" y1="${top + 5}" x2="${x(upper).toFixed(1)}" y2="${top + 15}"></line>`
      + (point === null ? '' : `<circle class="research-interval-point" cx="${x(point).toFixed(1)}" cy="${top + 10}" r="3.2"></circle>`)
      + `<text class="research-interval-value" x="${width - 6}" y="${top + 14}" text-anchor="end">${escapeHtml(format(point ?? lower))}</text>`
      + '</g>';
  }).join('');
  return `<svg class="research-intervals" viewBox="0 0 ${width} ${height}" role="img" aria-label="Confidence interval plot">${body}</svg>`;
}

/** A 0..1 proportion rendered as a labelled meter. */
export function gaugeSvg({ value, format = number => `${(number * 100).toFixed(1)}%`, width = 220 }) {
  const numeric = numberOrNull(value);
  const height = 30;
  const filled = numeric === null ? 0 : Math.max(0, Math.min(1, numeric));
  const tone = numeric === null ? 'rgba(135,148,163,0.25)' : filled >= 0.95 ? `rgba(${POSITIVE}, 0.7)` : filled >= 0.5 ? `rgba(${ACCENT}, 0.7)` : `rgba(${NEGATIVE}, 0.65)`;
  return `<svg class="research-gauge" viewBox="0 0 ${width} ${height}" role="img" aria-label="Proportion meter">`
    + `<rect class="research-gauge-track" x="0" y="8" width="${width}" height="8" rx="4"></rect>`
    + `<rect x="0" y="8" width="${(width * filled).toFixed(1)}" height="8" rx="4" fill="${tone}"></rect>`
    + `<text class="research-gauge-value" x="0" y="26">${numeric === null ? '—' : escapeHtml(format(numeric))}</text>`
    + '<text class="research-gauge-scale" x="' + width + '" y="26" text-anchor="end">0 – 100%</text>'
    + '</svg>';
}

/** Tiny inline trend line for stat tiles. */
export function sparklineSvg({ values, width = 90, height = 22, color = `rgba(${ACCENT_2}, 0.9)` }) {
  const points = (values || []).map(numberOrNull).filter(value => value !== null);
  if (points.length < 2) return '';
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const x = index => index / (points.length - 1) * width;
  const y = value => height - 2 - (value - min) / span * (height - 4);
  const path = points.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(' ');
  return `<svg class="research-sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">`
    + `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.4"></path></svg>`;
}
