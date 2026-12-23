import './chart-tools.css';
import { tools } from './chart-drawings.js';
import { defaults, labels, overlays, panes, preferences, themes, palette } from './chart-studies.js';

const types = { candle: 'Candles', hollow: 'Hollow candles', bars: 'OHLC bars', line: 'Line', area: 'Area', baseline: 'Baseline' };
const styles = { solid: 'Solid', dash: 'Dashed', dot: 'Dotted' };
const swatches = {
  up: 'Up bars', down: 'Down bars', price: 'Price line', background: 'Plot', grid: 'Grid', axis: 'Axes',
  crosshair: 'Crosshair', compare: 'Comparison', signal: 'Signal', rising: 'Positive histogram', falling: 'Negative histogram',
};
const paths = {
  Undo: 'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  Redo: 'm15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  'Chart settings': 'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h11m4 0h3M7 4h4v4H7zM14 10h4v4h-4zM13 16h4v4h-4z',
  Close: 'm6 6 12 12M6 18 18 6',
  Delete: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  Duplicate: 'M9 9h12v12H9zM5 15H3V3h12v2',
  Lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
  Unlock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0',
};
function node(tag, parent, text, attrs = {}) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  parent.append(el);
  return el;
}
function button(parent, label, click, icon = false) {
  const el = node('button', parent, icon ? null : label, { type: 'button', title: label, 'aria-label': label });
  if (icon) el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[label] + '"/></svg>';
  el.addEventListener('click', click);
  return el;
}
function control(parent, label, type, value, onChange, attrs = {}) {
  const select = typeof type === 'object';
  const input = node(select ? 'select' : 'input', parent, null, { 'aria-label': label, title: label, ...attrs });
  if (select) {
    for (const [v, name] of Object.entries(type)) node('option', input, name, { value: v });
  } else input.type = type;
  if (type === 'checkbox') input.checked = value;
  else input.value = value;
  input.addEventListener('change', () => {
    if (!input.reportValidity()) return;
    onChange(type === 'checkbox' ? input.checked : ['range','number'].includes(type) ? input.valueAsNumber : input.value);
  });
  return input;
}
function row(parent, label) {
  return node('label', parent, label, { class: 'ac-row' });
}
const colorsFor = chart => palette(getComputedStyle(chart.canvas), chart.prefs.theme, chart.prefs.colors);
const toggle = key => document.getElementById(key + '-toggle');

export function mountChartTools(chart, container) {
  if (!container) return () => {};
  chart.unmountTools?.();
  const { canvas, editor } = chart;
  const group = node('div', container, null, { class: 'ac-tools', role: 'group', 'aria-label': 'Chart controls' });
  const dialog = node('dialog', document.body, null, { class: 'ac-dialog', 'aria-label': 'Chart settings' });
  const floating = node('div', canvas.parentElement, null, { class: 'ac-properties', role: 'group', 'aria-label': 'Drawing properties' });
  const undo = button(group, 'Undo', () => editor.undo(), true);
  const redo = button(group, 'Redo', () => editor.undo(true), true);
  const settings = button(group, 'Chart settings', () => {
    renderTab(tab);
    dialog.showModal();
  }, true);
  settings.setAttribute('aria-haspopup', 'dialog');
  const header = node('header', dialog);
  const sections = ['Chart', 'Indicators', 'Drawings'];
  let tab = sections[0];
  const tabs = sections.map(name => button(header, name, () => renderTab(name)));
  button(header, 'Close', () => dialog.close(), true);
  const body = node('div', dialog, null, { class: 'ac-content' });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  const events = new AbortController();
  const listen = (target, type, fn) => target?.addEventListener(type, fn, { signal: events.signal });
  const commit = () => chart.commitSettings();
  const sync = () => {
    for (const key of Object.keys(defaults)) {
      if (toggle(key)) toggle(key).checked = !!chart.indicators[key];
    }
    const range = document.getElementById('scale-input');
    if (range) range.value = chart.padding;
  };
  if (chart.savedIndicators) chart.indicators = chart.savedIndicators;
  sync();
  for (const key of Object.keys(defaults)) {
    listen(toggle(key), 'change', () => { chart.indicators[key] = toggle(key).checked; commit(); });
  }
  listen(document.getElementById('scale-input'), 'change', commit);

  chart.uiTool = key => {
    chart.tool = key;
    for (const el of document.querySelectorAll('[data-tool]')) {
      const active = el.dataset.tool === key;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', active);
    }
    canvas.style.cursor = key === 'cursor' ? 'crosshair' : 'copy';
    settings.classList.toggle('ac-active', key !== 'cursor');
    settings.title = key === 'cursor' ? 'Chart settings' : tools[key];
  };
  for (const el of document.querySelectorAll('[data-tool]')) {
    listen(el, 'click', () => { editor.select(null); chart.uiTool(el.dataset.tool); });
  }
  function properties(item) {
    floating.replaceChildren();
    floating.hidden = !item || item.hidden;
    if (floating.hidden) return;
    const update = changes => editor.update(changes, item);
    const fields = node('fieldset', floating);
    fields.disabled = !!item.locked;
    if (item.type === 'text') {
      control(fields, 'Note', 'text', item.text, value => update({ text: value }), { maxlength: 100, required: '' });
    }
    control(fields, 'Drawing color', 'color', item.color || colorsFor(chart).price, color => update({ color }));
    control(fields, 'Opacity', 'range', item.opacity ?? 1, opacity => update({ opacity }), { min: .1, max: 1, step: .05 });
    control(fields, 'Thickness', { 1:'1 px', 1.5:'1.5 px', 2:'2 px', 3:'3 px', 4:'4 px' }, item.width || 1.5, value => update({ width: +value }));
    if (item.type !== 'text') control(fields, 'Line style', styles, item.style || 'solid', style => update({ style }));
    button(floating, item.locked ? 'Unlock' : 'Lock', () => update({ locked: !item.locked }), true);
    button(floating, 'Hide', () => update({ hidden: true }));
    button(floating, 'Duplicate', () => editor.duplicate(item), true);
    button(floating, 'Delete', () => update(null), true).disabled = !!item.locked;
    button(floating, 'Close', () => editor.select(null), true);
  }
  chart.uiUpdate = () => {
    undo.disabled = !editor.past.length;
    redo.disabled = !editor.future.length;
    properties(chart.selection);
  };
  function colorInput(parent, key, label) {
    control(parent, label, 'color', colorsFor(chart)[key], color => {
      chart.prefs.colors[key] = color;
      commit();
    });
  }
  function appearance() {
    control(row(body, 'Price series'), 'Price series', types, chart.chartType, value => {
      chart.setChartType(value);
      for (const el of document.querySelectorAll('[data-chart-type]')) {
        const active = el.dataset.chartType === value;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', active);
      }
    });
    control(row(body, 'Theme'), 'Theme', Object.fromEntries(Object.keys(themes).map(t => [t,t])), chart.prefs.theme, value => {
      chart.prefs.theme = value;
      chart.prefs.colors = {};
      commit();
      renderTab(tab);
    });
    control(row(body, 'Session dividers'), 'Session dividers', 'checkbox', chart.prefs.sessions, value => { chart.prefs.sessions = value; commit(); });
    const actions = node('div', body, null, { class: 'ac-grid' });
    button(actions, 'Fit history', () => { chart.zoomToFit(); dialog.close(); });
    button(actions, 'Latest bar', () => { chart.latest(); dialog.close(); });
    node('h3', body, 'Chart colors');
    const grid = node('div', body, null, { class: 'ac-grid' });
    for (const [key, name] of Object.entries(swatches)) colorInput(row(grid, name), key, name);
    button(body, 'Reset colors', () => { chart.prefs.colors = {}; commit(); renderTab(tab); });
    const credit = node('p', body, 'The equity comparison uses Lightweight Charts™ by ');
    node('a',credit,'TradingView',{href:'https://www.tradingview.com/',target:'_blank',rel:'noopener noreferrer'});
    node('a',credit,' · Apache 2.0 license',{href:'/licenses/lightweight-charts.txt',target:'_blank',rel:'noopener noreferrer'});
    node('p', body, 'Drag the price or time axis to scale it. Double-click an axis to fit. Drag a pane divider to resize.');
  }

  function indicators() {
    const storageKey = chart._storageKey() + ':templates';
    let templates = [];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(saved)) templates = saved.filter(t => typeof t?.name === 'string' && t.flags && t.prefs);
    } catch { /* Keep the settings usable without storage. */ }
    const save = () => {
      try { localStorage.setItem(storageKey, JSON.stringify(templates)); renderTab(tab); }
      catch { node(body, 'p', 'Template could not be saved on this device.'); }
    };
    const actions = node('div', body, null, { class: 'ac-row' });
    if (templates.length) {
      const picker = control(actions, 'Saved templates', Object.fromEntries(templates.map((t,i) => [i,t.name])), 0, () => {});
      button(actions, 'Apply', () => {
        const t = templates[picker.value];
        chart.prefs = preferences(t.prefs);
        chart.indicators = t.flags;
        sync();
        commit();
        renderTab(tab);
      });
      button(actions, 'Remove', () => { templates.splice(+picker.value, 1); save(); });
    }
    button(actions, 'Save template', () => {
      const name = window.prompt('Indicator template name')?.trim().slice(0, 40);
      if (!name) return;
      templates = templates.filter(t => t.name !== name);
      templates.push({ name, prefs: chart.prefs, flags: chart.indicators });
      save();
    });
    for (const key of [...overlays, ...panes, 'profile']) {
      const name = key === 'profile' ? 'Volume profile (estimate)' : labels[key];
      const line = node('div', body, null, { class: 'ac-study' });
      const label = row(line, name);
      const check = control(label, name + ' visibility', 'checkbox', chart.indicators[key], checked => {
        chart.indicators[key] = checked;
        sync();
        commit();
      });
      label.prepend(check);
      if (key === 'profile') continue;
      const params = chart.prefs.periods[key] || [];
      params.forEach((value, i) => {
        const param = key === 'macd' ? ['Fast','Slow','Signal'][i] : i === 0 ? 'Period' : key === 'bands' ? 'Deviations' : 'Smoothing';
        control(line, name + ' ' + param, 'number', value, n => { params[i] = n; commit(); }, { min:1, max:500, required:'' });
      });
      colorInput(line, key, name + ' color');
      if (key !== 'volume') control(line, name + ' style', styles, chart.prefs.styles[key] || 'solid', value => {
        chart.prefs.styles[key] = value;
        commit();
      });
    }
    button(body, 'Reset pane heights', () => { chart.prefs.sizes = {}; commit(); });
  }

  function drawings() {
    control(row(body, 'Snap to nearest OHLC'), 'Magnet', 'checkbox', chart.prefs.magnet, value => { chart.prefs.magnet = value; commit(); });
    const grid = node('div', body, null, { class: 'ac-grid' });
    for (const [key, label] of Object.entries(tools)) {
      const tool = button(grid, label, () => {
        editor.select(null);
        chart.uiTool(key);
        dialog.close();
        canvas.focus({ preventScroll: true });
      });
      tool.setAttribute('aria-pressed', key === chart.tool);
    }
    node('h3', body, 'Drawing objects');
    if (!chart.drawings.length) node('p', body, 'Select a tool and draw on the price pane. Hold Shift to snap to a bar.');
    for (const item of chart.drawings) {
      const line = node('div', body, null, { class: 'ac-row' });
      const update = changes => { editor.update(changes, item); renderTab(tab); };
      button(line, item.text || tools[item.type] || item.type, () => {
        dialog.close();
        chart.uiTool('cursor');
        editor.select(item);
      }).disabled = !!item.hidden;
      button(line, item.hidden ? 'Show' : 'Hide', () => update({ hidden: !item.hidden }));
      button(line, item.locked ? 'Unlock' : 'Lock', () => update({ locked: !item.locked }), true);
      button(line, 'Duplicate', () => { editor.duplicate(item); renderTab(tab); }, true);
      button(line, 'Delete', () => update(null), true).disabled = !!item.locked;
    }
  }
  function renderTab(name) {
    tab = name;
    tabs.forEach((el,i) => el.setAttribute('aria-pressed', sections[i] === tab));
    body.replaceChildren();
    [appearance, indicators, drawings][sections.indexOf(name)]();
  }
  chart.uiUpdate();
  chart.render();
  const destroy = () => {
    events.abort();
    for (const el of [group, dialog, floating]) el.remove();
    chart.uiUpdate = chart.uiTool = chart.unmountTools = null;
  };
  chart.unmountTools = destroy;
  chart.listeners.push(destroy);
  return destroy;
}
