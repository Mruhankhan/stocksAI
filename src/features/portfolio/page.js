import { brandMark, icon } from '#components/icons.js';

export function renderPortfolio() {
  return `
    <div class="terminal-app workspace-app">
      <header class="app-bar">
        <a class="brand" href="/" aria-label="StocksAI home">${brandMark()}<span>stocks<span>AI</span></span></a>
        <span class="workspace-title">Portfolio research</span>
        <nav class="workspace-nav" aria-label="Workspaces">
          <a href="/terminal.html">Terminal</a>
          <a href="/portfolio.html" class="active" aria-current="page">Portfolio</a>
          <a href="/maritime.html">Maritime</a>
        </nav>
        <span id="portfolio-status" class="market-state">Building report…</span>
      </header>

      <section class="portfolio-controls">
        <form id="allocation-form" class="allocation-form" autocomplete="off">
          <label class="visually-hidden" for="alloc-symbol">Add asset</label>
          <input id="alloc-symbol" data-tour="alloc-symbol" placeholder="Add ticker (e.g. AAPL)" list="symbol-options" spellcheck="false">
          <datalist id="symbol-options"></datalist>
          <label class="visually-hidden" for="alloc-weight">Weight</label>
          <input id="alloc-weight" data-tour="alloc-weight" type="number" min="0" max="100" step="0.5" value="25" inputmode="decimal">
          <button type="submit">${icon('plus', 15)}Add</button>
        </form>
        <label class="control-inline">Initial capital <input id="portfolio-capital" type="number" min="100" step="500" value="10000"></label>
        <label class="control-inline">Benchmark <input id="portfolio-benchmark" value="SPY" spellcheck="false" maxlength="10"></label>
        <label class="control-inline">History <select id="portfolio-range"><option value="252">1 year</option><option value="504" selected>2 years</option><option value="756">3 years</option></select></label>
        <button id="portfolio-run" data-tour="portfolio-run" class="primary-button" type="button">${icon('play', 15)}Build report</button>
        <button id="portfolio-reset" class="mini-button" type="button">Reset</button>
      </section>

      <div class="workspace-grid portfolio-grid">
        <main class="portfolio-main">
          <section class="workspace-section" aria-labelledby="allocation-heading">
            <div class="section-heading"><h2 id="allocation-heading">Allocation</h2><span id="allocation-summary" class="section-note"></span></div>
            <div class="allocation-table-wrap"><table class="data-table" id="allocation-table"><thead><tr><th>Symbol</th><th>Weight</th><th>Exposure</th><th>Data</th><th></th></tr></thead><tbody id="allocation-body"><tr><td colspan="5" class="muted">Add at least two tickers to build a portfolio.</td></tr></tbody></table></div>
            <p class="panel-note">Weights are normalized when the report runs. Daily candles come from the same provider chain as the terminal and are labeled per row.</p>
          </section>

          <section class="workspace-section" aria-labelledby="equity-heading">
            <div class="section-heading"><h2 id="equity-heading">Portfolio equity curve</h2><span id="equity-note" class="section-note"></span></div>
            <div class="chart-holder"><canvas id="equity-chart" aria-label="Portfolio equity curve versus benchmark"></canvas></div>
            <div class="chart-holder small"><canvas id="drawdown-chart" aria-label="Portfolio drawdown from running peak"></canvas></div>
          </section>

          <section class="workspace-section" aria-labelledby="positions-heading">
            <div class="section-heading"><h2 id="positions-heading">Position-level performance</h2></div>
            <div class="table-scroll"><table class="data-table" id="positions-table"><thead><tr><th>Symbol</th><th>Weight</th><th>Total return</th><th>Volatility</th><th>Sharpe</th><th>Max DD</th><th>VaR 95%</th><th>Contribution</th><th>Risk share</th></tr></thead><tbody id="positions-body"></tbody></table></div>
          </section>
        </main>

        <aside class="portfolio-side">
          <section class="workspace-section" aria-labelledby="risk-heading">
            <div class="section-heading"><h2 id="risk-heading" data-tour="risk-heading">Risk metrics</h2><span id="risk-observations" class="section-note"></span></div>
            <dl class="metric-grid wide" id="risk-metrics"></dl>
            <p class="panel-note" id="risk-caveats"></p>
          </section>
          <section class="workspace-section" aria-labelledby="corr-heading">
            <div class="section-heading"><h2 id="corr-heading">Correlation matrix</h2><span class="section-note">daily returns</span></div>
            <div class="table-scroll" id="correlation-holder"><p class="panel-note">Run the report to compute the matrix.</p></div>
          </section>
          <section class="workspace-section" aria-labelledby="div-heading">
            <div class="section-heading"><h2 id="div-heading">Diversification</h2></div>
            <dl class="metric-grid wide" id="diversification-metrics"></dl>
          </section>
          <section class="workspace-section" aria-labelledby="bench-heading">
            <div class="section-heading"><h2 id="bench-heading">Benchmark comparison</h2></div>
            <dl class="metric-grid wide" id="benchmark-metrics"></dl>
          </section>
        </aside>
      </div>
    </div>
  `;
}
