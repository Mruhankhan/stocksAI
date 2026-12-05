// Experiment persistence (localStorage) and report export.
//
// The store mirrors the backend `ExperimentStore.list()` shape so the UI
// can show a history drawer without a server round-trip. Every stored
// record carries the experimentId and the request that produced it.

const STORE_KEY = 'stocksai.research.experiments';
const MAX_STORED = 50;

function readStore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function writeStore(records) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(records.slice(-MAX_STORED)));
  } catch {
    // Private browsing / quota exceeded — history is best-effort.
  }
}

/** All stored experiment summaries, newest first. */
export function listStoredExperiments() {
  return readStore().slice().reverse();
}

/** One full record by experimentId. */
export function getStoredExperiment(experimentId) {
  return readStore().find(r => r.experimentId === experimentId) || null;
}

/** Save the full record locally. */
export function saveExperiment(record) {
  if (!record?.experimentId) return;
  const store = readStore();
  const existing = store.findIndex(r => r.experimentId === record.experimentId);
  const entry = {
    experimentId: record.experimentId,
    createdAt: record.createdAt,
    symbols: record.request?.symbols || [],
    seed: record.seed,
    resultHash: record.resultHash,
    fullRecord: record,
  };
  if (existing >= 0) store[existing] = entry;
  else store.push(entry);
  writeStore(store);
}

/** Delete one local record. */
export function deleteStoredExperiment(experimentId) {
  const store = readStore().filter(r => r.experimentId !== experimentId);
  writeStore(store);
}

/** Clear all local records. */
export function clearStoredExperiments() {
  writeStore([]);
}

/** Export a full experiment record as an HTML report (printable). */
export function exportExperimentHtml(record) {
  if (!record) return '<p>No record.</p>';
  const request = record.request || {};
  const results = record.results || {};
  const primary = results.primary;
  const metrics = primary?.metrics || {};

  const format = (label, value) => `<tr><td>${label}</td><td>${value ?? '—'}</td></tr>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><title>Research report · ${record.experimentId}</title>
<style>
body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;color:#111;background:#fff}
h1,h2,h3{color:#0b0f14}h1{font-size:1.4rem;border-bottom:1px solid #ddd;padding-bottom:.5rem}
h2{font-size:1.1rem;margin-top:2rem;border-bottom:1px solid #eee;padding-bottom:.25rem}
table{width:100%;border-collapse:collapse;margin:.5rem 0}td,th{padding:.35rem .5rem;border:1px solid #e0e0e0;font-size:.85rem}
th{background:#f5f5f5;text-align:left}.positive{color:#0a8c3f}.negative{color:#c42e2e}
.muted{color:#666}code{background:#f0f0f0;padding:.1rem .25rem;border-radius:3px}
@media print{body{margin:0}.muted{color:#666}}
</style></head><body>
<h1>Quantitative research report</h1>
<p class="muted"><strong>Experiment ID:</strong> ${record.experimentId} · <strong>Created:</strong> ${record.createdAt || '—'} · <strong>Result hash:</strong> ${record.resultHash || '—'}</p>
<p class="muted"><strong>Symbols:</strong> ${(request.symbols || []).join(', ')} · <strong>Interval:</strong> ${request.interval || '1D'} · <strong>Benchmark:</strong> ${request.benchmarkSymbol || 'SPY'}</p>
<p class="muted"><strong>Strategy:</strong> EMA(${request.strategy?.fast || 9}, ${request.strategy?.slow || 21})${request.strategy?.stopLoss ? `, stop ${request.strategy.stopLoss}` : ''}${request.strategy?.takeProfit ? `, target ${request.strategy.takeProfit}` : ''} · <strong>Costs:</strong> ${request.costs?.feeBps || 5}bps fee, ${request.costs?.spreadBps || 0}bps spread, ${request.costs?.slippageBps || 2}bps slip · <strong>Seed:</strong> ${record.seed}</p>

<h2>Primary result</h2>
<table>${format('Total return', metrics.totalReturn != null ? `${(metrics.totalReturn * 100).toFixed(2)}%` : '—')}
${format('CAGR', metrics.cagr != null ? `${(metrics.cagr * 100).toFixed(2)}%` : '—')}
${format('Sharpe', metrics.sharpe != null ? metrics.sharpe.toFixed(2) : '—')}
${format('Sortino', metrics.sortino != null ? metrics.sortino.toFixed(2) : '—')}
${format('Max drawdown', metrics.maxDrawdown != null ? `${(metrics.maxDrawdown * 100).toFixed(2)}%` : '—')}
${format('Calmar', metrics.calmar != null ? metrics.calmar.toFixed(2) : '—')}
${format('Recovery factor', metrics.recoveryFactor != null ? metrics.recoveryFactor.toFixed(2) : '—')}
${format('Profit factor', metrics.profitFactor != null ? metrics.profitFactor.toFixed(2) : '—')}
${format('Win rate', metrics.winRate != null ? `${(metrics.winRate * 100).toFixed(2)}%` : '—')}
${format('Expectancy / trade', metrics.expectancyReturn != null ? `${(metrics.expectancyReturn * 100).toFixed(2)}%` : '—')}
${format('Trades', metrics.totalTrades != null ? metrics.totalTrades : '—')}
${format('Exposure', metrics.exposure != null ? `${(metrics.exposure * 100).toFixed(2)}%` : '—')}
${format('VaR 95%', metrics.valueAtRisk != null ? `${(metrics.valueAtRisk * 100).toFixed(2)}%` : '—')}
${format('CVaR 95%', metrics.conditionalValueAtRisk != null ? `${(metrics.conditionalValueAtRisk * 100).toFixed(2)}%` : '—')}
${format('Volatility (ann.)', metrics.volatility != null ? `${(metrics.volatility * 100).toFixed(2)}%` : '—')}
${format('Final capital', metrics.finalCapital != null ? `$${metrics.finalCapital.toLocaleString('en-US', {maximumFractionDigits:0})}` : '—')}</table>

${record.warnings?.length ? `<h2>Warnings</h2><ul>${record.warnings.map(w => `<li>${w}</li>`).join('')}</ul>` : ''}
${record.limitations?.length ? `<h2>Limitations</h2><ul>${record.limitations.map(l => `<li>${l}</li>`).join('')}</ul>` : ''}
<p class="muted">Generated by StocksAI research engine ${record.engine?.version || 'unknown'} · ${record.engine?.executionModel || 'next-open'}</p>
</body></html>`;
}

/** Download the HTML report as a file. */
export function downloadExperimentReport(record) {
  const html = exportExperimentHtml(record);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `research-${record.experimentId}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Markdown summary for clipboard / git issues. */
export function exportExperimentMarkdown(record) {
  if (!record) return 'No record.';
  const request = record.request || {};
  const results = record.results || {};
  const primary = results.primary;
  const metrics = primary?.metrics || {};
  const lines = [
    `# Research report: ${record.experimentId}`,
    `**Created:** ${record.createdAt || '—'}  **Result hash:** ${record.resultHash || '—'}`,
    `**Symbols:** ${(request.symbols || []).join(', ')}  **Interval:** ${request.interval || '1D'}  **Benchmark:** ${request.benchmarkSymbol || 'SPY'}`,
    `**Strategy:** EMA(${request.strategy?.fast || 9}, ${request.strategy?.slow || 21})${request.strategy?.stopLoss ? `, stop ${request.strategy.stopLoss}` : ''}${request.strategy?.takeProfit ? `, target ${request.strategy.takeProfit}` : ''}`,
    `**Costs:** ${request.costs?.feeBps || 5}bps fee, ${request.costs?.spreadBps || 0}bps spread, ${request.costs?.slippageBps || 2}bps slip  **Seed:** ${record.seed}`,
    '',
    '## Primary result',
    '| Metric | Value |',
    '| --- | --- |',
    `| Total return | ${metrics.totalReturn != null ? `${(metrics.totalReturn * 100).toFixed(2)}%` : '—'} |`,
    `| CAGR | ${metrics.cagr != null ? `${(metrics.cagr * 100).toFixed(2)}%` : '—'} |`,
    `| Sharpe | ${metrics.sharpe != null ? metrics.sharpe.toFixed(2) : '—'} |`,
    `| Sortino | ${metrics.sortino != null ? metrics.sortino.toFixed(2) : '—'} |`,
    `| Max drawdown | ${metrics.maxDrawdown != null ? `${(metrics.maxDrawdown * 100).toFixed(2)}%` : '—'} |`,
    `| Calmar | ${metrics.calmar != null ? metrics.calmar.toFixed(2) : '—'} |`,
    `| Recovery factor | ${metrics.recoveryFactor != null ? metrics.recoveryFactor.toFixed(2) : '—'} |`,
    `| Profit factor | ${metrics.profitFactor != null ? metrics.profitFactor.toFixed(2) : '—'} |`,
    `| Win rate | ${metrics.winRate != null ? `${(metrics.winRate * 100).toFixed(2)}%` : '—'} |`,
    `| Expectancy / trade | ${metrics.expectancyReturn != null ? `${(metrics.expectancyReturn * 100).toFixed(2)}%` : '—'} |`,
    `| Trades | ${metrics.totalTrades != null ? metrics.totalTrades : '—'} |`,
    `| Exposure | ${metrics.exposure != null ? `${(metrics.exposure * 100).toFixed(2)}%` : '—'} |`,
    `| VaR 95% | ${metrics.valueAtRisk != null ? `${(metrics.valueAtRisk * 100).toFixed(2)}%` : '—'} |`,
    `| CVaR 95% | ${metrics.conditionalValueAtRisk != null ? `${(metrics.conditionalValueAtRisk * 100).toFixed(2)}%` : '—'} |`,
    `| Volatility (ann.) | ${metrics.volatility != null ? `${(metrics.volatility * 100).toFixed(2)}%` : '—'} |`,
    `| Final capital | ${metrics.finalCapital != null ? `$${metrics.finalCapital.toLocaleString('en-US', {maximumFractionDigits:0})}` : '—'} |`,
    '',
    record.warnings?.length ? `## Warnings\n${record.warnings.map(w => `- ${w}`).join('\n')}` : '',
    record.limitations?.length ? `## Limitations\n${record.limitations.map(l => `- ${l}`).join('\n')}` : '',
    `*Engine ${record.engine?.version || 'unknown'} · ${record.engine?.executionModel || 'next-open'}*`,
  ];
  return lines.filter(Boolean).join('\n');
}

/** Copy markdown to clipboard. */
export async function copyExperimentMarkdown(record) {
  const text = exportExperimentMarkdown(record);
  await navigator.clipboard.writeText(text);
  return true;
}
