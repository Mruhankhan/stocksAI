import { brandMark, icon } from '#components/icons.js';

export function renderTerminal() {
  return `
    <div class="terminal-app">
      <header class="app-bar">
        <a class="brand" href="/" aria-label="StocksAI home">${brandMark()}<span>stocks<span>AI</span></span></a>
        <span class="workspace-title">Market terminal</span>
        <form id="search-form" data-tour="search-form" class="global-search" autocomplete="off"><label class="visually-hidden" for="symbol-input">Search stock symbol</label>${icon('search', 17)}<input id="symbol-input" name="symbol" value="AAPL" placeholder="Search a ticker" spellcheck="false" list="symbol-options"><datalist id="symbol-options"></datalist><button type="submit">Search</button></form>
        <span id="market-state" class="market-state">Loading market</span>
        <a class="app-icon" href="/" title="Back to homepage" aria-label="Back to homepage">${icon('home', 18)}</a>
        <button class="app-icon mobile-panel-button" id="mobile-watchlist-toggle" type="button" aria-label="Toggle watchlist" aria-expanded="false">${icon('panel', 18)}</button>
        <button class="app-icon mobile-panel-button" id="mobile-ai-toggle" type="button" aria-label="Toggle AI analysis" aria-expanded="false">${icon('spark', 18)}</button>
      </header>

      <section class="quote-header">
        <div class="quote-identity"><span class="quote-symbol" id="quote-symbol">AAPL</span><span id="quote-name">Apple Inc.</span><span class="quote-exchange" id="exchange">NASDAQ</span></div>
        <div class="quote-price"><strong id="quote-price">—</strong><span id="ohlc-change">—</span><button class="backtest-launch" id="backtest-toggle" type="button" data-tooltip="Open the backtesting terminal for this symbol">${icon('replay', 15)}<span>Backtest</span></button></div>
        <dl class="quote-ohlc"><div><dt>Open</dt><dd id="ohlc-open">—</dd></div><div><dt>High</dt><dd id="ohlc-high">—</dd></div><div><dt>Low</dt><dd id="ohlc-low">—</dd></div><div><dt>Close</dt><dd id="ohlc-close">—</dd></div><div><dt>Volume</dt><dd id="volume-value">—</dd></div></dl>
        <div class="session-timer"><span id="candle-label">Next candle</span><strong id="candle-timer">—</strong></div>
      </section>

      <nav class="market-overview" id="market-overview" data-tour="market-overview" aria-label="Market overview">
        <span class="overview-label">Overview</span>
        <div id="overview-pills" class="overview-pills" role="list"><span class="overview-loading">Loading indices…</span></div>
        <span id="overview-status" class="overview-status" role="status"></span>
      </nav>

      <div class="terminal-grid">
        <aside class="drawing-rail" aria-label="Chart drawing tools">
          <button class="rail-button active" data-tool="cursor" type="button" aria-label="Crosshair and pan" aria-pressed="true" data-tooltip="Crosshair and pan">${icon('crosshair')}</button>
          <button class="rail-button" data-tool="trend" type="button" aria-label="Trend line" aria-pressed="false" data-tooltip="Trend line">${icon('trend')}</button>
          <button class="rail-button" data-tool="level" type="button" aria-label="Horizontal price level" aria-pressed="false" data-tooltip="Horizontal price level">${icon('level')}</button>
          <button class="rail-button" data-tool="vertical" type="button" aria-label="Vertical time marker" aria-pressed="false" data-tooltip="Vertical time marker">${icon('vertical')}</button>
          <button class="rail-button" data-tool="box" type="button" aria-label="Rectangle zone" aria-pressed="false" data-tooltip="Rectangle zone">${icon('box')}</button>
          <button class="rail-button" data-tool="text" type="button" aria-label="Text annotation" aria-pressed="false" data-tooltip="Text annotation">${icon('text')}</button>
          <button class="rail-button" data-tool="ray" type="button" aria-label="Ray" aria-pressed="false" data-tooltip="Ray">${icon('ray')}</button>
          <button class="rail-button" data-tool="channel" type="button" aria-label="Channel" aria-pressed="false" data-tooltip="Channel">${icon('channel')}</button>
          <button class="rail-button" data-tool="fibonacci" type="button" aria-label="Fibonacci retracement" aria-pressed="false" data-tooltip="Fibonacci retracement">${icon('fibonacci')}</button>
          <span class="rail-separator"></span>
          <button class="rail-button" id="clear-drawings" type="button" aria-label="Clear drawings for this symbol and timeframe" data-tooltip="Clear drawings">${icon('trash')}</button>
          <span class="rail-spacer"></span>
          <button class="rail-button" id="reset-view" type="button" aria-label="Reset chart view" data-tooltip="Reset chart view">${icon('zoom')}</button>
        </aside>

        <main class="chart-workspace">
          <div class="chart-toolbar">
            <div class="timeframe-tabs" role="group" aria-label="Candle interval">${['1m','5m','10m','15m','30m','1h','4h','1D','1W','1M'].map(interval => `<button data-interval="${interval}" type="button" class="${interval === '1m' ? 'active' : ''}" aria-pressed="${interval === '1m'}">${interval === '1h' ? '1H' : interval === '1D' ? '1D' : interval === '1W' ? '1W' : interval === '1M' ? '1M' : interval}</button>`).join('')}</div>
            <span class="toolbar-separator"></span>
            <div class="chart-type-menu" role="group" aria-label="Chart style"><button id="chart-type-candle" class="toolbar-button chart-type-button active" data-chart-type="candle" type="button" aria-pressed="true">${icon('candle', 14)}<span>Candles</span></button><button id="chart-type-line" class="toolbar-button chart-type-button" data-chart-type="line" type="button" aria-pressed="false">${icon('line', 14)}<span>Line</span></button><button id="chart-type-area" class="toolbar-button chart-type-button" data-chart-type="area" type="button" aria-pressed="false">${icon('area', 14)}<span>Area</span></button><button id="chart-type-bars" class="toolbar-button chart-type-button" data-chart-type="bars" type="button" aria-pressed="false">${icon('bars', 14)}<span>OHLC</span></button></div>
            <span class="toolbar-separator"></span>
            <div class="scale-mode-menu" role="group" aria-label="Price scale"><button id="scale-mode-linear" class="toolbar-button scale-mode-button active" data-scale-mode="linear" type="button" aria-pressed="true">${icon('scale', 14)}<span>Linear</span></button><button id="scale-mode-log" class="toolbar-button scale-mode-button" data-scale-mode="log" type="button" aria-pressed="false">${icon('scale', 14)}<span>Log</span></button><button id="scale-mode-percentage" class="toolbar-button scale-mode-button" data-scale-mode="percentage" type="button" aria-pressed="false">${icon('scale', 14)}<span>%</span></button></div>
            <span class="toolbar-separator"></span>
            <button class="toolbar-button" id="layout-toggle" type="button" aria-expanded="false" aria-label="Multi-chart layout">${icon('layers', 14)}<span>Layout</span></button>
            <span class="toolbar-separator"></span>
            <div class="indicator-menu"><button class="toolbar-button" id="indicator-menu-toggle" data-tour="indicator-menu-toggle" type="button" aria-expanded="false" aria-controls="indicator-panel">${icon('sliders', 16)}Indicators${icon('chevron', 14)}</button><div class="indicator-panel" id="indicator-panel" hidden><label><input id="ema9-toggle" type="checkbox" checked><span class="indicator-color ema9"></span>EMA 9</label><label><input id="ema21-toggle" type="checkbox" checked><span class="indicator-color ema21"></span>EMA 21</label><label><input id="vwap-toggle" type="checkbox"><span class="indicator-color vwap"></span>VWAP</label><label><input id="volume-toggle" type="checkbox" checked><span class="indicator-color volume"></span>Volume</label><label><input id="profile-toggle" type="checkbox"><span class="indicator-color profile"></span>Volume profile (estimate)</label><label><input id="levels-toggle" type="checkbox"><span class="indicator-color levels"></span>Support / resistance</label><label class="scale-control" for="scale-input">Price padding<input id="scale-input" type="range" min="0.04" max="0.6" step="0.02" value="0.12"></label><div class="indicator-section" style="margin-top:var(--space-sm); padding-top:var(--space-sm); border-top:1px solid var(--color-rule);"><label><input id="chart-settings-toggle" type="checkbox"><span class="indicator-color" style="background:var(--color-accent);"></span>Chart settings</label><div id="chart-settings-panel" hidden style="margin-top:var(--space-xs); border:1px solid var(--color-rule); border-radius:var(--radius-control); padding:var(--space-sm); background:var(--color-glass);"><label style="display:block; font-size:var(--text-xs); color:var(--color-muted); margin-bottom:var(--space-xs);">Chart style</label><div style="display:flex; gap:var(--space-xs);"><button data-chart-type="candle" class="chart-type-button settings-type-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">Candles</button><button data-chart-type="line" class="chart-type-button settings-type-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">Line</button><button data-chart-type="area" class="chart-type-button settings-type-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">Area</button><button data-chart-type="bars" class="chart-type-button settings-type-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">OHLC</button></div><label style="display:block; font-size:var(--text-xs); color:var(--color-muted); margin-top:var(--space-sm); margin-bottom:var(--space-xs);">Price scale</label><div style="display:flex; gap:var(--space-xs);"><button data-scale-mode="linear" class="scale-mode-button settings-scale-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">Linear</button><button data-scale-mode="log" class="scale-mode-button settings-scale-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">Log</button><button data-scale-mode="percentage" class="scale-mode-button settings-scale-btn" style="flex:1; padding:4px 6px; font-size:var(--text-xs);">%</button></div></div></div></div></div>
            <form id="compare-form" data-tour="compare-form" class="compare-form" autocomplete="off"><label class="visually-hidden" for="compare-input">Compare symbol</label>${icon('compare', 15)}<input id="compare-input" placeholder="Compare" list="symbol-options" spellcheck="false"><button type="submit">Add</button><button id="clear-compare" type="button" aria-label="Remove comparison">${icon('close', 14)}</button></form>
            <span class="toolbar-spacer"></span>
            <button class="toolbar-button" id="orderflow-panel-toggle" type="button" aria-expanded="false" aria-controls="orderflow-panel">${icon('chart', 16)}<span>Order flow</span></button>
            <button class="toolbar-button" id="levels-panel-toggle" type="button" aria-expanded="false" aria-controls="levels-panel">${icon('level', 16)}<span>Levels &amp; MTF</span></button>
            <button class="toolbar-button" id="ai-panel-toggle" type="button" aria-expanded="false" aria-controls="ai-analysis">${icon('spark', 16)}<span>AI analysis</span></button>
          </div>

          <div class="chart-stage" id="chart-stage" data-tour="chart-stage">
            <canvas id="price-chart" tabindex="0" aria-label="Interactive stock chart. Use arrow keys to pan, plus and minus to zoom, and Home to return to the latest candle."></canvas>
            <canvas id="price-chart-2" tabindex="0" class="chart-panel-2" hidden aria-label="Second chart panel (multi-chart layout)"></canvas>
            <div id="data-window" class="data-window">Move over the chart to inspect a candle</div>
            <div id="chart-loading" class="chart-loading" role="status">Loading AAPL chart…</div>
            <div id="chart-error" class="chart-error" role="alert" hidden><strong>Market data could not be loaded.</strong><p id="chart-error-message">Check the symbol and try again.</p><button id="retry-chart" type="button">Try again</button></div>
            <div class="chart-watermark">stocksAI</div>
            <div class="chart-keyboard-hint">Drag to pan <span>·</span> Scroll to zoom</div>
          </div>

          <div class="replay-bar" aria-label="Historical replay controls">
            <button id="replay-start" class="replay-primary" type="button" aria-label="Start or pause historical replay">${icon('replay', 16)}<span>Replay</span></button>
            <button id="replay-back" type="button" aria-label="Step backward one candle" disabled>${icon('back', 16)}</button>
            <button id="replay-step" type="button" aria-label="Step forward one candle" disabled>${icon('forward', 16)}</button>
            <button id="replay-stop" type="button" aria-label="Return to live chart" disabled>${icon('close', 16)}</button>
            <label class="replay-speed" for="replay-speed">Speed<select id="replay-speed" disabled><option value="1400">0.5×</option><option value="700" selected>1×</option><option value="350">2×</option><option value="175">4×</option></select></label>
            <input id="replay-position" class="replay-position" type="range" min="0" max="100" value="100" aria-label="Replay timeline" disabled>
            <span id="replay-time" class="replay-time">Latest available data</span>
          </div>
          <footer class="workspace-status"><span id="status" role="status">Connecting to market data…</span><span id="quote-range">1m</span><span id="data-provider" class="data-provider">CONNECTING…</span></footer>
        </main>

        <aside class="watchlist-panel" id="watchlist-panel" aria-label="Watchlist">
          <div class="panel-heading"><h2>Watchlist</h2><button id="watchlist-toggle" class="panel-collapse" type="button" aria-label="Collapse watchlist">${icon('panel', 17)}</button></div>
          <form id="watchlist-add-form" data-tour="watchlist-add-form" class="watchlist-add" autocomplete="off"><label class="visually-hidden" for="watchlist-add-input">Add symbol to watchlist</label><input id="watchlist-add-input" placeholder="Add ticker" list="symbol-options" spellcheck="false"><button type="submit" aria-label="Add symbol to watchlist">${icon('plus', 15)}</button></form>
          <div class="watchlist-columns"><span>Symbol</span><span>Last</span><span>Chg</span><span>Chg%</span></div>
          <div id="watchlist" class="watchlist"></div>
          <div class="watchlist-note">Saved locally. Select a symbol to open its chart.</div>
          <form id="alert-form" data-tour="alert-form" class="alert-form" autocomplete="off"><h3>Price alert</h3><div class="alert-inputs"><label><span>Condition</span><select id="alert-condition"><option value="above">Above</option><option value="below">Below</option></select></label><label><span>Price</span><input id="alert-price" inputmode="decimal" placeholder="0.00" required></label><button type="submit" aria-label="Save price alert">${icon('bell', 16)}</button></div><div id="alert-list" class="alert-list"></div></form>
        </aside>
        <button id="watchlist-expand" class="watchlist-expand" type="button" aria-label="Expand watchlist" hidden>${icon('panel', 18)}</button>

        <aside class="ai-panel orderflow-panel" id="orderflow-panel" aria-label="Order flow and market microstructure" hidden>
          <div class="panel-heading"><div><h2>Order flow</h2><span id="orderflow-capabilities">Checking provider capabilities…</span></div><button class="panel-collapse" id="orderflow-panel-close" type="button" aria-label="Close order flow panel">${icon('close', 17)}</button></div>
          <p class="panel-note">Derived from the displayed OHLCV candles. Without a bid/ask or tick provider, buy/sell splits are <strong>estimates</strong>, not aggressor-tagged data.</p>
          <div id="orderflow-unavailable" class="capability-list" hidden></div>
          <div class="orderflow-stats" id="orderflow-stats"></div>
          <div class="orderflow-delta" id="orderflow-delta"></div>
          <div class="orderflow-profile" id="orderflow-profile"></div>
          <div class="orderflow-footprint" id="orderflow-footprint"></div>
        </aside>

        <aside class="ai-panel levels-panel" id="levels-panel" aria-label="Support, resistance and multi-timeframe" hidden>
          <div class="panel-heading"><div><h2>Levels &amp; timeframes</h2><span id="levels-source">Computed from loaded candles</span></div><button class="panel-collapse" id="levels-panel-close" type="button" aria-label="Close levels panel">${icon('close', 17)}</button></div>
          <div id="levels-content" class="levels-content"><p class="panel-note">Load a symbol to compute swing-based support/resistance and floor pivots.</p></div>
          <div class="mtf-block"><div class="panel-subhead"><h3>Multi-timeframe alignment</h3><button id="mtf-refresh" class="mini-button" type="button">${icon('refresh', 13)}Fetch all timeframes</button></div><div id="mtf-content"><p class="panel-note">Loads 1m–1D candles for this symbol sequentially; uses the same provider chain.</p></div></div>
        </aside>

        <aside class="ai-panel" id="ai-analysis" aria-label="AI market intelligence" hidden>
          <div class="panel-heading"><div><h2>Market intelligence</h2><span id="ai-provider-status">Checking provider…</span></div><button class="panel-collapse" id="ai-panel-close" type="button" aria-label="Close AI analysis">${icon('close', 17)}</button></div>
          <form id="ai-form" class="ai-controls">
            <label for="ai-mode">Analysis source<select id="ai-mode"><option value="local">Local technical engine</option><option value="freellmapi">FreeLLMAPI (optional)</option></select></label>
            <label for="ai-model">Model routing<div class="model-select"><select id="ai-model"><option value="auto">Best available (auto)</option><option value="auto:fast">Fast (auto:fast)</option></select><button id="ai-refresh-models" type="button" aria-label="Refresh available models">${icon('refresh', 15)}</button></div></label>
            <label class="fallback-toggle"><input id="ai-fallback" type="checkbox" checked><span>Allow configured fallback</span></label>
            <button id="ai-analyze" class="ai-analyze-button" type="submit">${icon('spark', 16)}Analyze chart</button>
          </form>
          <div id="ai-response-meta" class="ai-response-meta"></div>
          <div id="ai-results" class="ai-results"><div class="ai-empty">${icon('spark', 26)}<h3>Evidence before opinion.</h3><p>Analyze the candles currently loaded in the terminal. Your symbol and timeframe are always shown with the result.</p></div></div>
          <p id="ai-disclaimer" class="ai-disclaimer">Choose local analysis or a discovered FreeLLMAPI model. AI responses are not financial advice.</p>
        </aside>
      </div>

    </div>
  `;
}
