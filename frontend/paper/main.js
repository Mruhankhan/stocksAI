import '#styles/terminal.css';
import '#app/shell/shell.css';
import '../backtesting/backtest.css';
import '../backtesting/laboratory.css';
import './workspace.css';
import { mountShell } from '#app/shell/shell.js';
import { toast, confirmDialog, feedbackMarkup } from '#components/workspace-feedback.js';
import { mountPaper } from './account-view.js';
import { loadDraft } from '../backtesting/store.js';

document.querySelector('#app').innerHTML = `
  <div class="terminal-app bt-app">
    <main class="bt-main" id="paper-workspace" aria-label="Paper trading">
      <section class="bt-panel" id="panel-paper"></section>
    </main>
    ${feedbackMarkup}
  </div>`;
mountShell({workspace:'paper'});
const symbol = new URLSearchParams(location.search).get('symbol')?.trim().toUpperCase() || loadDraft()?.symbol;
mountPaper(document.querySelector('#panel-paper'), {
  symbol: /^[A-Z0-9.^=-]{1,12}$/.test(symbol || '') ? symbol : 'AAPL',
  toast, confirm:confirmDialog
});
