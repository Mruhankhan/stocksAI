import { brandMark, icon } from '#components/icons.js';

export const TABS = [
  { key: 'strategy', label: 'Strategy', hint: 'Build rules, risk and costs' },
  { key: 'explorer', label: 'Explorer', hint: 'Explore historical price action' },
  { key: 'backtest', label: 'Backtest', hint: 'Run and review trades' },
  { key: 'replay', label: 'Replay', hint: 'Trade the past candle by candle' },
  { key: 'analytics', label: 'Analytics', hint: 'Performance statistics' },
  { key: 'risk', label: 'Risk', hint: 'Drawdowns, tails and correlation' },
  { key: 'optimize', label: 'Optimize', hint: 'Parameter search with validation' },
  { key: 'paper', label: 'Paper trading', hint: 'Virtual account on the delayed feed' },
];

const INTERVAL_OPTIONS = [
  ['1m', '1 minute'], ['5m', '5 minutes'], ['15m', '15 minutes'], ['30m', '30 minutes'], ['1h', '1 hour'], ['4h', '4 hours'],
  ['1D', 'Daily'], ['1W', 'Weekly'], ['1M', 'Monthly'],
];

export function renderBacktestTerminal() {
  return `
  <div class="terminal-app bt-app">
    <header class="app-bar bt-header">
      <a class="brand bt-brand" href="/" aria-label="StocksAI home">${brandMark()}</a>
      <form class="bt-symbol-form" id="bt-symbol-form" data-tour="bt-symbol-form" autocomplete="off" role="search">
        <label class="visually-hidden" for="bt-symbol">Ticker</label>
        ${icon('search', 13)}
        <input id="bt-symbol" list="bt-symbol-options" spellcheck="false" maxlength="12" placeholder="Symbol">
        <datalist id="bt-symbol-options"></datalist>
      </form>
      <div class="bt-quote" aria-live="polite">
        <strong class="bt-ticker" id="bt-ticker">—</strong>
        <span class="bt-exchange" id="bt-exchange">—</span>
        <span class="bt-price" id="bt-price">—</span>
        <span class="bt-price-note" id="bt-price-note"></span>
      </div>
      <div class="bt-context">
        <label class="bt-interval"><span class="visually-hidden">Timeframe</span>
          <select id="bt-interval">${INTERVAL_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select>
        </label>
        <div class="bt-coverage" id="bt-coverage" title="Data actually loaded for this symbol and timeframe">—</div>
        <span id="data-provider" class="data-provider" title="Source of the candles used for research">Connecting</span>
      </div>
      <span id="market-state" class="market-state bt-session" title="US equity session, New York time">—</span>
      <div class="bt-header-actions">
        <span class="bt-run-status" id="bt-run-status" data-state="idle" role="status">Not run</span>
        <button class="bt-button" id="bt-save" type="button" title="Save strategy">${icon('check', 14)}<span>Save</span></button>
        <button class="bt-button bt-primary" id="bt-run" data-tour="bt-run" type="button" title="Run backtest (Ctrl+Enter)">${icon('play', 13)}<span>Run backtest</span></button>
        <button class="bt-button" id="bt-open-paper" type="button" title="Open the paper account">${icon('portfolio', 14)}<span>Paper</span></button>
      </div>
    </header>

    <nav class="bt-tabs" id="bt-tabs" data-tour="bt-tabs" role="tablist" aria-label="Backtesting workspaces">
      ${TABS.map((tab, index) => `<button role="tab" type="button" id="tab-${tab.key}" data-tab="${tab.key}" aria-controls="panel-${tab.key}" aria-selected="${index === 0}" aria-keyshortcuts="Alt+${index + 1}" tabindex="${index === 0 ? 0 : -1}" title="${tab.hint} (Alt+${index + 1})"><kbd aria-hidden="true">${index + 1}</kbd>${tab.label}</button>`).join('')}
    </nav>

    <div class="bt-body">
      <aside class="bt-rail" id="bt-rail" aria-label="Active strategy">
        <details class="bt-rail-details" id="bt-rail-details" open>
          <summary><span class="bt-rail-kicker">Active strategy</span><span class="bt-rail-name" id="bt-rail-name">Strategy</span></summary>
          <div id="bt-rail-body"></div>
        </details>
      </aside>
      <main class="bt-main" id="price-chart">
        ${TABS.map((tab, index) => `<section class="bt-panel" role="tabpanel" id="panel-${tab.key}" aria-labelledby="tab-${tab.key}" ${index === 0 ? '' : 'hidden'}></section>`).join('')}
      </main>
    </div>
    <div class="bt-toast" id="bt-toast" role="status" aria-live="polite" hidden></div>
    <dialog class="bt-dialog" id="bt-dialog"><form method="dialog"><p id="bt-dialog-text"></p><div class="bt-dialog-actions"><button value="cancel" class="bt-button">Cancel</button><button value="ok" class="bt-button bt-danger" id="bt-dialog-ok">Confirm</button></div></form></dialog>
  </div>`;
}
