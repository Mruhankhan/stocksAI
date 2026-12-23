import { icon } from './icons.js';
import { alignedDailyReturns, correlationMatrix } from '#lib/portfolio.js';
import './allocation.css';

export const DEFAULT_ALLOCATIONS = [
  { symbol: 'SPY', weight: 60 },
  { symbol: 'QQQ', weight: 25 },
  { symbol: 'GLD', weight: 15 },
];

export function loadAllocations() {
  try {
    const saved = JSON.parse(localStorage.getItem('stocksai.portfolio'));
    if (Array.isArray(saved) && saved.every(item => typeof item?.symbol === 'string'
      && /^[A-Z0-9.-]{1,10}$/.test(item.symbol) && Number.isFinite(item.weight) && item.weight >= 0)
      && new Set(saved.map(item => item.symbol)).size === saved.length) return saved;
  } catch { /* Storage may be disabled. */ }
  return DEFAULT_ALLOCATIONS.map(item => ({ ...item }));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function action(label, content, handler) {
  const button = element('button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = content;
  button.onclick = handler;
  return button;
}

function download(name, content, type) {
  const link = element('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// A dialog uses the browser's top layer, even inside a clipped Dockview grid.
function view(container, name, kind) {
  const root = element('div', 'au-viz ' + kind);
  const bar = element('div', 'au-tools');
  const dialog = element('dialog', 'au-inspect');
  dialog.setAttribute('aria-label', name);
  const expand = action('Expand ' + name, icon('expand', 14), () => {
    if (dialog.open) return dialog.close();
    dialog.append(root);
    expand.innerHTML = icon('close', 16);
    expand.setAttribute('aria-label', expand.title = 'Close ' + name);
    dialog.showModal();
    expand.focus();
  });
  dialog.onclose = () => {
    if (!dialog.isConnected) return;
    container.append(root);
    expand.innerHTML = icon('expand', 14);
    expand.setAttribute('aria-label', expand.title = 'Expand ' + name);
    expand.focus({ preventScroll: true });
  };
  bar.append(expand);
  root.append(bar);
  container.replaceChildren(root, dialog);
  return { root, bar, expand, cleanup() {
    dialog.onclose = null;
    dialog.close();
    dialog.remove();
    root.remove();
  } };
}

const usd = (value, compact = false) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: compact ? 1 : 2,
  minimumFractionDigits: 0, notation: compact ? 'compact' : 'standard',
}).format(value);

const palette = ['accent', 'ice', 'positive', 'copper', 'violet', 'muted', 'blue', 'negative'];
const color = index => 'var(--color-' + palette[index] + ', var(--au-fallback))';

export function allocationGroups(items, field) {
  const groups = new Map();
  for (const item of items) {
    if (!Number.isFinite(item.weight) || item.weight <= 0) continue;
    const label = item[field] || 'Unclassified';
    const group = groups.get(label) ?? { label, weight: 0, members: [] };
    group.weight += item.weight;
    group.members.push(item.symbol);
    groups.set(label, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.weight - a.weight);
  const total = sorted.reduce((sum, item) => sum + item.weight, 0);
  const rows = sorted.slice(0, 8);
  if (sorted.length > 8) {
    const rest = sorted.slice(7);
    rows[7] = { label: 'Other', members: rest.flatMap(item => item.members), weight: rest.reduce((sum, item) => sum + item.weight, 0) };
  }
  return rows.map((item, index) => ({ ...item, share: item.weight / total, color: color(index) }));
}

export function mountAllocation(container, allocations, totalValue) {
  const { root, bar, expand, cleanup } = view(container, 'allocation', 'au-allocation');
  const items = (allocations ?? []).filter(item => item?.symbol && item.weight > 0 && Number.isFinite(item.weight));
  if (!items.length) {
    root.append(element('p', 'au-empty', 'Add an asset with a positive weight in Portfolio to see allocation.'));
    return cleanup;
  }
  const hasValue = Number.isFinite(totalValue) && totalValue >= 0;
  const group = element('select');
  group.setAttribute('aria-label', 'Group allocation by');
  for (const [field, label] of [['symbol', 'Asset'], ['sector', 'Sector'], ['assetClass', 'Asset class']]) {
    if (items.some(item => item[field])) group.add(new Option(label, field));
  }
  if (group.length > 1) bar.prepend(group);
  const ring = element('div', 'au-ring');
  const legend = element('div', 'au-key');
  const tooltip = element('div', 'au-tip');
  tooltip.setAttribute('role', 'tooltip');
  root.append(ring, legend, tooltip);

  function render() {
    const groups = allocationGroups(items, group.value);
    const total = hasValue ? usd(totalValue, totalValue >= 1000000) : String(items.length);
    const caption = hasValue ? 'Total value' : items.length === 1 ? 'Asset' : 'Assets';
    ring.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true" fill="none"></svg>
      <div><strong></strong><span></span></div>`;
    const svg = ring.querySelector('svg');
    const value = ring.querySelector('strong');
    const label = ring.querySelector('span');
    legend.replaceChildren();
    let pinned = null;
    let start = 0;
    const marks = [];
    function highlight(index) {
      marks.forEach(({ segment, button }, i) => {
        segment.classList.toggle('au-lit', i === index);
        button.classList.toggle('au-lit', i === index);
        button.setAttribute('aria-pressed', String(i === pinned));
      });
      const mark = marks[index];
      tooltip.textContent = mark?.detail || '';
      value.textContent = mark?.percent ?? total;
      label.textContent = groups[index]?.label ?? caption;
    }
    groups.forEach((item, i) => {
      const percent = item.share < 0.001 ? '<0.1%' : (100 * item.share).toFixed(1) + '%';
      const amount = hasValue ? usd(item.share * totalValue) : '';
      const detail = [item.label, percent, amount, group.value !== 'symbol' || item.members.length > 1 ? item.members.join(', ') : ''].filter(Boolean).join(' / ');
      const segment = document.createElementNS(svg.namespaceURI, 'circle');
      const size = item.share * 100;
      const gap = groups.length === 1 ? 0 : Math.min(.32, size / 6);
      for (const [key, attr] of Object.entries({
        cx: 100, cy: 100, r: 75, pathLength: 100, stroke: item.color, 'stroke-width': 32,
        transform: 'rotate(-90 100 100)', 'stroke-dasharray': (size - gap) + ' 100',
        'stroke-dashoffset': -(start + gap / 2),
      })) segment.setAttribute(key, attr);
      start += size;
      svg.append(segment);
      const button = action(detail, '', null);
      button.style.setProperty('--mark', item.color);
      button.append(element('span', '', item.label), element('b', '', percent));
      if (amount) button.append(element('small', '', amount));
      legend.append(button);
      marks.push({ segment, button, percent, detail });
      for (const node of [segment, button]) {
        node.onpointerenter = node.onfocus = () => highlight(i);
        node.onpointerleave = node.onblur = () => highlight(pinned);
        node.onclick = () => {
          pinned = pinned === i ? null : i;
          highlight(pinned);
        };
      }
    });
    highlight(null);
    root.onkeydown = event => {
      if (event.key === 'Escape') { pinned = null; highlight(null); }
    };
    exportButton.onclick = () => {
      const copy = svg.cloneNode(true);
      copy.setAttribute('xmlns', svg.namespaceURI);
      copy.setAttribute('viewBox', '0 0 460 200');
      copy.setAttribute('width', '920');
      copy.setAttribute('height', '400');
      copy.style.background = getComputedStyle(root).backgroundColor;
      copy.querySelectorAll('circle').forEach((node, i) => node.setAttribute('stroke', getComputedStyle(marks[i].segment).stroke));
      function textAt(x, y, text, fill, center = false) {
        const node = document.createElementNS(svg.namespaceURI, 'text');
        node.setAttribute('x', x);
        node.setAttribute('y', y);
        node.setAttribute('fill', fill);
        node.setAttribute('font-size', 12);
        if (center) node.setAttribute('text-anchor', 'middle');
        node.textContent = text;
        copy.append(node);
      }
      textAt(100, 99, total, getComputedStyle(root).color, true);
      textAt(100, 115, caption, getComputedStyle(root).color, true);
      groups.forEach((item, i) => textAt(212, 24 + i * 22, item.label + '  ' + marks[i].percent, getComputedStyle(marks[i].segment).stroke));
      download('allocation.svg', copy.outerHTML, 'image/svg+xml');
    };
  }
  const exportButton = action('Export allocation as SVG', icon('external', 14));
  bar.insertBefore(exportButton, expand);
  group.onchange = render;
  render();
  return cleanup;
}

function heat(value) {
  if (value == null) return 'var(--color-chart)';
  const mid = value < 0 ? 'var(--au-copper)' : 'var(--au-teal)';
  const end = value < 0 ? 'var(--au-red)' : 'var(--au-green)';
  const depth = Math.abs(value) * 2;
  const from = depth < 1 ? 'var(--color-paper-3)' : mid;
  const to = depth < 1 ? mid : end;
  return `color-mix(in srgb, ${from}, ${to} ${100 * (depth < 1 ? depth : depth - 1)}%)`;
}

export function mountCorrelation(container, candlesBySymbol) {
  const { root, bar, expand, cleanup } = view(container, 'correlation matrix', 'au-matrix');
  const entries = [...(candlesBySymbol ?? [])];
  const selected = new Set(entries.map(([symbol]) => symbol));
  const period = element('select');
  period.setAttribute('aria-label', 'Return period in shared sessions');
  for (const [label, limit] of [['All', Infinity], ['21 days', 21], ['63 days', 63], ['126 days', 126], ['252 days', 252]]) {
    period.add(new Option(label, String(limit)));
  }
  const filters = element('div', 'au-filters');
  filters.hidden = true;
  const filter = action('Filter assets', icon('sliders', 14), () => {
    filters.hidden = !filters.hidden;
    filter.setAttribute('aria-expanded', String(!filters.hidden));
  });
  filter.setAttribute('aria-expanded', 'false');
  for (const [symbol] of entries) {
    const check = element('input');
    check.type = 'checkbox';
    check.checked = true;
    check.onchange = () => {
      if (check.checked) selected.add(symbol);
      else selected.delete(symbol);
      render();
    };
    const label = element('label');
    label.append(check, symbol);
    filters.append(label);
  }
  const exportButton = action('Export correlation CSV', 'CSV');
  const sample = element('span', 'au-sample');
  const scroll = element('div', 'au-scroll');
  const foot = element('div', 'au-scale');
  foot.innerHTML = '<span>−1</span><i></i><span>0</span><i></i><span>+1</span>';
  const tip = element('div', 'au-pair');
  tip.setAttribute('role', 'status');
  bar.prepend(period, sample, filter, exportButton);
  root.append(filters, scroll, foot, tip);
  root.onkeydown = event => {
    if (event.key === 'Escape' && !filters.hidden) {
      event.preventDefault();
      filter.click();
      filter.focus();
    }
  };

  function render() {
    const active = entries.filter(([symbol]) => selected.has(symbol));
    const { times, observations, bySymbol, symbols, startTime } = alignedDailyReturns(active, Number(period.value));
    const date = time => new Date(time * 1000).toISOString().slice(0, 10);
    const dates = observations ? date(startTime) + ' – ' + date(times.at(-1)) : '';
    sample.textContent = 'Daily (' + observations + ')';
    sample.title = observations + ' shared daily returns ' + dates;
    filter.classList.toggle('au-lit', active.length !== entries.length);
    scroll.replaceChildren();
    tip.textContent = '';
    exportButton.disabled = true;
    if (symbols.length < 2 || observations < 2) {
      const message = entries.length < 2 ? 'Load daily candles for two or more assets to compare returns.'
        : symbols.length < 2 ? 'Select at least two assets in the filter.'
        : 'Fewer than two matching daily returns. Filter assets or load more history.';
      scroll.append(element('p', 'au-empty', message));
      return;
    }
    const { correlations } = correlationMatrix(bySymbol);
    const table = element('table');
    table.setAttribute('aria-label', 'Daily return correlations ' + dates);
    table.style.setProperty('--count', symbols.length);
    const header = table.createTHead().insertRow();
    header.append(element('th'));
    symbols.forEach(symbol => header.append(element('th', '', symbol)));
    const body = table.createTBody();
    let pinned;
    function show(button) {
      tip.textContent = button?.title ?? '';
      for (const cell of table.querySelectorAll('.au-lit')) cell.classList.remove('au-lit');
      if (button) {
        button.classList.add('au-lit');
        const cell = button.parentElement;
        cell.parentElement.cells[0].classList.add('au-lit');
        header.cells[cell.cellIndex].classList.add('au-lit');
      }
    }
    for (const a of symbols) {
      const row = body.insertRow();
      row.append(element('th', '', a));
      for (const b of symbols) {
        const value = correlations[a][b];
        const formatted = value == null ? '—' : value.toFixed(2);
        const detail = `${a} / ${b}  ${value == null ? 'Constant returns' : value.toFixed(4)}  (n=${observations})`;
        const button = action(detail, formatted, () => {
          pinned?.setAttribute('aria-pressed', 'false');
          pinned = pinned === button ? null : button;
          pinned?.setAttribute('aria-pressed', 'true');
          show(pinned);
        });
        button.setAttribute('aria-pressed', 'false');
        button.style.backgroundColor = heat(value);
        button.onpointerenter = button.onfocus = () => show(button);
        button.onpointerleave = button.onblur = () => show(pinned);
        row.insertCell().append(button);
      }
    }
    scroll.append(table);
    exportButton.disabled = false;
    exportButton.onclick = () => {
      const quote = symbol => '"' + String(symbol).replace(/^[=+@\s-]/, "'$&").replaceAll('"', '""') + '"';
      const lines = [['Symbol', ...symbols.map(quote), 'Daily returns', 'From', 'To'],
        ...symbols.map(a => [quote(a), ...symbols.map(b => correlations[a][b] ?? ''), observations, date(startTime), date(times.at(-1))])];
      download('correlation.csv', lines.map(row => row.join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    };
  }
  period.onchange = render;
  render();
  return cleanup;
}
