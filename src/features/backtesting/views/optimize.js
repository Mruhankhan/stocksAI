// Strategy optimisation: grid / random search with a chronological
// train/test split, overfitting diagnostics, IS vs OOS heatmaps and
// walk-forward analysis. All search runs in a Web Worker and can be cancelled.
import { heatmapSvg } from '#components/charts/svg-charts.js';
import { MAX_TRIALS, OBJECTIVES, rangeValues, tunableParams } from '#lib/quant/optimize.js';
import { $, dateOf, emptyState, escapeHtml, metricList, pct, ratio, section, table } from '../ui.js';

const MAX_PARAMS = 3;
const VERDICTS = {
  'no-red-flags': ['No red flags', 'Out-of-sample results hold up on these checks. That is necessary, not sufficient: costs, regime change and data-snooping across many sessions still apply.'],
  caution: ['Use with caution', 'Some diagnostics are weak; treat the optimum as a rough region, not a precise setting.'],
  'likely-overfit': ['Likely overfit', 'The in-sample optimum does not survive out of sample. Do not trade these parameters on this evidence.'],
  insufficient: ['Not enough trades', 'No parameter set traded enough in the training window to rank.'],
};

export function mountOptimize(panel, app) {
  let selected = new Map(); // path → { path, label, min, max, step, integer }
  let worker = null;
  let lastResult = null;
  let lastWalk = null;

  panel.innerHTML = `<div class="bt-optimize">
    <div class="bt-grid-opt">
      <div id="op-config"></div>
      <div id="op-results"></div>
    </div>
  </div>`;

  const fmtScore = (objective, value) => (value === null || value === undefined ? '—' : objective === 'totalReturn' ? pct(value) : ratio(value));

  function trialCount() {
    const counts = [...selected.values()].map(param => rangeValues(param).length);
    return counts.length ? counts.reduce((a, b) => a * b, 1) : 0;
  }

  function renderConfig() {
    const strategy = app.state.strategy;
    const params = tunableParams(strategy);
    for (const path of [...selected.keys()]) if (!params.some(param => param.path === path)) selected.delete(path);
    if (!selected.size && params.length) {
      // Preselect the first two indicator periods (or what exists).
      params.filter(param => !param.path.startsWith('risk.')).slice(0, 2).forEach(param => selected.set(param.path, { ...param }));
    }
    const count = trialCount();
    const mode = $('#op-mode', panel)?.value || 'grid';
    const rangeInput = (chosen, key, label) => `<input type="number" step="any"${key === 'step' ? ' min="0"' : ''} data-range="${key}" data-for="${escapeHtml(chosen.path)}" value="${chosen[key]}" aria-label="${escapeHtml(chosen.label)}: ${label}">`;
    const samples = $('#op-samples', panel)?.value || 120;
    $('#op-config', panel).innerHTML = section('Search setup', `
      <form id="op-form" data-tour="op-form" class="bt-opt-form">
        ${params.length ? `<div class="bt-table-wrap bt-param-table"><table class="bt-table"><caption class="visually-hidden">Parameters to sweep, up to ${MAX_PARAMS}</caption>
          <thead><tr><th scope="col"><span class="visually-hidden">Include</span></th><th scope="col">Parameter</th><th scope="col" class="num">Now</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Step</th><th scope="col" class="num">Values</th></tr></thead>
          <tbody>${params.map(param => {
            const chosen = selected.get(param.path);
            return `<tr class="${chosen ? 'is-on' : ''}">
              <td><input type="checkbox" data-param="${escapeHtml(param.path)}" id="op-p-${escapeHtml(param.path).replace(/\W/g, '-')}" ${chosen ? 'checked' : ''} ${!chosen && selected.size >= MAX_PARAMS ? 'disabled title="Up to three parameters"' : ''}></td>
              <th scope="row"><label for="op-p-${escapeHtml(param.path).replace(/\W/g, '-')}">${escapeHtml(param.label)}</label></th>
              <td class="num">${param.current ?? 'off'}</td>
              ${chosen ? `<td>${rangeInput(chosen, 'min', 'from')}</td><td>${rangeInput(chosen, 'max', 'to')}</td><td>${rangeInput(chosen, 'step', 'step')}</td><td class="num">${rangeValues(chosen).length}</td>` : '<td class="bt-dim" colspan="4">Not swept</td>'}
            </tr>`;
          }).join('')}</tbody></table></div>` : '<p class="bt-empty-inline">This strategy has no numeric parameters to sweep.</p>'}
        <div class="bt-props">
          <label class="bt-prop"><span>Method</span><select id="op-mode"><option value="grid" ${mode === 'grid' ? 'selected' : ''}>Grid, every combination</option><option value="random" ${mode === 'random' ? 'selected' : ''}>Random sample</option></select></label>
          <label class="bt-prop" ${mode === 'random' ? '' : 'hidden'}><span>Samples</span><input type="number" id="op-samples" min="10" max="${MAX_TRIALS}" value="${samples}"></label>
          <label class="bt-prop"><span>Objective</span><select id="op-objective">${Object.entries(OBJECTIVES).map(([key, item]) => `<option value="${key}" ${($('#op-objective', panel)?.value || 'sharpe') === key ? 'selected' : ''}>${item.label}</option>`).join('')}</select></label>
          <label class="bt-prop"><span>Training share</span><span class="bt-range"><input type="range" id="op-train" min="0.5" max="0.85" step="0.05" value="${$('#op-train', panel)?.value || 0.7}"><output id="op-train-out">${Math.round(($('#op-train', panel)?.value || 0.7) * 100)}%</output></span></label>
          <label class="bt-prop" title="Trials with fewer training trades are not ranked"><span>Min. trades</span><input type="number" id="op-min-trades" min="1" max="200" value="${$('#op-min-trades', panel)?.value || 5}"></label>
        </div>
        <p class="bt-trial-count${count > MAX_TRIALS && mode === 'grid' ? ' is-over' : ''}"><strong>${mode === 'grid' ? count.toLocaleString() : Number(samples).toLocaleString()}</strong> ${mode === 'grid' ? 'combinations' : `random draws from ${count.toLocaleString()}`}${count > MAX_TRIALS && mode === 'grid' ? `, above the ${MAX_TRIALS} limit. Widen the step or use random search.` : '.'} Ranked on the earlier part of ${escapeHtml(strategy.symbol)} history; the rest is held out and scored once.</p>
        <div class="bt-actions">
          <button class="bt-button bt-primary" type="submit" id="op-go" ${!selected.size || (mode === 'grid' && count > MAX_TRIALS) || !app.state.data ? 'disabled' : ''}>Run optimisation</button>
          <button class="bt-button bt-danger" type="button" id="op-cancel" hidden>Cancel</button>
        </div>
        <div class="bt-progress" id="op-progress" hidden><div class="bt-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Optimisation progress"><span></span></div><span id="op-progress-text"></span></div>
        <fieldset class="bt-wf"><legend>Walk-forward</legend>
          <div class="bt-props">
            <label class="bt-prop"><span>Folds</span><input type="number" id="op-folds" min="2" max="12" value="${$('#op-folds', panel)?.value || 5}"></label>
            <label class="bt-prop"><span>Window</span><select id="op-anchored"><option value="rolling">Rolling</option><option value="anchored" ${$('#op-anchored', panel)?.value === 'anchored' ? 'selected' : ''}>Anchored, expanding</option></select></label>
          </div>
          <p class="bt-note">Re-optimises on each training window and trades only the unseen window after it. Only those test windows count.</p>
          <div class="bt-actions"><button class="bt-button" type="button" id="op-wf-go" ${!selected.size || count * Number($('#op-folds', panel)?.value || 5) > MAX_TRIALS * 2 || !app.state.data ? 'disabled' : ''}>Run walk-forward</button></div>
        </fieldset>
      </form>`, { note: `Up to ${MAX_PARAMS} parameters` });
  }

  function params() {
    return [...selected.values()].map(param => ({ path: param.path, label: param.label, values: rangeValues(param) })).filter(param => param.values.length);
  }

  function launch(kind) {
    const data = app.state.data;
    if (!data) return;
    worker?.terminate();
    worker = new Worker(new URL('../../../lib/quant/optimize.worker.js', import.meta.url), { type: 'module' });
    const id = Date.now();
    const objective = $('#op-objective', panel).value;
    const payload = {
      candles: data.candles,
      strategy: app.state.strategy,
      params: params(),
      objective,
      trainFraction: kind === 'walkForward' ? 0.6 : Number($('#op-train', panel).value),
      minTrades: Number($('#op-min-trades', panel).value) || 5,
      mode: $('#op-mode', panel).value,
      samples: Number($('#op-samples', panel)?.value) || 120,
      folds: Number($('#op-folds', panel).value) || 5,
      anchored: $('#op-anchored', panel).value === 'anchored',
    };
    setBusy(true, kind === 'walkForward' ? 'Walk-forward' : 'Optimising');
    const started = performance.now();
    worker.onmessage = event => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'progress') updateProgress(message.fraction);
      if (message.type === 'done') {
        setBusy(false);
        worker.terminate(); worker = null;
        if (kind === 'walkForward') lastWalk = { ...message.result, objective, params: payload.params };
        else {
          lastResult = message.result;
          if (data === app.state.data && payload.strategy === app.state.strategy) app.emit('optimization', lastResult);
        }
        renderResults();
        app.toast(`${kind === 'walkForward' ? 'Walk-forward' : 'Optimisation'} finished in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
      }
      if (message.type === 'error') { setBusy(false); worker.terminate(); worker = null; app.toast(message.message, 'error'); }
    };
    worker.onerror = event => { setBusy(false); app.toast(event.message || 'Optimisation worker failed.', 'error'); };
    worker.postMessage({ id, kind, payload });
  }

  function setBusy(busy, label = '') {
    $('#op-progress', panel).hidden = !busy;
    $('#op-cancel', panel).hidden = !busy;
    $('#op-go', panel).disabled = busy;
    $('#op-wf-go', panel).disabled = busy;
    if (busy) { $('#op-progress-text', panel).textContent = `${label}… 0%`; $('#op-progress-text', panel).dataset.label = label; updateProgress(0); }
  }
  function updateProgress(fraction) {
    const percent = Math.round(fraction * 100);
    $('.bt-progress-bar span', panel).style.transform = `scaleX(${percent / 100})`;
    $('.bt-progress-bar', panel).setAttribute('aria-valuenow', String(percent));
    $('#op-progress-text', panel).textContent = `${$('#op-progress-text', panel).dataset.label}… ${percent}%`;
  }

  function comboText(paramList, combo) {
    return paramList.map((param, index) => `${escapeHtml(param.label)} <b>${combo[index]}</b>`).join(', ');
  }

  function renderResults() {
    const el = $('#op-results', panel);
    if (!lastResult && !lastWalk) {
      el.innerHTML = emptyState('No optimisation yet', app.state.data ? 'Pick one to three parameters and a range, then run the search. Results are split into a training and an unseen test period.' : 'Historical data has not loaded yet.');
      return;
    }
    let html = '';
    if (lastResult) {
      const r = lastResult;
      const objective = r.objective;
      const [verdictLabel, verdictText] = VERDICTS[r.diagnostics.verdict] || VERDICTS.caution;
      const best = r.best;
      const intraday = app.intraday();
      const metricsRow = (label, m) => `<tr><th scope="row">${label}</th><td class="num">${pct(m?.totalReturn)}</td><td class="num">${ratio(m?.sharpe)}</td><td class="num negative">${m ? pct(-m.maxDrawdown) : '—'}</td><td class="num">${m?.trades ?? '—'}</td><td class="num">${m?.winRate === null || m?.winRate === undefined ? '—' : pct(m.winRate, 1).replace('+', '')}</td><td class="num">${ratio(m?.profitFactor)}</td></tr>`;
      html += section('Optimisation result', `
        <div class="bt-verdict" data-verdict="${r.diagnostics.verdict}"><strong>${verdictLabel}</strong><span>${verdictText}</span></div>
        ${metricList([
          { label: 'Trials', value: `${r.evaluated} ranked of ${r.trials}` },
          { label: 'Objective', value: OBJECTIVES[objective].label },
          { label: 'Training window', value: `${dateOf(r.split.train[0], intraday)} → ${dateOf(r.split.train[1], intraday)} (${r.split.trainBars} bars)` },
          { label: 'Test window (unseen)', value: `${dateOf(r.split.test[0], intraday)} → ${dateOf(r.split.test[1], intraday)} (${r.split.testBars} bars)` },
          { label: 'IS → OOS rank correlation', value: ratio(r.diagnostics.rankCorrelation) },
          { label: 'OOS / IS score', value: r.diagnostics.degradation === null || r.diagnostics.degradation === undefined ? '—' : `${(r.diagnostics.degradation * 100).toFixed(0)}%` },
          { label: 'Sharpe expected from luck', value: ratio(r.diagnostics.expectedMaxSharpeFromLuck), note: 'Expected best Sharpe among this many random strategies with zero true edge.' },
        ])}
        ${best ? `<p class="bt-best">Best in training: ${comboText(r.params, best.combo)}</p>
        <div class="bt-table-wrap"><table class="bt-table"><thead><tr><th></th><th scope="col">Return</th><th scope="col">Sharpe</th><th scope="col">Max DD</th><th scope="col">Trades</th><th scope="col">Win rate</th><th scope="col">PF</th></tr></thead><tbody>
          ${metricsRow('In sample', best.inSample)}${metricsRow('Out of sample', best.outSample)}</tbody></table></div>` : ''}
        ${r.diagnostics.warnings.length ? `<ul class="bt-warnings">${r.diagnostics.warnings.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
        ${best ? '<div class="bt-actions"><button class="bt-button" type="button" id="op-apply">Apply best parameters to strategy</button></div>' : ''}`);
      if (r.heatmap) {
        const toHeat = values => ({ values, xAxis: { key: r.heatmap.xLabel, values: r.heatmap.xs }, yAxis: { key: r.heatmap.yLabel, values: r.heatmap.ys } });
        const format = value => (objective === 'totalReturn' ? `${(value * 100).toFixed(1)}%` : value.toFixed(2));
        html += section('Parameter heatmaps', `<p class="bt-note">Across: ${escapeHtml(r.heatmap.xLabel)}. Down: ${escapeHtml(r.heatmap.yLabel)}. A robust setting sits on a broad plateau in both maps, not a lone bright cell.</p>
          <div class="bt-grid-2 bt-heatmaps"><div><h3 class="bt-subhead">In sample (training)</h3><div class="bt-svg-scroll">${heatmapSvg({ heatmap: toHeat(r.heatmap.inSample), valueFormat: format })}</div></div>
          <div><h3 class="bt-subhead">Out of sample (test)</h3><div class="bt-svg-scroll">${heatmapSvg({ heatmap: toHeat(r.heatmap.outSample), valueFormat: format })}</div></div></div>`);
      }
      const ranked = r.rows.filter(row => row.isScore !== null && row.isScore !== undefined).sort((a, b) => b.isScore - a.isScore).slice(0, 15);
      html += section('Top trials by training score', table(['Rank', ...r.params.map(param => param.label), 'IS score', 'OOS score', 'IS trades', 'OOS trades'], ranked.map((row, index) => `
        <tr><td class="num">${index + 1}</td>${row.combo.map(value => `<td class="num">${value}</td>`).join('')}<td class="num">${fmtScore(objective, row.isScore)}</td><td class="num ${row.oosScore === null ? '' : row.oosScore >= 0 ? 'positive' : 'negative'}">${fmtScore(objective, row.oosScore)}</td><td class="num">${row.inSample.trades}</td><td class="num">${row.outSample.trades}</td></tr>`)), { note: 'OOS scores are shown for transparency; they were not used for ranking.' });
    }
    if (lastWalk) {
      const w = lastWalk;
      const intraday = app.intraday();
      html += section('Walk-forward analysis', `${metricList([
        { label: 'Stitched OOS return', value: pct(w.stitchedReturn), tone: w.stitchedReturn >= 0 ? 'positive' : 'negative' },
        { label: 'OOS Sharpe', value: ratio(w.oosSharpe), note: w.oosSharpe === null ? 'Needs 30+ out-of-sample daily returns.' : '' },
        { label: 'Profitable folds', value: `${w.positiveFolds} of ${w.evaluatedFolds}` },
        { label: 'Efficiency (OOS / IS)', value: w.efficiency === null ? '—' : `${(w.efficiency * 100).toFixed(0)}%` },
        { label: 'Parameter changes', value: String(w.parameterChanges) },
        { label: 'Window', value: w.anchored ? 'Anchored' : 'Rolling' },
      ])}
      ${table(['Fold', 'Train', 'Test', 'Selected', 'IS return', 'OOS return', 'OOS trades'], w.folds.map(fold => `
        <tr><td class="num">${fold.fold}</td><td>${dateOf(fold.train[0], intraday)} → ${dateOf(fold.train[1], intraday)}</td><td>${dateOf(fold.test[0], intraday)} → ${dateOf(fold.test[1], intraday)}</td>
        <td>${fold.selected ? fold.selected.join(' / ') : '<em>none ranked</em>'}</td><td class="num">${pct(fold.inSample?.totalReturn)}</td>
        <td class="num ${fold.outSample ? (fold.outSample.totalReturn >= 0 ? 'positive' : 'negative') : ''}">${pct(fold.outSample?.totalReturn)}</td><td class="num">${fold.outSample?.trades ?? '—'}</td></tr>`))}
      ${w.warnings.length ? `<ul class="bt-warnings">${w.warnings.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="bt-note">No walk-forward warnings.</p>'}`, { note: `Selected values: ${w.params.map(param => escapeHtml(param.label)).join(' / ')}` });
    }
    el.innerHTML = html;
  }

  panel.addEventListener('change', event => {
    const target = event.target;
    if (target.dataset.param) {
      const param = tunableParams(app.state.strategy).find(item => item.path === target.dataset.param);
      if (target.checked && param) selected.set(param.path, { ...param });
      else selected.delete(target.dataset.param);
      renderConfig();
    } else if (target.dataset.range) {
      const param = selected.get(target.dataset.for);
      if (param && target.value !== '') { param[target.dataset.range] = Number(target.value); renderConfig(); }
    } else if (['op-mode', 'op-samples', 'op-folds'].includes(target.id)) renderConfig();
  });
  panel.addEventListener('input', event => {
    if (event.target.id === 'op-train') $('#op-train-out', panel).textContent = `${Math.round(event.target.value * 100)}%`;
  });
  panel.addEventListener('submit', event => { event.preventDefault(); launch('optimize'); });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.id === 'op-wf-go') launch('walkForward');
    if (button.id === 'op-cancel') { worker?.terminate(); worker = null; setBusy(false); app.toast('Search cancelled; no partial result was kept.', 'warn'); }
    if (button.id === 'op-apply' && lastResult?.best) {
      const ok = await app.confirm(`Apply ${lastResult.params.map((param, index) => `${param.label} = ${lastResult.best.combo[index]}`).join(', ')}? These were chosen on the training window only. Rerun the full backtest afterwards and judge it mainly on the out-of-sample period.`, 'Apply');
      if (!ok) return;
      const next = lastResult.best.strategy;
      app.setStrategy({ ...next, name: next.name.endsWith('(optimised)') ? next.name : `${next.name} (optimised)` });
      app.toast('Best parameters applied to the active strategy.');
    }
  });

  app.on('strategy', () => { renderConfig(); });
  app.on('data', () => { lastResult = null; lastWalk = null; renderConfig(); renderResults(); });
  app.on('show', key => { if (key === 'optimize') renderConfig(); });
  renderConfig();
  renderResults();
  return {};
}

