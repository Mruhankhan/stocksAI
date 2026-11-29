import { brandMark, icon } from '../ui/icons.js';

export function renderHome() {
  return `
    <a class="skip-link" href="#market-lab">Skip to Market Lab</a>
    <header class="home-nav container">
      <a class="brand" href="/" aria-label="StocksAI home">${brandMark()}<span>stocks<span>AI</span></span></a>
      <nav class="home-nav-links" id="home-links" aria-label="Main navigation">
        <a href="#product">Product</a><a href="#features">Features</a><a href="#market-lab">Market demo</a><a href="#technology">Technology</a>
      </nav>
      <a class="button button-small button-glass" href="/terminal.html">Launch terminal ${icon('arrow', 16)}</a>
      <button class="icon-button nav-menu" id="nav-menu" aria-label="Toggle navigation" aria-expanded="false" aria-controls="home-links">${icon('menu')}</button>
    </header>
    <main>
      <section class="home-hero container" id="product">
        <div class="hero-copy">
          <h1>The market never<br>stands still.</h1>
          <p class="lead">Analyze price action, uncover market structure, and turn complex market data into actionable intelligence.</p>
          <div class="hero-actions"><a class="button" href="/terminal.html">Explore the terminal ${icon('arrow', 18)}</a><a class="button button-quiet" href="#market-lab">Try interactive demo</a></div>
          <p class="hero-note">See the market differently.</p>
        </div>
        <div class="market-observatory" id="market-observatory">
          <canvas id="market-scene" aria-label="Illustrative three-dimensional market visualization" role="img"></canvas>
          <div class="scene-ticker ticker-one"><span>NVDA</span><span class="scene-line"></span><span>Price in motion</span></div>
          <div class="scene-ticker ticker-two"><span>Structure</span><span class="scene-line"></span><span>Beyond the candle</span></div>
          <div class="scene-status"><span class="status-light"></span>Illustrative market space<button id="scene-toggle" class="scene-toggle" type="button" aria-label="Pause market visualization">${icon('pause', 14)}<span>Pause</span></button></div>
          <div class="scene-fallback" id="scene-fallback" hidden><p>Explore the market through data, not noise.</p><a href="#market-lab" class="text-link">Open Market Lab ${icon('arrow', 16)}</a></div>
        </div>
        <div class="hero-footnote"><span>StocksAI Market Intelligence</span><span>Understand market movements. Discover opportunities. Analyze with intelligence.</span></div>
      </section>

      <section class="home-section container market-lab-section" id="market-lab">
        <div class="section-heading"><h2>A market you can<br>put your hands on.</h2><div><span class="section-name">Market Lab</span><p class="lead">Experience the market before entering the terminal.</p></div></div>
        <div class="lab-frame">
          <div class="lab-header"><div class="lab-symbol"><strong id="lab-symbol">NVDA</strong><span id="lab-company">NVIDIA Corporation</span></div><div class="lab-price"><strong id="lab-price">—</strong><span id="lab-change">Illustrative data</span></div><span class="data-label" id="lab-data-label">Illustrative market data</span></div>
          <div class="lab-controls"><div class="symbol-tabs" role="group" aria-label="Market Lab stock"><button class="active" data-lab-symbol="NVDA">NVDA</button><button data-lab-symbol="MU">MU</button><button data-lab-symbol="AMD">AMD</button><button data-lab-symbol="ALAB">ALAB</button><button data-lab-symbol="MRVL">MRVL</button><button data-lab-symbol="TSLA">TSLA</button></div><div class="interval-tabs" role="group" aria-label="Market Lab timeframe">${['1m','5m','15m','1h','4h','1D'].map(interval => `<button data-lab-interval="${interval}" class="${interval === '15m' ? 'active' : ''}">${interval === '1h' ? '1H' : interval === '4h' ? '4H' : interval}</button>`).join('')}</div></div>
          <div class="lab-content"><div class="lab-chart"><div class="indicator-controls"><button data-lab-indicator="ema9" class="indicator-ema9 active" aria-pressed="true">EMA 9</button><button data-lab-indicator="ema21" class="indicator-ema21 active" aria-pressed="true">EMA 21</button><button data-lab-indicator="vwap" class="indicator-vwap active" aria-pressed="true">VWAP</button></div><canvas id="lab-chart" aria-label="Interactive candlestick chart with indicators"></canvas><div id="lab-tooltip" class="chart-tooltip" hidden></div></div><aside class="lab-analysis"><span class="panel-label">Technical observations</span><h3 id="lab-trend-title">Reading price action</h3><dl id="lab-analysis-list"><div><dt>Market structure</dt><dd>Calculated from the displayed candles.</dd></div></dl><p class="analysis-note" id="lab-analysis-note">Rule-based observations, not a live AI response.</p></aside></div>
          <div class="lab-footer"><button class="data-mode" id="lab-data-mode" type="button">Use latest available market data ${icon('refresh', 15)}</button><a class="text-link" id="lab-terminal-link" href="/terminal.html?symbol=NVDA&interval=15m">Open full terminal ${icon('arrow', 16)}</a></div>
        </div>
      </section>

      <section class="home-section container story-split" id="features">
        <div><h2>Every move<br>has a story.</h2><p class="lead">Read the relationship between price, volume, and market structure. A candle is the beginning of the analysis, not the end.</p><a class="text-link" href="/terminal.html">Understand your market ${icon('arrow', 16)}</a></div>
        <div class="structure-ledger"><div class="ledger-row"><span>Price action</span><strong>OHLC and crosshair inspection</strong><span>See each move in context.</span></div><div class="ledger-row"><span>Trend</span><strong>EMA 9 and EMA 21</strong><span>Follow momentum across timeframes.</span></div><div class="ledger-row"><span>Participation</span><strong>Volume and session VWAP</strong><span>Measure the weight behind the move.</span></div><div class="ledger-row"><span>Your structure</span><strong>Zones, levels, and notes</strong><span>Keep your analysis on the chart.</span></div></div>
      </section>

      <section class="home-section chart-story" aria-labelledby="chart-story-title"><div class="container"><div class="section-heading"><h2 id="chart-story-title">Precision in<br>every candle.</h2><p class="lead">A professional charting workspace for close reading, not passive watching.</p></div><div class="chart-story-stage" id="chart-story-stage"><canvas id="story-chart" aria-label="Illustrative candlestick chart showing EMA and VWAP indicators"></canvas><div class="story-annotation"><span>Chart your perspective.</span><p>Zoom into the moment. Compare the timeframes. Mark the level that changes your mind.</p></div></div><div class="capability-strip"><span>Cursor-centered zoom</span><span>Six chart intervals</span><span>Historical replay</span><span>Saved chart drawings</span></div></div></section>

      <section class="home-section container intelligence-section" id="technology"><div class="intelligence-statement"><span class="section-name">AI market intelligence</span><h2>Intelligence behind<br>every decision.</h2><p class="lead">Technical context when you need it. Choose a provider, inspect the evidence, and keep the final judgment yours.</p><a class="button button-quiet" href="/terminal.html#ai-analysis">Open AI analysis ${icon('arrow', 18)}</a></div><div class="intelligence-detail"><div class="intelligence-row"><span>Local technical analysis</span><p>Deterministic EMA, VWAP, volume, and range observations from your actual chart.</p></div><div class="intelligence-row"><span>FreeLLMAPI, optional</span><p>Route requests through your local gateway with model discovery, explicit selection, and clear response metadata.</p></div><div class="intelligence-row"><span>Built for inspection</span><p>Market context goes in. Structured analysis comes out. No fabricated live data or hidden model claims.</p></div></div></section>

      <section class="home-section container thinkers-section"><h2>Your market.<br>Your edge.</h2><div class="thinkers-grid"><article><h3>Watch the whole field.</h3><p>Move between watchlist symbols without losing your charting workspace.</p></article><article><h3>Change your perspective.</h3><p>Shift between one-minute detail and hourly structure.</p></article><article><h3>Replay the setup.</h3><p>Step through actual historical candles, one decision at a time.</p></article></div></section>

      <section class="home-final container"><h2>The next move<br>starts here.</h2><a class="button" href="/terminal.html">Launch StocksAI ${icon('arrow', 18)}</a></section>
    </main>
    <footer class="home-footer container"><a class="brand" href="/">${brandMark()}<span>stocks<span>AI</span></span></a><p>Market analysis for thoughtful decisions. Not financial advice.</p><a class="text-link" href="/terminal.html">Enter terminal ${icon('arrow', 16)}</a></footer>
  `;
}
