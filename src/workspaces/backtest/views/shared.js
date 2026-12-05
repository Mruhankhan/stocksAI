// Small rendering helpers shared by the analytics, risk and optimisation views.
import { escapeHtml } from '../ui.js';

/** A heat-coloured table cell for a return; `scale` is the value at full colour. */
export function heatCell(value, scale, label, className = '') {
  if (value === null || value === undefined || !Number.isFinite(value)) return `<td class="bt-heat-cell ${className}" aria-label="${escapeHtml(label)}: no data">·</td>`;
  if (Math.abs(value) < 0.0005) return `<td class="bt-heat-cell ${className}" title="${escapeHtml(label)}: 0.0% (flat)">0.0</td>`;
  const depth = Math.min(1, Math.abs(value) / scale);
  const color = value >= 0 ? `rgba(56,192,138,${(0.12 + depth * 0.6).toFixed(2)})` : `rgba(224,93,107,${(0.12 + depth * 0.6).toFixed(2)})`;
  const text = `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`;
  return `<td class="bt-heat-cell ${className}" style="background:${color}" title="${escapeHtml(label)}: ${text}%">${text}</td>`;
}

/** Correlation matrix as a heat table. */
export function correlationTable(labels, matrix) {
  return `<div class="bt-table-wrap"><table class="bt-table bt-heat"><thead><tr><th></th>${labels.map(label => `<th scope="col">${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>
    ${matrix.map((row, i) => `<tr><th scope="row">${escapeHtml(labels[i])}</th>${row.map((value, j) => {
      if (value === null) return '<td class="bt-heat-cell">—</td>';
      const depth = Math.abs(value);
      const color = value >= 0 ? `rgba(167,139,250,${(0.1 + depth * 0.6).toFixed(2)})` : `rgba(111,182,201,${(0.1 + depth * 0.6).toFixed(2)})`;
      return `<td class="bt-heat-cell" style="background:${color}" title="${escapeHtml(labels[i])} vs ${escapeHtml(labels[j])}">${value.toFixed(2)}</td>`;
    }).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}
