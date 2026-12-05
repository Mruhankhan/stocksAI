// Strategy optimisation: grid / random search with a chronological
// train/test split, overfitting diagnostics, IS vs OOS heatmaps and
// walk-forward analysis. All search runs in a Web Worker and can be cancelled.
import { heatmapSvg } from '../../../backtesting/research/charts.js';
import { MAX_TRIALS, OBJECTIVES, rangeValues, tunableParams } from '../../../quant/optimize.js';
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
    $('#op-config', panel).innerHTML = section('Search setup', `
      <form id="op-form" class="bt-opt-form">
        <fieldset><legend>Parameters to sweep <span class="bt-note">(up to ${MAX_PARAMS})</span></legend>
          <div class="bt-param-list">${params.map(param => {
            const chosen = selected.get(param.path);
            return `<div class="bt-param ${chosen ? 'is-on' : ''}">
              <label class="bt-check"><input type="checkbox" data-param="${escapeHtml(param.path)}" ${chosen ? 'checked' : ''} ${!chosen && selected.size >= MAX_PARAMS ? 'disabled' : ''}> ${escapeHtml(param.label)} <span class="bt-note">now ${param.current ?? 'off'}</span></label>
              ${chosen ? `<div class="bt-param-range">
                <label>From<input type="number" step="any" data-range="min" data-for="${escapeHtml(param.path)}" value="${chosen.min}"></label>
                <label>To<input type="number" step="any" data-range="max" data-for="${escapeHtml(param.path)}" value="${chosen.max}"></label>
                <label>Step<input type="number" step="any" min="0" data-range="step" data-for="${escapeHtml(param.path)}" value="${chosen.step}"></label>
                <span class="bt-note">${rangeValues(chosen).length} values</span></div>` : ''}
            </div>`;
          }).join('') || '<p class="bt-empty-inline">This strategy has no numeric parameters to sweep.</p>'}</div>
        </fieldset>
        <div class="bt-form-grid">
          <label>Search<select id="op-mode"><option value="grid" ${mode === 'grid' ? 'selected' : ''}>Grid (every combination)</option><option value="random" ${mode === 'random' ? 'selected' : ''}>Random sample</option></select></label>
          <label ${mode === 'random' ? '' : 'hidden'}>Samples<input type="number" id="op-samples" min="10" max="${MAX_TRIALS}" value="${$('#op-samples', panel)?.value || 120}"></label>
          <label>Objective<select id="op-objective">${Object.entries(OBJECTIVES).map(([key, item]) => `<option value="${key}" ${($('#op-objective', panel)?.value || 'sharpe') === key ? 'selected' : ''}>${item.label}</option>`).join('')}</select></label>
          <label>Training share<input type="range" id="op-train" min="0.5" max="0.85" step="0.05" value="${$('#op-train', panel)?.value || 0.7}"><output id="op-train-out">${Math.round(($('#op-train', panel)?.value || 0.7) * 100)}%</output></label>
          <label>Min. trades to rank<input type="number" id="op-min-trades" min="1" max="200" value="${$('#op-min-trades', panel)?.value || 5}"></label>
        </div>
        <p class="bt-note">${mode === 'grid' ? `${count.toLocaleString()} combinations` : `${$('#op-samples', panel)?.value || 120} random draws from ${count.toLocaleString()} combinations`}${count > MAX_TRIALS && mode === 'grid' ? ` — above the ${MAX_TRIALS} limit; widen the step or use random search.` : ''}. Ranked on the first part of ${escapeHtml(strategy.symbol)} history only; the rest is held out and scored once.</p>
        <div class="bt-actions">
          <button class="bt-button bt-primary" type="submit" id="op-go" ${!selected.size || (mode === 'grid' && count > MAX_TRIALS) || !app.state.data ? 'disabled' : ''}>Run optimisation</button>
          <button class="bt-button bt-danger" type="button" id="op-cancel" hidden>Cancel</button>
        </div>
        <div class="bt-progress" id="op-progress" hidden><div class="bt-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Optimisation progress"><span></span></div><span id="op-progress-text"></span></div>
        <fieldset class="bt-wf"><legend>Walk-forward</legend>
          <div class="bt-form-grid">
            <label>Folds<input type="number" id="op-folds" min="2" max="12" value="${$('#op-folds', panel)?.value || 5}"></label>
            <label>Window<select id="op-anchored"><option value="rolling">Rolling</option><option value="anchored" ${$('#op-anchored', panel)?.value === 'anchored' ? 'selected' : ''}>Anchored (expanding)</option></select></label>
          </div>
          <button class="bt-button" type="button" id="op-wf-go" ${!selected.size || count * Number($('#op-folds', panel)?.value || 5) > MAX_TRIALS * 2 || !app.state.data ? 'disabled' : ''}>Run walk-forward</button>
          <p class="bt-note">Re-optimises on each training window and trades only the following unseen window; only those test windows count.</p>
        </fieldset>
      </form>`);
  }

  function params() {
    return [...selected.values()].map(param => ({ path: param.path, label: param.label, values: rangeValues(param) })).filter(param => param.values.length);
  }

  function launch(kind) {
    const data = app.state.data;
    if (!data) return;
    worker?.terminate();
    worker = new Worker(new URL('../../../quant/optimize.worker.js', import.meta.url), { type: 'module' });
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
        else lastResult = message.result;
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
    $('.bt-progress-bar span', panel).style.width = `${percent}%`;
    $('.bt-progress-bar', panel).setAttribute('aria-valuenow', String(percent));
    $('#op-progress-text', panel).textContent = `${$('#op-progress-text', panel).dataset.label}… ${percent}%`;
  }

  function comboText(paramList, combo) {
    return paramList.map((param, index) => `${escapeHtml(param.label)} = <b>${combo[index]}</b>`).join(' · ');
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
        html += section('Parameter heatmaps', `<p class="bt-note">x: ${escapeHtml(r.heatmap.xLabel)} · y: ${escapeHtml(r.heatmap.yLabel)}. A robust setting sits on a broad plateau in both maps, not a lone bright cell.</p>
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

