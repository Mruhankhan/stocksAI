// Research workspace panels — each panel is a pure function that receives
// a slice of the experiment record and writes its HTML into a container.
//
// Panels never fabricate data: when a backend field is `null` or the
// analysis was not requested, the panel renders its explicit "not run"
// or "insufficient data" state. This is the user's evidence trail.
//
// The tab controller calls these functions. Each panel exports a
// `render(container, record)` signature.

import {
  DASH,
  escapeHtml,
  formatNumber,
  formatPercent,
  formatRatio,
  formatMoney,
  formatPValue,
  formatDate,
  formatBars,
  formatHash,
  formatCompact,
  formatSignedRatio,
  formatDelta,
  formatInteger,
  tone,
} from '#lib/format.js';
import {
  heatmapSvg,
  distributionSvg,
  barChartSvg,
  columnChartSvg,
  intervalPlotSvg,
  gaugeSvg,
  sparklineSvg,
} from '#components/charts/svg-charts.js';

// ---------------------------------------------------------------------------
// Shared utilities

function section(title, { subtitle, warning } = {}) {
  return `<div class="research-section">`
    + `<h3 class="research-section-title">${escapeHtml(title)}</h3>`
    + (subtitle ? `<p class="research-section-subtitle">${escapeHtml(subtitle)}</p>` : '')
    + (warning ? `<p class="research-warning">${escapeHtml(warning)}</p>` : '')
    + '</div>';
}

function metricRow(label, value, { cls = '', title } = {}) {
  return `<div class="research-metric${cls ? ` ${cls}` : ''}"><dt>${escapeHtml(label)}</dt><dd${title ? ` title="${escapeHtml(title)}"` : ''}>${value}</dd></div>`;
}

function metricGrid(items) {
  return `<dl class="research-metric-grid">${items.join('')}</dl>`;
}

function notRun(message = 'This analysis was not requested for this experiment.') {
  return `<div class="research-not-run">${escapeHtml(message)}</div>`;
}

function insufficient(message) {
  return `<div class="research-insufficient">${escapeHtml(message)}</div>`;
}

function errorBlock(message) {
  return `<div class="research-error">${escapeHtml(message)}</div>`;
}

function emptyState(message) {
  return `<div class="research-empty">${escapeHtml(message)}</div>`;
}

function makeTable(headers, rows) {
  if (!rows.length) return emptyState('No rows.');
  const head = `<thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
  const body = `<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>`;
  return `<table class="research-table">${head}${body}</table>`;
}

function renderList(items) {
  if (!items.length) return emptyState('None reported.');
  return `<ul class="research-list">${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------------------
// 1. DATA QUALITY — provenance, sample quality, warnings, limitations

export function renderDataQuality(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const data = record.data || {};
  const provenance = data.provenance || {};
  const quality = record.sampleQuality || [];
  const warnings = record.warnings || [];
  const limitations = record.limitations || [];
  const symbols = Object.keys(provenance);

  const provRows = symbols.map(symbol => {
    const p = provenance[symbol];
    return [
      escapeHtml(symbol),
      escapeHtml(p?.provider || '—'),
      escapeHtml(p?.adjustment || '—'),
      formatBars(p?.bars),
      formatHash(p?.contentHash),
      escapeHtml(p?.dataMode || '—'),
    ];
  });

  const qualityRows = quality.map(q => [
    escapeHtml(q.label),
    formatBars(q.observations),
    q.sufficient ? '<span class="positive">✓ Sufficient</span>' : '<span class="negative">✗ Insufficient</span>',
    q.reasons?.length ? escapeHtml(q.reasons.join('; ')) : '—',
  ]);

  container.innerHTML = ''
    + section('Data provenance', { subtitle: 'Per-symbol origin, content hash and data mode (real / simulated).' })
    + makeTable(['Symbol', 'Provider', 'Adjustment', 'Bars', 'Content hash', 'Mode'], provRows)
    + section('Sample quality', { subtitle: 'Engine-level checks: each segment / fold / grid must exceed a minimum bar / trade count.' })
    + makeTable(['Segment', 'Observations', 'Status', 'Notes'], qualityRows)
    + (warnings.length ? section('Warnings', { subtitle: 'Engine-level caveats that affect interpretation.' }) + renderList(warnings) : '')
    + (limitations.length ? section('Limitations', { subtitle: 'Fundamental constraints of the methodology and data.' }) + renderList(limitations) : '');
}

// ---------------------------------------------------------------------------
// 2. PRIMARY METRICS — the single-strategy result on the full sample

export function renderPrimary(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const primary = record.results?.primary;
  if (!primary) { container.innerHTML = notRun(); return; }
  const metrics = primary.metrics || {};
  const trades = primary.trades || [];

  container.innerHTML = ''
    + section('Primary result', { subtitle: `EMA(${escapeHtml(String(record.request?.strategy?.fast || 9))}, ${escapeHtml(String(record.request?.strategy?.slow || 21))}) on ${escapeHtml(record.request?.symbols?.[0] || 'AAPL')} daily · ${escapeHtml(record.request?.costs?.feeBps || 5)}bps fee, ${escapeHtml(record.request?.costs?.slippageBps || 2)}bps slip.` })
    + metricGrid([
      metricRow('Total return', formatPercent(metrics.totalReturn)),
      metricRow('CAGR', formatPercent(metrics.cagr)),
      metricRow('Sharpe', formatRatio(metrics.sharpe)),
      metricRow('Sortino', formatRatio(metrics.sortino)),
      metricRow('Max drawdown', formatPercent(metrics.maxDrawdown)),
      metricRow('Calmar', formatRatio(metrics.calmar)),
      metricRow('Recovery factor', formatRatio(metrics.recoveryFactor)),
      metricRow('Profit factor', formatRatio(metrics.profitFactor)),
      metricRow('Win rate', formatPercent(metrics.winRate)),
      metricRow('Expectancy / trade', formatPercent(metrics.expectancyReturn)),
      metricRow('Trades', formatInteger(metrics.totalTrades)),
      metricRow('Exposure', formatPercent(metrics.exposure)),
      metricRow('VaR 95%', formatPercent(metrics.valueAtRisk)),
      metricRow('CVaR 95%', formatPercent(metrics.conditionalValueAtRisk)),
      metricRow('Volatility (ann.)', formatPercent(metrics.volatility)),
      metricRow('Max consecutive losses', formatInteger(metrics.maxConsecutiveLosses)),
      metricRow('Final capital', formatMoney(metrics.finalCapital)),
    ])
    + (trades.length
      ? section('Recent trades (last 20)')
        + makeTable(
          ['Entry', 'Exit', 'Entry price', 'Exit price', 'Return', 'Reason'],
          trades.slice(-20).reverse().map(trade => [
            formatDate(trade.entryTime),
            formatDate(trade.exitTime),
            escapeHtml(trade.entryPrice?.toFixed?.(4) ?? '—'),
            escapeHtml(trade.exitPrice?.toFixed?.(4) ?? '—'),
            `<span class="${tone(trade.return)}">${formatPercent(trade.return)}</span>`,
            escapeHtml(trade.exitReason),
          ])
        )
      : emptyState('No crossover entries occurred on this window.'));
}

// ---------------------------------------------------------------------------
// 3. SPLITS — in-sample / validation / out-of-sample

export function renderSplits(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const splits = record.results?.splits;
  if (!splits) { container.innerHTML = notRun(); return; }
  const segments = splits.segments || [];
  const degradation = splits.outOfSampleDegradation;
  const full = splits.fullSample;

  const segmentRows = segments.map(seg => [
    escapeHtml(seg.name.replace('_', ' ')),
    formatBars(seg.bars),
    seg.supported ? '<span class="positive">✓</span>' : '<span class="negative">✗</span>',
    formatNumber(seg.metrics?.totalReturn),
    formatPercent(seg.metrics?.cagr),
    formatRatio(seg.metrics?.sharpe),
    formatRatio(seg.metrics?.sortino),
    formatPercent(seg.metrics?.maxDrawdown),
    formatRatio(seg.metrics?.profitFactor),
    formatPercent(seg.metrics?.winRate),
    formatInteger(seg.trades),
  ]);

  container.innerHTML = ''
    + section('Chronological splits', { subtitle: 'Segments run independently with fresh capital. The out-of-sample segment was never used for selection.' })
    + (degradation ? section('Out-of-sample degradation', {
      subtitle: 'Positive Sharpe delta means OOS was better; negative means worse.',
    }) + metricGrid([
      metricRow('Δ Sharpe', formatSignedRatio(degradation.sharpeDelta), { cls: tone(-degradation.sharpeDelta) }),
      metricRow('Δ Total return', formatDelta(degradation.totalReturnDelta), { cls: tone(-degradation.totalReturnDelta) }),
      metricRow('Δ Max drawdown', formatDelta(degradation.maxDrawdownDelta), { cls: tone(degradation.maxDrawdownDelta) }),
    ]) : '')
    + (full ? section('Full-sample reference') + metricGrid([
      metricRow('Total return', formatPercent(full.metrics?.totalReturn)),
      metricRow('CAGR', formatPercent(full.metrics?.cagr)),
      metricRow('Sharpe', formatRatio(full.metrics?.sharpe)),
      metricRow('Max drawdown', formatPercent(full.metrics?.maxDrawdown)),
      metricRow('Trades', formatInteger(full.trades)),
    ]) : '')
    + section('Segment metrics')
    + makeTable(
      ['Segment', 'Bars', 'Supported', 'Return', 'CAGR', 'Sharpe', 'Sortino', 'Max DD', 'Profit factor', 'Win rate', 'Trades'],
      segmentRows
    )
    + (segments[0]?.warnings?.length ? section('Segment warnings') + renderList(segments.flatMap(s => s.warnings || [])) : '');
}

// ---------------------------------------------------------------------------
// 4. WALK-FORWARD — rolling/anchored train/test folds

export function renderWalkForward(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const wf = record.results?.walkForward;
  if (!wf) { container.innerHTML = notRun(); return; }
  const folds = wf.folds || [];
  const aggregate = wf.aggregate;
  const config = wf.config;

  const evaluated = folds.filter(f => f.supported && f.testMetrics);
  const notSupported = folds.filter(f => !f.supported).length;
  const noTrades = folds.filter(f => f.supported && (!f.testMetrics || f.testTrades === 0)).length;

  const foldRows = folds.map(fold => {
    const sel = fold.selectedParams || {};
    const metrics = fold.testMetrics || {};
    return [
      fold.index,
      fold.mode,
      formatDate(fold.train?.startTime) + ' – ' + formatDate(fold.train?.endTime),
      formatDate(fold.test?.startTime) + ' – ' + formatDate(fold.test?.endTime),
      fold.supported ? '<span class="positive">✓</span>' : '<span class="negative">✗</span>',
      escapeHtml(fold.reason || (fold.supported ? (fold.testTrades === 0 ? 'No trades' : 'Evaluated') : 'Insufficient data')),
      escapeHtml(`fast=${sel.fast}, slow=${sel.slow}${sel.stopLoss ? `, stop=${sel.stopLoss}` : ''}${sel.takeProfit ? `, target=${sel.takeProfit}` : ''}`),
      formatRatio(fold.trainStatistic),
      metrics.sharpe !== undefined ? formatRatio(metrics.sharpe) : '—',
      metrics.totalReturn !== undefined ? formatPercent(metrics.totalReturn) : '—',
      formatInteger(fold.testTrades),
    ];
  });

  container.innerHTML = ''
    + section('Walk-forward folds', {
      subtitle: `${config?.trainBars || 252}-bar train, ${config?.testBars || 63}-bar test, ${config?.anchored ? 'anchored' : 'rolling'} · ${evaluated.length} evaluated, ${noTrades} no-trade, ${notSupported} unsupported.`
    })
    + (aggregate ? section('Aggregate out-of-sample') + metricGrid([
      metricRow('Evaluated folds', formatInteger(aggregate.evaluatedFolds)),
      metricRow('Out-of-sample bars', formatInteger(aggregate.outOfSamplePeriods)),
      metricRow('Positive fold ratio', formatPercent(aggregate.positiveFoldRatio)),
      metricRow('Mean test Sharpe', formatRatio(aggregate.meanTestStatistic)),
      metricRow('Median test Sharpe', formatRatio(aggregate.medianTestStatistic)),
      metricRow('Std test Sharpe', formatRatio(aggregate.stdTestStatistic)),
      metricRow('OOS total return', formatPercent(aggregate.outOfSampleMetrics?.totalReturn)),
      metricRow('OOS CAGR', formatPercent(aggregate.outOfSampleMetrics?.cagr)),
      metricRow('OOS Sharpe', formatRatio(aggregate.outOfSampleMetrics?.sharpe)),
      metricRow('OOS Sortino', formatRatio(aggregate.outOfSampleMetrics?.sortino)),
      metricRow('OOS Max DD', formatPercent(aggregate.outOfSampleMetrics?.maxDrawdown)),
      metricRow('OOS Trades', formatInteger(aggregate.outOfSampleMetrics?.totalTrades)),
    ]) : '')
    + section('Fold detail')
    + makeTable(
      ['#', 'Mode', 'Train window', 'Test window', 'Supported', 'Note', 'Selected params', 'Train stat', 'Test Sharpe', 'Test return', 'Test trades'],
      foldRows
    );
}

// ---------------------------------------------------------------------------
// 5. SENSITIVITY — parameter grid heatmap + per-segment stability

export function renderSensitivity(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const sens = record.results?.sensitivity;
  if (!sens) { container.innerHTML = notRun(); return; }
  const heatmap = sens.heatmap;
  const stability = sens.stability;
  const best = sens.best;
  const bySegment = sens.bySegment;

  const bestCell = best
    ? metricGrid([
      metricRow('Best params', escapeHtml(`fast=${best.params.fast}, slow=${best.params.slow}${best.params.stopLoss ? `, stop=${best.params.stopLoss}` : ''}${best.params.takeProfit ? `, target=${best.params.takeProfit}` : ''}`)),
      metricRow('Statistic', escapeHtml(`${best.statistic}: ${formatRatio(best.value)}`)),
      metricRow('Trades', formatInteger(best.trades)),
      metricRow('Return', formatPercent(best.metrics?.totalReturn)),
      metricRow('Sharpe', formatRatio(best.metrics?.sharpe)),
      metricRow('Max DD', formatPercent(best.metrics?.maxDrawdown)),
    ])
    : '';

  const stabilityBlock = stability
    ? metricGrid([
      metricRow('Cells', formatInteger(stability.cells)),
      metricRow('Evaluated', formatInteger(stability.evaluated)),
      metricRow('Positive fraction', formatPercent(stability.positiveFraction)),
      metricRow('Mean', formatRatio(stability.mean)),
      metricRow('Median', formatRatio(stability.median)),
      metricRow('StdDev', formatRatio(stability.stdDev)),
      metricRow('IQR', formatRatio(stability.iqr)),
      metricRow('Min / Max', `${formatRatio(stability.min)} / ${formatRatio(stability.max)}`),
      metricRow('Plateau (≥ 90% best)', formatPercent(stability.plateauFraction)),
    ])
    : '';

  const segmentTabs = Object.entries(bySegment || {}).map(([name, seg]) => {
    if (!seg) return '';
    const h = seg.heatmap;
    return section(`Segment: ${name.replace('_', ' ')}`, { subtitle: 'Parameter grid evaluated on this segment alone.' })
      + (h ? heatmapSvg({ heatmap: h, valueFormat: v => v.toFixed(3) }) : insufficient('No grid for this segment.'))
      + (seg.stability ? section('Stability on this segment') + metricGrid([
        metricRow('Positive fraction', formatPercent(seg.stability.positiveFraction)),
        metricRow('Mean', formatRatio(seg.stability.mean)),
        metricRow('Plateau fraction', formatPercent(seg.stability.plateauFraction)),
      ]) : '')
      + (seg.best ? section('Best on this segment') + metricGrid([
        metricRow('Params', escapeHtml(`fast=${seg.best.params.fast}, slow=${seg.best.params.slow}`)),
        metricRow('Value', formatRatio(seg.best.value)),
        metricRow('Trades', formatInteger(seg.best.trades)),
      ]) : '');
  }).join('');

  container.innerHTML = ''
    + section('Parameter sensitivity', { subtitle: 'Every cell is reported. The heatmap uses the selection statistic on the full sample.' })
    + (heatmap ? heatmapSvg({ heatmap, valueFormat: v => v.toFixed(3) }) : insufficient('No heatmap data.'))
    + section('Best cell (full sample)')
    + bestCell
    + section('Stability summary (full sample)')
    + stabilityBlock
    + section('Per-segment sensitivity', { subtitle: 'The same grid re-evaluated on each chronological split. The OOS stability check.' })
    + segmentTabs;
}

// ---------------------------------------------------------------------------
// 6. MONTE CARLO — trade bootstrap, block bootstrap, random-entry null

export function renderMonteCarlo(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const mc = record.results?.monteCarlo;
  if (!mc) { container.innerHTML = notRun(); return; }
  const tb = mc.tradeBootstrap;
  const bb = mc.blockBootstrap;
  const rn = mc.randomEntryNull;
  const seed = mc.seed;

  container.innerHTML = ''
    + section('Monte Carlo simulations', { subtitle: `Seeded runs (${formatInteger(seed)}). Trade bootstrap resamples realised trades; block bootstrap keeps short-horizon autocorrelation; random-entry null randomises entry dates only.` })
    + (tb?.supported ? section('Trade bootstrap') + metricGrid([
      metricRow('Iterations', formatIterations(tb.iterations)),
      metricRow('Trades resampled', formatInteger(tb.trades)),
      metricRow('Avg holding (bars)', formatNumber(tb.averageHoldingPeriodBars, { digits: 1 })),
      metricRow('Trades / year', formatNumber(tb.tradesPerYear, { digits: 1 })),
      metricRow('Terminal return p50', formatRatio(tb.terminalReturn?.p50)),
      metricRow('Terminal return mean', formatRatio(tb.terminalReturn?.mean)),
      metricRow('Max DD p50', formatPercent(tb.maxDrawdown?.p50)),
      metricRow('Sharpe p50', formatRatio(tb.sharpe?.p50)),
      metricRow('P(loss)', formatPercent(tb.probabilityOfLoss)),
      metricRow('P(DD ≥ 50%)', formatPercent(tb.probabilityOf50PercentDrawdown)),
    ]) : insufficient('Trade bootstrap not run (need ≥ 5 trades).'))
    + (bb?.supported ? section('Circular block bootstrap (returns)') + metricGrid([
      metricRow('Iterations', formatIterations(bb.iterations)),
      metricRow('Block size', formatInteger(bb.blockSize)),
      metricRow('Observations', formatInteger(bb.observations)),
      metricRow('Terminal return p50', formatRatio(bb.terminalReturn?.p50)),
      metricRow('Terminal return mean', formatRatio(bb.terminalReturn?.mean)),
      metricRow('Max DD p50', formatPercent(bb.maxDrawdown?.p50)),
      metricRow('P(loss)', formatPercent(bb.probabilityOfLoss)),
    ]) + distributionSvg({
      summary: bb.terminalReturn,
      format: v => v.toFixed(2),
      observed: 1.0,
      observedLabel: '1× capital (no growth)',
    }) : insufficient('Block bootstrap not run (need ≥ 30 periodic returns).'))
    + (rn?.supported ? section('Random-entry null (entry timing only)') + metricGrid([
      metricRow('Iterations', formatIterations(rn.nullIterations)),
      metricRow('Observed mean trade return', formatPercent(rn.observedMeanTradeReturn)),
      metricRow('Observed trade Sharpe', formatRatio(rn.observedTradeSharpe)),
      metricRow('Null mean trade return p50', formatPercent(rn.nullMeanTradeReturn?.p50)),
      metricRow('Null trade Sharpe p50', formatRatio(rn.nullTradeSharpe?.p50)),
      metricRow('p-value', formatPValue(rn.pValue), { title: 'One-sided: P(null ≥ observed)' }),
      metricRow('Percentile rank', formatPercent(rn.percentileRank)),
    ]) + distributionSvg({
      summary: rn.nullTradeSharpe,
      format: v => v.toFixed(3),
      observed: rn.observedTradeSharpe,
      observedLabel: 'Observed trade Sharpe',
    }) + `<p class="research-note">${escapeHtml(rn.assumption)}</p>` : insufficient('Random-entry null not run.'));
}

// ---------------------------------------------------------------------------
// 7. STATISTICS — bootstrap CI, permutation, PSR, DSR, PBO

export function renderStatistics(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const stats = record.results?.statistics;
  if (!stats) { container.innerHTML = notRun(); return; }

  const blocks = [
    ['Sharpe CI', stats.sharpeConfidenceInterval, 'Bootstrap percentile CI for the Sharpe ratio.'],
    ['Mean trade return CI', stats.meanTradeReturnConfidenceInterval, 'Bootstrap CI for the average trade return.'],
    ['Excess return CI (vs benchmark)', stats.excessReturnConfidenceInterval, 'Difference of means CI. Negative favours benchmark.'],
  ].map(([title, ci, note]) => {
    if (!ci?.supported) return `<details class="research-details"><summary>${escapeHtml(title)}</summary>${insufficient('Not computed.')}</details>`;
    return `<details class="research-details" open><summary>${escapeHtml(title)}</summary>`
      + metricGrid([
        metricRow('Point estimate', formatRatio(ci.point)),
        metricRow(`Lower (${(ci.confidence * 100).toFixed(0)}%)`, formatRatio(ci.lower)),
        metricRow(`Upper (${(ci.confidence * 100).toFixed(0)}%)`, formatRatio(ci.upper)),
        metricRow('Method', escapeHtml(ci.method)),
        metricRow('Iterations', formatInteger(ci.iterations)),
      ]) + `<p class="research-note">${escapeHtml(note)}</p></details>`;
  }).join('');

  const permutation = stats.permutationTest;
  const permBlock = permutation?.supported
    ? `<details class="research-details" open><summary>Permutation test (pooled label shuffle)</summary>`
      + metricGrid([
        metricRow('p-value', formatPValue(permutation.pValue)),
        metricRow('Observed difference', formatDelta(permutation.observedDifference)),
        metricRow('Iterations', formatInteger(permutation.iterations)),
        metricRow('Method', escapeHtml(permutation.method)),
      ]) + `<p class="research-note">Tests whether the strategy's periodic returns are distinguishable from the benchmark's.</p></details>`
    : `<details class="research-details"><summary>Permutation test</summary>${insufficient('Not computed.')}</details>`;

  const psr = stats.probabilisticSharpeRatio;
  const psrBlock = psr?.supported
    ? `<details class="research-details" open><summary>Probabilistic Sharpe Ratio (PSR)</summary>`
      + metricGrid([
        metricRow('PSR', formatRatio(psr.probabilisticSharpeRatio, { digits: 4 })),
        metricRow('Observed Sharpe (ann.)', formatRatio(psr.observedSharpe)),
        metricRow('Skewness', formatRatio(psr.skewness)),
        metricRow('Kurtosis (excess)', formatRatio(psr.excessKurtosis ?? (Number.isFinite(psr.kurtosis) ? psr.kurtosis - 3 : null))),
        metricRow('Observations', formatInteger(psr.observations)),
      ]) + `<p class="research-note">PSR = P(SR > 0 | observed SR, skewness, kurtosis, T). Accounts for non-normal returns.</p></details>`
    : `<details class="research-details"><summary>Probabilistic Sharpe Ratio</summary>${insufficient('Not computed.')}</details>`;

  const dsr = stats.deflatedSharpeRatio;
  const dsrBlock = dsr?.supported
    ? `<details class="research-details" open><summary>Deflated Sharpe Ratio (DSR)</summary>`
      + metricGrid([
        metricRow('DSR', formatRatio(dsr.deflatedSharpeRatio, { digits: 4 })),
        metricRow('Expected max Sharpe (ann.)', formatRatio(dsr.expectedMaxSharpeAnnualized)),
        metricRow('Unadjusted PSR', formatRatio(dsr.unadjustedPSR, { digits: 4 })),
        metricRow('Observed Sharpe (ann.)', formatRatio(dsr.observedSharpe)),
        metricRow('Observed periodic Sharpe', formatRatio(dsr.observedPeriodicSharpe)),
        metricRow('Observations', formatInteger(dsr.nObservations)),
        metricRow('Trials (parameter combos)', formatInteger(dsr.nTrials)),
        metricRow('Sharpe std dev', formatRatio(dsr.sharpeStdDev)),
        metricRow('Skewness', formatRatio(dsr.skewness)),
        metricRow('Kurtosis (excess)', formatRatio(dsr.excessKurtosis ?? (Number.isFinite(dsr.kurtosis) ? dsr.kurtosis - 3 : null))),
      ]) + `<p class="research-note">${escapeHtml(dsr.formula)}</p></details>`
    : `<details class="research-details"><summary>Deflated Sharpe Ratio</summary>${insufficient('Not computed (need ≥ 2 trials).')}</details>`;

  const pbo = stats.probabilityOfBacktestOverfitting;
  const pboBlock = pbo?.supported
    ? `<details class="research-details" open><summary>Probability of Backtest Overfitting (PBO)</summary>`
      + metricGrid([
        metricRow('PBO', formatPercent(pbo.pbo)),
        metricRow('Median OOS rank', formatRatio(pbo.medianOosRank)),
        metricRow('Median logit', formatRatio(pbo.medianLogit)),
      ]) + `<p class="research-note">Logits from the cross-validation ranks; PBO is the fraction of logits below zero. ${pbo.logits ? `Logits: ${pbo.logits.map(l => l === -Infinity ? '-∞' : formatRatio(l)).join(', ')}` : ''}</p></details>`
    : `<details class="research-details"><summary>Probability of Backtest Overfitting</summary>${insufficient('Not computed (need cross-validation structure).')}</details>`;

  container.innerHTML = ''
    + section('Statistical validation', { subtitle: 'Every interval uses bootstrap or permutation; no parametric assumptions. Null when observations are insufficient.' })
    + blocks.join('')
    + permutationBlock
    + psrBlock
    + dsrBlock
    + pboBlock;
}

// ---------------------------------------------------------------------------
// 8. STRESS — execution cost scenarios + break-even cost

export function renderStress(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const stress = record.results?.stress;
  if (!stress) { container.innerHTML = notRun(); return; }
  const scenarios = stress.scenarios || [];
  const be = stress.breakEvenCost;

  const scenarioRows = scenarios.map(s => [
    escapeHtml(s.name.replace(/_/g, ' ')),
    escapeHtml(s.description),
    formatRatio(s.metrics?.totalReturn),
    formatPercent(s.metrics?.cagr),
    formatRatio(s.metrics?.sharpe),
    formatRatio(s.metrics?.sortino),
    formatPercent(s.metrics?.maxDrawdown),
    formatRatio(s.metrics?.profitFactor),
    formatInteger(s.metrics?.totalTrades),
    formatPercent(s.metrics?.winRate),
    formatDelta(s.deltaTotalReturn),
    formatDelta(s.deltaSharpe),
    formatDelta(s.deltaMaxDrawdown),
    s.unfilled?.length ? `${s.unfilled.length} unfilled` : '—',
  ]);

  container.innerHTML = ''
    + section('Execution-cost stress', { subtitle: 'Each scenario re-runs the same strategy with harsher fill assumptions. The base case uses the experiment costs.' })
    + (be?.supported ? section('Break-even cost') + metricGrid([
      metricRow('One-way (bps)', formatNumber(be.breakEvenOneWayBps, { digits: 2 })),
      metricRow('Round-trip (bps)', formatNumber(be.breakEvenRoundTripBps, { digits: 2 })),
      metricRow('Net profit at base cost', formatMoney(be.netProfitAtBaseCost)),
      metricRow('Configured one-way (bps)', formatNumber(be.configuredOneWayBps, { digits: 2 })),
    ]) : '')
    + section('Scenarios')
    + makeTable(
      ['Name', 'Description', 'Return', 'CAGR', 'Sharpe', 'Sortino', 'Max DD', 'Profit factor', 'Trades', 'Win rate', 'Δ Return', 'Δ Sharpe', 'Δ Max DD', 'Unfilled'],
      scenarioRows
    );
}

// ---------------------------------------------------------------------------
// 9. REGIMES — causal regime classification + conditional performance

export function renderRegimes(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const regimes = record.results?.regimes;
  if (!regimes) { container.innerHTML = notRun(); return; }
  const config = regimes.config;
  const counts = regimes.counts;
  const byRegime = regimes.byRegime || [];

  const regimeRows = byRegime.map(r => [
    escapeHtml(r.label),
    formatBars(r.bars),
    formatInteger(r.trades),
    r.sufficient ? '<span class="positive">✓ Sufficient</span>' : '<span class="negative">✗ Insufficient</span>',
    formatPercent(r.segmentReturn),
    escapeHtml(r.note || ''),
  ]);

  container.innerHTML = ''
    + section('Regime-conditional performance', {
      subtitle: `Trend = close vs SMA(${config?.lookback || 20}); Vol tier = trailing realised vol vs expanding median · ${config?.minimumHistory || 30} bars min.`
    })
    + section('Regime bar counts')
    + metricGrid(
      Object.entries(counts).map(([label, count]) => metricRow(escapeHtml(label), formatInteger(count)))
    )
    + section('Performance by regime')
    + makeTable(
      ['Regime', 'Bars', 'Trades', 'Sufficient', 'Segment return', 'Note'],
      regimeRows
    )
    + `<p class="research-note">${escapeHtml(regimes.assumption)}</p>`;
}

// ---------------------------------------------------------------------------
// 10. BENCHMARK — alpha, beta, information ratio, tracking error

export function renderBenchmark(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const bench = record.results?.benchmark;
  if (!bench) { container.innerHTML = notRun(); return; }
  if (!bench.supported) { container.innerHTML = insufficient('Benchmark requires a valid benchmark symbol and overlapping data.'); return; }

  container.innerHTML = ''
    + section('Benchmark comparison', { subtitle: `vs ${escapeHtml(bench.benchmarkSymbol || 'SPY')} · ${formatInteger(bench.observations)} overlapping bars` })
    + metricGrid([
      metricRow('Strategy total return', formatPercent(bench.strategyTotalReturn)),
      metricRow('Benchmark total return', formatPercent(bench.benchmarkTotalReturn)),
      metricRow('Excess total return', formatDelta(bench.excessTotalReturn)),
      metricRow('Annualized excess', formatPercent(bench.annualizedExcessReturn)),
      metricRow('Tracking error', formatRatio(bench.trackingError)),
      metricRow('Information ratio', formatRatio(bench.informationRatio)),
      metricRow('Beta (vs benchmark)', formatRatio(bench.beta)),
      metricRow('Alpha (ann.)', formatPercent(bench.alpha)),
      metricRow('Correlation', formatRatio(bench.correlation)),
      metricRow('Strategy Sharpe', formatRatio(bench.strategySharpe)),
      metricRow('Benchmark Sharpe', formatRatio(bench.benchmarkSharpe)),
    ])
    + section('Benchmark metrics (buy & hold)')
    + metricGrid(
      Object.entries(bench.benchmarkMetrics || {}).map(([key, value]) => metricRow(
        escapeHtml(key.replace(/([A-Z])/g, ' $1').trim()),
        typeof value === 'number' && key !== 'volatility' ? formatPercent(value) : formatRatio(value)
      )).join('')
    );
}

// ---------------------------------------------------------------------------
// 11. CROSS-PERIOD — calendar-year independent validation

export function renderCrossPeriod(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const cp = record.results?.crossPeriod;
  if (!cp) { container.innerHTML = notRun(); return; }
  const periods = cp.periods || [];
  const aggregate = cp.aggregate;

  const periodRows = periods.map(p => [
    escapeHtml(p.label),
    formatBars(p.bars),
    p.supported ? '<span class="positive">✓</span>' : '<span class="negative">✗</span>',
    escapeHtml(p.reason || ''),
    p.supported ? formatPercent(p.metrics?.totalReturn) : '—',
    p.supported ? formatRatio(p.metrics?.sharpe) : '—',
    p.supported ? formatPercent(p.metrics?.maxDrawdown) : '—',
    formatInteger(p.trades),
  ]);

  container.innerHTML = ''
    + section('Cross-period validation', { subtitle: cp.assumption || 'Each calendar year tested independently with fresh capital.' })
    + (aggregate ? section('Aggregate') + metricGrid([
      metricRow('Periods', formatInteger(aggregate.periods)),
      metricRow('Evaluated', formatInteger(aggregate.evaluated)),
      metricRow('Positive period fraction', formatPercent(aggregate.positivePeriodFraction)),
      metricRow('Median Sharpe', formatRatio(aggregate.medianSharpe)),
      metricRow('Worst Sharpe', formatRatio(aggregate.worstSharpe)),
      metricRow('Best Sharpe', formatRatio(aggregate.bestSharpe)),
    ]) : '')
    + section('Yearly detail')
    + makeTable(
      ['Year', 'Bars', 'Supported', 'Note', 'Return', 'Sharpe', 'Max DD', 'Trades'],
      periodRows
    );
}

// ---------------------------------------------------------------------------
// 12. CROSS-ASSET — same params on multiple symbols

export function renderCrossAsset(container, record) {
  if (!record) { container.innerHTML = errorBlock('No experiment record.'); return; }
  const ca = record.results?.crossAsset;
  if (!ca) { container.innerHTML = notRun(); return; }
  const assets = ca.assets || [];
  const aggregate = ca.aggregate;

  const assetRows = assets.map(a => [
    escapeHtml(a.symbol),
    a.supported ? '<span class="positive">✓</span>' : '<span class="negative">✗</span>',
    escapeHtml(a.reason || ''),
    a.supported ? formatPercent(a.metrics?.totalReturn) : '—',
    a.supported ? formatRatio(a.metrics?.sharpe) : '—',
    a.supported ? formatPercent(a.metrics?.maxDrawdown) : '—',
    a.supported ? formatRatio(a.metrics?.profitFactor) : '—',
    a.supported ? formatPercent(a.metrics?.winRate) : '—',
    formatInteger(a.metrics?.totalTrades),
  ]);

  container.innerHTML = ''
    + section('Cross-asset validation', { subtitle: 'Same parameters, different instruments. Survivorship bias caveat applies.' })
    + (aggregate ? section('Aggregate') + metricGrid([
      metricRow('Assets', formatInteger(aggregate.assets)),
      metricRow('Evaluated', formatInteger(aggregate.evaluated)),
      metricRow('Positive return fraction', formatPercent(aggregate.positiveReturnFraction)),
      metricRow('Median Sharpe', formatRatio(aggregate.medianSharpe)),
      metricRow('Mean Sharpe', formatRatio(aggregate.meanSharpe)),
      metricRow('Worst Sharpe', formatRatio(aggregate.worstSharpe)),
      metricRow('Best Sharpe', formatRatio(aggregate.bestSharpe)),
    ]) : '')
    + section('Asset detail')
    + makeTable(
      ['Symbol', 'Supported', 'Note', 'Return', 'Sharpe', 'Max DD', 'Profit factor', 'Win rate', 'Trades'],
      assetRows
    )
    + `<p class="research-note">${escapeHtml(ca.caveats?.join(' '))}</p>`;
}

// ---------------------------------------------------------------------------
// Dispatcher

export const PANEL_RENDERERS = {
  dataQuality: renderDataQuality,
  primary: renderPrimary,
  splits: renderSplits,
  walkForward: renderWalkForward,
  sensitivity: renderSensitivity,
  monteCarlo: renderMonteCarlo,
  statistics: renderStatistics,
  stress: renderStress,
  regimes: renderRegimes,
  benchmark: renderBenchmark,
  crossPeriod: renderCrossPeriod,
  crossAsset: renderCrossAsset,
};
