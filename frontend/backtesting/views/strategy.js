// Strategy Builder: market, capital, rule groups (AND/OR), risk, costs and
// the strategy library. Every edit goes through app.setStrategy so the rest
// of the terminal always works on the same configuration.
import { INDICATORS, OPERATORS, PRESETS, validateStrategy } from '#lib/quant/strategy.js';
import * as store from '../store.js';
import { $, $$, escapeHtml, money } from '../ui.js';
import { COVERAGE_NOTES, DAILY_FAMILY } from '../history-data.js';
import { icon } from '#components/icons.js';
import { mountLaboratory } from './laboratory.js';

const SIDES = { long: 'Long', short: 'Short' };

function uniqueConditions(conditions) {
  const seen = new Set();
  return conditions.filter(condition => {
    const key = JSON.stringify(condition);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function removeDuplicateRules(strategy) {
  let removed = 0;
  Object.values(strategy.rules).forEach(rule => {
    const unique = uniqueConditions(rule.conditions);
    removed += rule.conditions.length - unique.length;
    rule.conditions = unique;
  });
  return removed;
}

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
  return `<span class="bt-operand${INDICATORS[operand.name].params.length > 1 ? ' bt-multi' : ''}">${select}${params}</span>`;
}

function ruleGroup(strategy, key, title) {
  const rule = strategy.rules[key];
  const kind = key.endsWith('Entry') ? 'entry' : 'exit';
  const rows = rule.conditions.map((condition, index) => {
    const base = `rules.${key}.conditions.${index}`;
    return `<li class="bt-condition">
      <span class="bt-logic-chip${index ? '' : ' is-first'}">${index ? rule.logic : 'IF'}</span>
      ${operandEditor(condition.left, `${base}.left`)}
      <select class="bt-op" data-path="${base}.op" aria-label="Comparison">${Object.entries(OPERATORS).map(([op, spec]) => `<option value="${op}"${op === condition.op ? ' selected' : ''}>${spec.label}</option>`).join('')}</select>
      ${operandEditor(condition.right, `${base}.right`)}
      <button type="button" class="bt-icon-button bt-remove" data-remove="${key}:${index}" aria-label="Remove condition" title="Remove condition">×</button>
    </li>`;
  }).join('');
  return `<div class="bt-rule" data-rule="${key}" data-kind="${kind}">
    <div class="bt-rule-head"><h4>${title}</h4>
      <div class="bt-segmented" role="group" aria-label="${title}: combine conditions">
        ${['AND', 'OR'].map(logic => `<button type="button" data-logic="${key}:${logic}" aria-pressed="${rule.logic === logic}" title="${logic === 'AND' ? 'Every condition must hold' : 'Any one condition is enough'}">${logic === 'AND' ? 'All' : 'Any'}</button>`).join('')}
      </div>
      <button type="button" class="bt-link-button bt-add" data-add="${key}">${icon('plus', 15)} Add condition</button>
    </div>
    ${rows ? `<ol class="bt-conditions">${rows}</ol>` : `<p class="bt-empty-inline">${kind === 'exit' ? 'No signal exit. Positions close on the stop, target, trailing stop or at the end of the data.' : 'Add at least one entry condition.'}</p>`}
    ${uniqueConditions(rule.conditions).length < rule.conditions.length ? `<button type="button" class="bt-link-button" data-dedupe="${key}">Remove identical conditions</button>` : ''}
  </div>`;
}

/** Inspector row: label on the left, compact control on the right. A hint is a
 * tooltip unless `visible` (kept for the two settings that change results). */
function field(label, input, hint = '', visible = false) {
  return `<label class="bt-prop"${hint && !visible ? ` title="${escapeHtml(hint)}"` : ''}><span>${label}</span>${input}${hint && visible ? `<small>${hint}</small>` : ''}</label>`;
}

function render(panel, app) {
  const expanded = new Map([...panel.querySelectorAll('.bt-settings-section')].map(section => [section.dataset.section, section.open]));
  const scroll = ['.bt-config', '.bt-rules'].map(selector => [selector, $(selector, panel)?.scrollTop || 0]);
  const s = app.state.strategy;
  const { errors, warnings } = validateStrategy(s);
  const sides = s.direction === 'both' ? ['long', 'short'] : [s.direction];
  const library = store.listStrategies();
  const sizingField = s.sizing.mode === 'riskPct'
    ? field('Risk per trade, %', `<input type="number" min="0.05" max="10" step="0.05" data-path="sizing.value" value="${s.sizing.value}">`, 'Size = equity × risk ÷ stop distance. Needs a stop-loss.', true)
    : s.sizing.mode === 'equityPct'
      ? field('Size, % of equity', `<input type="number" min="1" max="100" step="1" data-path="sizing.value" value="${s.sizing.value}">`)
      : field('Size, $', `<input type="number" min="1" step="100" data-path="sizing.value" value="${s.sizing.value}">`);
  panel.innerHTML = `
  <div class="bt-config">
    <header class="lab-head"><h2>${icon('sliders', 17)} Strategy builder</h2></header>
    <div class="bt-editor-head">
      <label class="bt-name"><span class="visually-hidden">Strategy name</span><input data-path="name" value="${escapeHtml(s.name)}" maxlength="80" aria-label="Strategy name"></label>
      <label class="bt-preset"><span>Start from</span><select id="bt-preset"><option value="">Preset…</option>${Object.entries(PRESETS).map(([key, preset]) => `<option value="${key}">${preset.label}</option>`).join('')}</select></label>
    </div>
    <section class="bt-pane bt-inspector" aria-label="Strategy settings"></section>
    <section class="bt-pane bt-library" aria-labelledby="bt-library-title"></section>
  </div>

    <section class="bt-pane bt-rules" aria-labelledby="bt-rules-title">
      <header class="lab-head"><h2 id="bt-rules-title" data-tour="bt-rules-title" title="Checked at each candle close on that candle and earlier ones.">${icon('layers', 16)} Rules</h2>
      <div class="bt-validation" aria-live="polite">
        ${errors.length ? `<ul class="bt-errors">${errors.map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul>` : '<p class="bt-valid">Valid. Run with <kbd>Ctrl</kbd>+<kbd>Enter</kbd>.</p>'}
        ${warnings.length ? `<ul class="bt-warnings">${warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>` : ''}
      </div>
      <span class="lab-fill">${s.execution.fill === 'close' ? 'Signal close' : 'Next open'}</span></header>
      ${sides.map(side => `<div class="bt-side" data-side="${side}"><h3 class="bt-side-title">${SIDES[side]}</h3>${ruleGroup(s, `${side}Entry`, `Enter ${side}`)}${ruleGroup(s, `${side}Exit`, `Exit ${side}`)}</div>`).join('')}
    </section>

    `;
    $('.bt-inspector', panel).innerHTML = `
      <details class="bt-settings-section" data-section="market" open><summary>Market <span class="bt-settings-summary">${escapeHtml(s.symbol)} · ${escapeHtml(s.interval)}</span></summary><fieldset class="bt-prop-group"><legend class="visually-hidden">Market</legend>
        ${field('Symbol', `<input data-path="symbol" value="${escapeHtml(s.symbol)}" maxlength="12" spellcheck="false" class="bt-mono">`, 'US equities and ETFs from the provider chain')}
        ${field('Timeframe', `<select data-path="interval">${['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'].map(value => `<option${value === s.interval ? ' selected' : ''}>${value}</option>`).join('')}</select>`, COVERAGE_NOTES[s.interval])}
        ${field('Start', `<input type="date" data-path="start" value="${s.start || ''}">`, DAILY_FAMILY.has(s.interval) ? 'Earlier bars are loaded only to warm up indicators.' : 'Intraday history is limited to the provider window.')}
        ${field('End', `<input type="date" data-path="end" value="${s.end || ''}">`, 'Empty means the latest available bar')}
        ${field('Direction', `<select data-path="direction">${[['long', 'Long only'], ['short', 'Short only'], ['both', 'Long and short']].map(([value, label]) => `<option value="${value}"${value === s.direction ? ' selected' : ''}>${label}</option>`).join('')}</select>`, 'Shorts are simulated and cash-collateralised')}
        ${field('Benchmark', `<input data-path="benchmark" value="${escapeHtml(s.benchmark || '')}" maxlength="12" placeholder="${escapeHtml(s.symbol)} hold" spellcheck="false" class="bt-mono">`, 'Empty means buy and hold the traded symbol')}
      </fieldset></details>
      <details class="bt-settings-section" data-section="risk" open><summary>Capital and risk <span class="bt-settings-summary">${s.risk.stopLossPct}% stop · ${s.risk.maxPositions} max</span></summary><fieldset class="bt-prop-group"><legend class="visually-hidden">Capital and risk</legend>
        ${field('Capital, $', `<input type="number" min="100" step="1000" data-path="capital.initial" value="${s.capital.initial}">`)}
        ${field('Sizing', `<select data-path="sizing.mode">${[['riskPct', 'Risk % per trade'], ['equityPct', '% of equity'], ['fixedNotional', 'Fixed amount']].map(([value, label]) => `<option value="${value}"${value === s.sizing.mode ? ' selected' : ''}>${label}</option>`).join('')}</select>`)}
        ${sizingField}
        ${field('Max positions', `<input type="number" min="1" max="20" step="1" data-path="risk.maxPositions" value="${s.risk.maxPositions}">`, 'Above 1 allows adding to a position on later signals')}
        ${field('Stop-loss, %', `<input type="number" min="0" max="99" step="0.1" data-path="risk.stopLossPct" value="${s.risk.stopLossPct}">`, '0 turns it off')}
        ${field('Take-profit, %', `<input type="number" min="0" max="1000" step="0.1" data-path="risk.takeProfitPct" value="${s.risk.takeProfitPct}">`, '0 turns it off')}
        ${field('Trailing stop, %', `<input type="number" min="0" max="99" step="0.1" data-path="risk.trailingStopPct" value="${s.risk.trailingStopPct}">`, 'Trails the best completed candle. 0 turns it off.')}
      </fieldset></details>
      <details class="bt-settings-section" data-section="costs" open><summary>Costs and execution <span class="bt-settings-summary">${s.costs.commissionBps} bps · ${s.execution.fill === 'nextOpen' ? 'Next open' : 'Close'}</span></summary><fieldset class="bt-prop-group"><legend class="visually-hidden">Costs and execution</legend>
        ${field('Commission, bps', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.commissionBps" value="${s.costs.commissionBps}">`, 'Basis points of notional, per fill')}
        ${field('Per order, $', `<input type="number" min="0" step="0.5" data-path="costs.commissionPerOrder" value="${s.costs.commissionPerOrder}">`, 'Fixed commission per order')}
        ${field('Slippage, bps', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.slippageBps" value="${s.costs.slippageBps}">`)}
        ${field('Spread, bps', `<input type="number" min="0" max="1000" step="0.5" data-path="costs.spreadBps" value="${s.costs.spreadBps}">`, 'Half the spread is paid on each fill')}
        ${field('Fill at', `<select data-path="execution.fill"><option value="nextOpen"${s.execution.fill === 'nextOpen' ? ' selected' : ''}>Next candle open</option><option value="close"${s.execution.fill === 'close' ? ' selected' : ''}>Signal candle close</option></select>`, s.execution.fill === 'close' ? 'Optimistic: assumes you trade at the close that produced the signal.' : '', s.execution.fill === 'close')}
      </fieldset></details>
    `;
    $('.bt-library', panel).innerHTML = `
      <header class="bt-pane-head"><h2 id="bt-library-title">Library</h2><span class="bt-section-note">${library.length} saved</span>
        <div class="bt-library-actions"><button type="button" class="bt-button" id="bt-lib-new">New</button><button type="button" class="bt-button" id="bt-lib-save">Save</button><button type="button" class="bt-button" id="bt-lib-save-as">Save copy</button></div>
      </header>
      ${library.length ? `<ul class="bt-library-list">${library.map(item => `<li class="${item.id === s.id ? 'is-active' : ''}">
        <button type="button" class="bt-library-load" data-load="${item.id}"${item.id === s.id ? ' aria-current="true"' : ''}><strong>${escapeHtml(item.name)}</strong><span><span class="bt-mono">${escapeHtml(item.symbol)}</span> ${escapeHtml(item.interval)}, ${escapeHtml(item.direction)}</span><time>${new Date(item.updatedAt).toLocaleDateString()}</time></button>
        <span class="bt-library-item-actions"><button type="button" class="bt-link-button" data-duplicate="${item.id}">Duplicate</button><button type="button" class="bt-link-button bt-danger-text" data-delete="${item.id}">Delete</button></span>
      </li>`).join('')}</ul>` : '<p class="bt-empty-inline">No saved strategies. Save this one to reuse, compare and re-run it later.</p>'}
      <details class="bt-engine-notes"><summary>How the engine executes</summary><ul class="bt-assumptions">
        <li>Signals use closed candles only.</li>
        <li>Fills at the ${s.execution.fill === 'close' ? 'signal candle close' : 'next candle open'}, paying half the spread and slippage, plus commission.</li>
        <li>Gaps fill stops and targets at the open. If both are hit in one candle, the stop is assumed first.</li>
        <li>No leverage. Shorts are cash-collateralised; borrow fees are not modelled.</li>
        <li>Starting capital ${money(s.capital.initial)}, fractional shares.</li></ul></details>
    `;
  $('.bt-editor-head', panel).append($('.bt-library-actions', panel));
  panel.querySelectorAll('.bt-settings-section').forEach(section => {
    if (expanded.has(section.dataset.section)) section.open = expanded.get(section.dataset.section);
  });
  for (const [selector, top] of scroll) $(selector, panel).scrollTop = top;
}

export function mountStrategy(root, app) {
  root.innerHTML = '<div class="bt-builder"></div><div class="bt-laboratory"></div>';
  const panel = $('.bt-builder', root);
  mountLaboratory($('.bt-laboratory', root), app);
  // Older drafts can contain repeated identical rows after repeated Add clicks.
  const draft = JSON.parse(JSON.stringify(app.state.strategy));
  if (removeDuplicateRules(draft)) app.setStrategy(draft, { silent: true });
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
    } else if (target.dataset.dedupe) {
      const key = target.dataset.dedupe;
      app.setStrategy(strategy => { strategy.rules[key].conditions = uniqueConditions(strategy.rules[key].conditions); return strategy; });
      rerender();
    } else if (target.dataset.remove) {
      const [key, index] = target.dataset.remove.split(':');
      app.setStrategy(strategy => { strategy.rules[key].conditions.splice(Number(index), 1); return strategy; });
      rerender();
    } else if (target.dataset.load) {
      const saved = store.listStrategies().find(item => item.id === target.dataset.load);
      if (saved) {
        const loaded = JSON.parse(JSON.stringify(saved));
        const removed = removeDuplicateRules(loaded);
        app.setStrategy(loaded); rerender();
        app.toast(removed ? `Loaded "${saved.name}" and removed identical conditions.` : `Loaded "${saved.name}".`);
      }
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
  app.on('strategy', () => { if (!panel.contains(document.activeElement)) render(panel, app); });
  render(panel, app);
  return { render: rerender };
}

export { $, $$ };
