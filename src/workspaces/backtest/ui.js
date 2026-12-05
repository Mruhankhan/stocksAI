// Small DOM helpers shared by the backtesting views.
import { DASH, escapeHtml, formatDate, formatDateTime, formatInteger, formatMoney, formatNumber, formatPercent, formatRatio, tone } from '../../backtesting/research/format.js';

export { DASH, escapeHtml, formatDate, formatDateTime, formatInteger, formatMoney, formatNumber, formatPercent, formatRatio, tone };

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const pct = (value, digits = 2) => formatPercent(value, { digits, signed: true });
export const money = (value, digits = 0) => formatMoney(value, { maximumFractionDigits: digits });
export const ratio = (value, digits = 2) => (value === Infinity ? '∞' : formatRatio(value, { digits }));
export const price = value => formatNumber(value, { digits: 2 });
export const dateOf = (seconds, intraday) => (intraday ? formatDateTime(seconds) : formatDate(seconds));
export const isoDate = seconds => new Date(seconds * 1000).toISOString().slice(0, 10);

/** Definition list of metrics: [{ label, value, tone?, note? }] */
export function metricList(items, className = '') {
  return `<dl class="bt-metrics ${className}">${items.map(item => `
    <div${item.note ? ` title="${escapeHtml(item.note)}"` : ''}><dt>${escapeHtml(item.label)}</dt><dd class="${item.tone || ''}">${item.value}${item.note ? '<span class="bt-metric-flag" aria-label="Insufficient data">*</span>' : ''}</dd></div>`).join('')}</dl>`;
}

export function table(headers, rows, { className = '', empty = 'Nothing yet.' } = {}) {
  if (!rows.length) return `<p class="bt-empty-inline">${escapeHtml(empty)}</p>`;
  return `<div class="bt-table-wrap"><table class="bt-table ${className}"><thead><tr>${headers.map(header => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

export function section(title, body, { note = '', id = '', actions = '' } = {}) {
  return `<section class="bt-section"${id ? ` id="${id}"` : ''}><header class="bt-section-head"><h2>${escapeHtml(title)}</h2>${note ? `<span class="bt-section-note">${note}</span>` : ''}${actions}</header>${body}</section>`;
}

export function emptyState(title, text, action = '') {
  return `<div class="bt-empty"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p>${action}</div>`;
}

export function downloadText(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Bind change/input events on [data-path] fields to a callback(path, value, element). */
export function bindFields(root, callback) {
  root.addEventListener('change', event => {
    const field = event.target.closest('[data-path]');
    if (!field) return;
    let value = field.value;
    if (field.type === 'number') value = field.value === '' ? null : Number(field.value);
    if (field.type === 'checkbox') value = field.checked;
    callback(field.dataset.path, value, field);
  });
}
