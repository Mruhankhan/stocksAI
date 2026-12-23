import { icon } from '#components/icons.js';

function panel(id, title, body, note = '') {
  return `<section class="pf-panel pf-${id}" aria-labelledby="${id}-heading">
    <div class="pf-head">
      <h2 id="${id}-heading" ${id === 'risk' ? 'data-tour="risk-heading"' : ''}>${title}</h2>
      ${note}
      <div class="pf-actions">
        <label title="Swap panel with…" class="pf-swap">${icon('compare', 15)}<select aria-label="Swap ${title} with"></select></label>
        <button type="button" data-expand aria-label="Expand ${title}" title="Expand">${icon('expand', 14)}</button>
        <button type="button" data-fold aria-label="Toggle ${title}" title="Collapse" aria-expanded="true">${icon('chevron', 16)}</button>
      </div>
    </div>
    <div class="pf-body">${body}</div>
  </section>`;
}

export function renderPortfolio() {
  return `<div class="terminal-app workspace-app pf-app">
    <main class="pf-work" aria-label="Portfolio research">
      <div class="pf-controls">
        <h1>Portfolio research</h1>
        <label>Initial capital <input id="portfolio-capital" type="number" min="100" step="any" value="10000" required></label>
        <label>Benchmark <input id="portfolio-benchmark" value="SPY" spellcheck="false" maxlength="10"></label>
        <label>History <select id="portfolio-range"><option value="252">1 year</option><option value="504" selected>2 years</option><option value="756">3 years</option></select></label>
        <button id="portfolio-reset" type="button" title="Reset basket">Reset</button>
        <button id="portfolio-run" data-tour="portfolio-run" type="button">${icon('play', 15)}Build report</button>
      </div>
      <div id="portfolio-status" role="status"></div>
      <div class="pf-grid">
        <div class="pf-stack">
          ${panel('allocation', 'Allocation', '<div id="pf-ring"></div>', '<span id="allocation-summary"></span>')}
          ${panel('basket', 'Research basket', `
            <form id="allocation-form" autocomplete="off">
              <label class="visually-hidden" for="alloc-symbol">Add asset</label>
              <input id="alloc-symbol" data-tour="alloc-symbol" placeholder="Add ticker (e.g. AAPL)" list="symbol-options" spellcheck="false" required>
              <datalist id="symbol-options"></datalist>
              <label class="visually-hidden" for="alloc-weight">Weight (%)</label>
              <input id="alloc-weight" data-tour="alloc-weight" type="number" min="0" max="100" step="any" value="25" inputmode="decimal" required>
              <button type="submit">${icon('plus', 15)}Add</button>
            </form>
            <div class="pf-scroll"><table id="allocation-table"><thead><tr><th>Symbol</th><th>Weight</th><th>Exposure</th><th>Data</th><th aria-label="Remove"></th></tr></thead><tbody id="allocation-body"></tbody></table></div>
            <p class="pf-note" id="pf-weight-note"></p>`)}
          ${panel('sector', 'Sector exposure', '<div id="pf-sectors"></div>')}
        </div>
        <div class="pf-stack">
          ${panel('equity', 'Portfolio equity curve', `
            <div id="pf-equity-content" hidden>
              <div id="equity-note"></div>
              <div><canvas id="equity-chart" role="img" aria-label="Portfolio equity curve versus benchmark"></canvas></div>
              <h3>Drawdown</h3>
              <div><canvas id="drawdown-chart" role="img" aria-label="Portfolio drawdown from running peak"></canvas></div>
            </div>
            <p class="pf-note pf-placeholder">Build a report to compare portfolio growth and drawdown with the selected benchmark.</p>`)}
          ${panel('positions', 'Position-level performance', `
            <div class="pf-scroll"><table id="positions-table"><thead><tr><th>Symbol</th><th>Weight</th><th>Total return</th><th>Volatility</th><th>Sharpe</th><th>Max DD</th><th>VaR 95%</th><th>Contribution</th><th>Risk share</th></tr></thead><tbody id="positions-body"></tbody></table></div>`)}
          ${panel('bench', 'Benchmark comparison', '<dl id="benchmark-metrics"></dl>')}
        </div>
        <div class="pf-stack">
          ${panel('risk', 'Risk metrics', '<dl id="risk-metrics"></dl><details><summary>Method and limitations</summary><p id="risk-caveats" class="pf-note"></p></details>', '<span id="risk-observations"></span>')}
          ${panel('corr', 'Correlation matrix', '<div id="correlation-holder"></div>')}
          ${panel('div', 'Diversification', '<dl id="diversification-metrics"></dl>')}
        </div>
      </div>
      <dialog class="pf-modal"></dialog>
    </main>
  </div>`;
}

export function setupPanels(root) {
  const dialog = root.querySelector('.pf-modal');
  const panels = [...root.querySelectorAll('.pf-panel')];
  for (const panel of panels) {
    const heading = panel.querySelector('h2').textContent;
    const fold = panel.querySelector('[data-fold]');
    const expand = panel.querySelector('[data-expand]');
    const swap = panel.querySelector('.pf-swap select');
    swap.add(new Option('Swap panel with…', ''));
    panels.forEach((other, i) => {
      if (other !== panel) swap.add(new Option(other.querySelector('h2').textContent, i));
    });
    swap.onchange = () => {
      if (!swap.value) return;
      const other = panels[Number(swap.value)];
      const slot = document.createComment('panel');
      panel.replaceWith(slot);
      other.replaceWith(panel);
      slot.replaceWith(other);
      swap.value = '';
      swap.focus();
    };
    fold.onclick = () => {
      const collapsed = panel.classList.toggle('pf-closed');
      fold.setAttribute('aria-expanded', String(!collapsed));
      fold.title = collapsed ? 'Open' : 'Collapse';
    };
    expand.onclick = () => {
      if (dialog.open) return dialog.close();
      const slot = document.createComment('panel');
      panel.replaceWith(slot);
      dialog.append(panel);
      dialog.setAttribute('aria-label', heading);
      expand.innerHTML = icon('close', 16);
      expand.setAttribute('aria-label', expand.title = 'Close ' + heading);
      dialog.onclose = () => {
        slot.replaceWith(panel);
        expand.innerHTML = icon('expand', 14);
        expand.setAttribute('aria-label', expand.title = 'Expand ' + heading);
        expand.focus({ preventScroll: true });
      };
      dialog.showModal();
    };
  }
}
