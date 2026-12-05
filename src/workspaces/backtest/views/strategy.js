// Strategy Builder: market, capital, rule groups (AND/OR), risk, costs and
// the strategy library. Every edit goes through app.setStrategy so the rest
// of the terminal always works on the same configuration.
import { INDICATORS, OPERATORS, PRESETS, validateStrategy } from '../../../quant/strategy.js';
import * as store from '../store.js';
import { $, $$, escapeHtml, money, section } from '../ui.js';
import { COVERAGE_NOTES, DAILY_FAMILY } from '../data.js';

const SIDES = { long: 'Long', short: 'Short' };

function setPath(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((node, key) => node[key], object)[last] = value;
}

function operandEditor(operand, path) {
  const kind = operand.type === 'value' ? 'value' : operand.name;
  const options = [...Object.entries(INDICATORS).map(([key, spec]) => [key, spec.label]), ['value', 'Number']];
  const select = `<select data-operand="${path}" aria-label="Operand">${options.map(([key, label]) => `<option value="${key}"${key === kind ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
  if (operand.type === 'value') {
    return `<span class="bt-operand">${select}<input type="number" step="any" data-path="${path}.value" value="${operand.value}" aria-label="Value"></span>`;
  }
  const params = INDICATORS[operand.name].params.map(param => {
    if (param.options) {
      return `<select data-path="${path}.${param.key}" aria-label="${param.label}">${param.options.map(option => `<option${option === operand[param.key] ? ' selected' : ''}>${option}</option>`).join('')}</select>`;
    }
    return `<label class="bt-param"><span>${param.label}</span><input type="number" min="${param.min}" max="${param.max}" step="${param.step || 1}" data-path="${path}.${param.key}" value="${operand[param.key]}"></label>`;
  }).join('');
  return `<span class="bt-operand">${select}${params}</span>`;
}

function ruleGroup(strategy, key, title) {
  const rule = strategy.rules[key];
  const rows = rule.conditions.map((condition, index) => {
    const base = `rules.${key}.conditions.${index}`;
    return `<li class="bt-condition">
      ${index ? `<span class="bt-logic-chip">${rule.logic}</span>` : '<span class="bt-logic-chip is-first">if</span>'}
      ${operandEditor(condition.left, `${base}.left`)}
      <select data-path="${base}.op" aria-label="Comparison">${Object.entries(OPERATORS).map(([op, spec]) => `<option value="${op}"${op === condition.op ? ' selected' : ''}>${spec.label}</option>`).join('')}</select>
      ${operandEditor(condition.right, `${base}.right`)}
      <button type="button" class="bt-icon-button" data-remove="${key}:${index}" aria-label="Remove condition">×</button>
    </li>`;
  }).join('');
  return `<div class="bt-rule" data-rule="${key}">
    <div class="bt-rule-head"><h3>${title}</h3>
      <div class="bt-segmented" role="group" aria-label="${title} logic">
        ${['AND', 'OR'].map(logic => `<button type="button" data-logic="${key}:${logic}" aria-pressed="${rule.logic === logic}">${logic === 'AND' ? 'All (AND)' : 'Any (OR)'}</button>`).join('')}
      </div>
    </div>
    ${rows ? `<ol class="bt-conditions">${rows}</ol>` : `<p class="bt-empty-inline">${key.endsWith('Exit') ? 'No signal exit: positions close on stop, target, trailing stop or the end of the data.' : 'Add at least one entry condition.'}</p>`}
    <button type="button" class="bt-link-button" data-add="${key}">+ Add condition</button>
  </div>`;
}

function field(label, input, hint = '') {
  return `<label class="bt-field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
}

function render(panel, app) {
  const s = app.state.strategy;
  const { errors, warnings } = validateStrategy(s);
  const sides = s.direction === 'both' ? ['long', 'short'] : [s.direction];
  const library = store.listStrategies();
  const sizingField = s.sizing.mode === 'riskPct'
    ? field('Risk per trade (% of equity)', `<input type="number" min="0.05" max="10" step="0.05" data-path="sizing.value" value="${s.sizing.value}">`, 'Position size = equity × risk ÷ stop distance; needs a stop-loss.')
    : s.sizing.mode === 'equityPct'
      ? field('Position size (% of equity)', `<input type="number" min="1" max="100" step="1" data-path="sizing.value" value="${s.sizing.value}">`)
      : field('Position size ($)', `<input type="number" min="1" step="100" data-path="sizing.value" value="${s.sizing.value}">`);
  panel.innerHTML = `
  <div class="bt-builder">
    <div class="bt-builder-main">
      <div class="bt-builder-title">
        <label class="bt-name"><span class="visually-hidden">Strategy name</span><input data-path="name" value="${escapeHtml(s.name)}" maxlength="80" aria-label="Strategy name"></label>
        <label class="bt-preset"><span>Start from</span><select id="bt-preset"><option value="">Preset…</option>${Object.entries(PRESETS).map(([key, preset]) => `<option value="${key}">${preset.label}</option>`).join('')}</select></label>
      </div>
      <div class="bt-validation" aria-live="polite">
        ${errors.length ? `<ul class="bt-errors">${errors.map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul>` : '<p class="bt-valid">Configuration is valid. Run it with <kbd>Ctrl</kbd> + <kbd>Enter</kbd> or the Run backtest button.</p>'}
        ${warnings.length ? `<ul class="bt-warnings">${warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>` : ''}
      </div>

      <details class="bt-group" open><summary>Market and data</summary>
        <div class="bt-grid">
          ${field('Symbol', `<input data-path="symbol" value="${escapeHtml(s.symbol)}" maxlength="12" spellcheck="false">`, 'US equities and ETFs from the provider chain')}
          ${field('Timeframe', `<select data-path="interval">${['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'].map(value => `<option${value === s.interval ? ' selected' : ''}>${value}</option>`).join('')}</select>`, COVERAGE_NOTES[s.interval])}
          ${field('Start date', `<input type="date" data-path="start" value="${s.start || ''}">`, DAILY_FAMILY.has(s.interval) ? 'Earlier bars are loaded only to warm up indicators.' : 'Intraday history is limited to the provider window.')}
          ${field('End date', `<input type="date" data-path="end" value="${s.end || ''}">`, 'Empty = latest available')}
          ${field('Direction', `<select data-path="direction">${[['long', 'Long only'], ['short', 'Short only (simulated)'], ['both', 'Long and short']].map(([value, label]) => `<option value="${value}"${value === s.direction ? ' selected' : ''}>${label}</option>`).join('')}</select>`)}
          ${field('Benchmark', `<input data-path="benchmark" value="${escapeHtml(s.benchmark || '')}" maxlength="12" placeholder="${escapeHtml(s.symbol)} buy & hold" spellcheck="false">`, 'Empty = buy and hold the traded symbol')}
        </div>
      </details>

      <details class="bt-group" open><summary>Entry and exit rules</summary>
        <p class="bt-help">Rules are checked when each candle closes, using only that candle and earlier ones. Orders fill on the next candle unless you change the execution assumption below.</p>
        ${sides.map(side => `<div class="bt-side"><h3 class="bt-side-title">${SIDES[side]}</h3>${ruleGroup(s, `${side}Entry`, 'Enter when')}${ruleGroup(s, `${side}Exit`, 'Exit when')}</div>`).join('')}
      </details>

      <details class="bt-group" open><summary>Capital, sizing and risk</summary>
        <div class="bt-grid">
          ${field('Initial capital ($)', `<input type="number" min="100" step="1000" data-path="capital.initial" value="${s.capital.initial}">`)}
          ${field('Sizing', `<select data-path="sizing.mode">${[['riskPct', 'Risk % per trade'], ['equityPct', '% of equity'], ['fixedNotional', 'Fixed dollar amount']].map(([value, label]) => `<option value="${value}"${value === s.sizing.mode ? ' selected' : ''}>${label}</option>`).join('')}</select>`)}
          ${sizingField}
          ${field('Max concurrent positions', `<input type="number" min="1" max="20" step="1" data-path="risk.maxPositions" value="${s.risk.maxPositions}">`, 'Above 1 allows adding to a position on later signals')}
          ${field('Stop-loss (%)', `<input type="number" min="0" max="99" step="0.1" data-path="risk.stopLossPct" value="${s.risk.stopLossPct}">`, '0 = off')}
          ${field('Take-profit (%)', `<input type="number" min="0" max="1000" step="0.1" data-path="risk.takeProfitPct" value="${s.risk.takeProfitPct}">`, '0 = off')}
          ${field('Trailing stop (%)', `<input type="number" min="0" max="99" step="0.1" data-path="risk.trailingStopPct" value="${s.risk.trailingStopPct}">`, 'Trails the best completed candle; 0 = off')}
        </div>
      </details>

      <details class="bt-group" open><summary>Costs and execution</summary>
        <div class="bt-grid">
          ${field('Commission (bps of notional)', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.commissionBps" value="${s.costs.commissionBps}">`)}
          ${field('Commission per order ($)', `<input type="number" min="0" step="0.5" data-path="costs.commissionPerOrder" value="${s.costs.commissionPerOrder}">`)}
          ${field('Slippage (bps)', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.slippageBps" value="${s.costs.slippageBps}">`)}
          ${field('Spread (bps, half paid per fill)', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.spreadBps" value="${s.costs.spreadBps}">`)}
          ${field('Fill assumption', `<select data-path="execution.fill"><option value="nextOpen"${s.execution.fill === 'nextOpen' ? ' selected' : ''}>Next candle open (default)</option><option value="close"${s.execution.fill === 'close' ? ' selected' : ''}>Signal candle close (optimistic)</option></select>`)}
        </div>
      </details>
    </div>

    <aside class="bt-library">
      ${section('Strategy library', `
        <div class="bt-library-actions"><button type="button" class="bt-button" id="bt-lib-new">New</button><button type="button" class="bt-button" id="bt-lib-save">Save</button><button type="button" class="bt-button" id="bt-lib-save-as">Save as copy</button></div>
        ${library.length ? `<ul class="bt-library-list">${library.map(item => `<li class="${item.id === s.id ? 'is-active' : ''}">
          <button type="button" class="bt-library-load" data-load="${item.id}"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.symbol)} · ${escapeHtml(item.interval)} · ${escapeHtml(item.direction)} · saved ${new Date(item.updatedAt).toLocaleDateString()}</span></button>
          <span class="bt-library-item-actions"><button type="button" class="bt-link-button" data-duplicate="${item.id}">Duplicate</button><button type="button" class="bt-link-button bt-danger-text" data-delete="${item.id}">Delete</button></span>
        </li>`).join('')}</ul>` : '<p class="bt-empty-inline">No saved strategies yet. Save this one to reuse, compare and re-run it later.</p>'}
      `, { note: `${library.length} saved` })}
      ${section('How the engine executes', `<ul class="bt-assumptions">
        <li>Signals use closed candles only.</li>
        <li>Fills: next candle open, paying half the spread + slippage, plus commission.</li>
        <li>Stops/targets: gaps fill at the open; stop before target if both are hit in one candle.</li>
        <li>No leverage. Shorts are cash-collateralised; borrow fees are not modelled.</li>
        <li>Starting capital ${money(s.capital.initial)}; fractional shares.</li></ul>`)}
    </aside>
  </div>`;
}

export function mountStrategy(panel, app) {
  const rerender = () => {
    const focused = document.activeElement?.dataset?.path;
    render(panel, app);
    if (focused) panel.querySelector(`[data-path="${CSS.escape(focused)}"]`)?.focus();
  };
  panel.addEventListener('change', event => {
    const target = event.target;
    if (target.id === 'bt-preset' && target.value) {
      const preset = PRESETS[target.value].build(app.state.strategy.symbol);
      app.setStrategy({ ...preset, id: undefined });
      rerender();
      app.toast(`Loaded preset "${PRESETS[target.value].label}". Edit any rule before running.`);
      return;
    }
    if (target.dataset.operand) {
      const path = target.dataset.operand;
      const value = target.value;
      app.setStrategy(strategy => {
        let operand;
        if (value === 'value') operand = { type: 'value', value: 50 };
        else {
          operand = { type: 'indicator', name: value };
          INDICATORS[value].params.forEach(param => { operand[param.key] = param.default; });
        }
        setPath(strategy, path, operand);
        return strategy;
      });
      rerender();
      return;
    }
    const path = target.dataset.path;
    if (!path) return;
    let value = target.value;
    if (target.type === 'number') value = target.value === '' ? 0 : Number(target.value);
    if (path === 'symbol' || path === 'benchmark') value = String(value).trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
    if (path === 'sizing.mode') {
      app.setStrategy(strategy => { strategy.sizing = { mode: value, value: value === 'riskPct' ? 1 : value === 'equityPct' ? 95 : 10000 }; return strategy; });
    } else if (path === 'interval') {
      app.setStrategy(strategy => ({ ...strategy, interval: value, start: DAILY_FAMILY.has(value) ? (strategy.start || '2015-01-01') : '', end: DAILY_FAMILY.has(value) ? strategy.end : '' }));
    } else {
      app.setStrategy(strategy => { setPath(strategy, path, value); return strategy; });
    }
    rerender();
  });
  panel.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.logic) {
      const [key, logic] = target.dataset.logic.split(':');
      app.setStrategy(strategy => { strategy.rules[key].logic = logic; return strategy; });
      rerender();
    } else if (target.dataset.add) {
      const key = target.dataset.add;
      app.setStrategy(strategy => {
        strategy.rules[key].conditions.push({ left: { type: 'indicator', name: 'rsi', period: 14 }, op: key.endsWith('Entry') ? 'gt' : 'lt', right: { type: 'value', value: 50 } });
        return strategy;
      });
      rerender();
    } else if (target.dataset.remove) {
      const [key, index] = target.dataset.remove.split(':');
      app.setStrategy(strategy => { strategy.rules[key].conditions.splice(Number(index), 1); return strategy; });
      rerender();
    } else if (target.dataset.load) {
      const saved = store.listStrategies().find(item => item.id === target.dataset.load);
      if (saved) { app.setStrategy(JSON.parse(JSON.stringify(saved))); rerender(); app.toast(`Loaded "${saved.name}".`); }
    } else if (target.dataset.duplicate) {
      const copy = store.duplicateStrategy(target.dataset.duplicate);
      if (copy) { rerender(); app.toast(`Duplicated as "${copy.name}".`); }
    } else if (target.dataset.delete) {
      const saved = store.listStrategies().find(item => item.id === target.dataset.delete);
      if (saved && await app.confirm(`Delete the saved strategy "${saved.name}"? This cannot be undone.`, 'Delete')) {
        store.deleteStrategy(saved.id);
        if (app.state.strategy.id === saved.id) app.setStrategy(strategy => { delete strategy.id; return strategy; }, { silent: true });
        rerender();
      }
    } else if (target.id === 'bt-lib-new') {
      const fresh = PRESETS['ema-rsi'].build(app.state.strategy.symbol);
      fresh.name = 'Untitled strategy';
      app.setStrategy(fresh);
      rerender();
    } else if (target.id === 'bt-lib-save') {
      const saved = store.saveStrategy(app.state.strategy);
      app.setStrategy(saved, { silent: true });
      rerender();
      app.toast(`Saved "${saved.name}".`);
    } else if (target.id === 'bt-lib-save-as') {
      const { id: _id, createdAt: _c, ...rest } = app.state.strategy;
      const saved = store.saveStrategy({ ...rest, name: `${rest.name} (copy)` });
      app.setStrategy(saved, { silent: true });
      rerender();
      app.toast(`Saved a copy as "${saved.name}".`);
    }
  });
  app.on('library', rerender);
  app.on('strategy', () => { if (app.state.tab !== 'strategy') render(panel, app); });
  render(panel, app);
  return { render: rerender };
}

export { $, $$ };
