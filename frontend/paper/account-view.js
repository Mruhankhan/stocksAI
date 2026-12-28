// Paper trading: a resettable virtual account that simulates orders against
// the delayed quote feed. Nothing here talks to a broker — orders, fills and
// balances exist only in this browser (localStorage).
import { LineChart } from '#components/charts/LineChart.js';
import { applyQuote, cancel, closePosition, createAccount, DEFAULT_BALANCE, loadAccount, marketIsOpen, recordEquity, saveAccount, submitOrder, summary, watchedSymbols } from '#lib/quant/paper.js';
import { ORDER_TYPES, unrealized } from '#lib/quant/simbook.js';
import { loadQuote } from '../backtesting/history-data.js';
import { $, escapeHtml, formatDateTime, metricList, money, pct, price, section, table } from '../backtesting/ui.js';

const POLL_MS = 15000;
const toneOf = value => (value >= 0 ? 'positive' : 'negative');

export function mountPaper(panel, app) {
  let account = loadAccount();
  let side = 'buy';
  let timer = null;
  let quoteError = null;

  panel.innerHTML = `<div class="bt-paper">
    <p class="bt-mode" data-mode="paper" role="note"><b>Paper trading</b><span>Simulated account on delayed quotes. Orders are never sent to a broker. Fills include modelled slippage and spread. Outside regular hours (09:30 to 16:00 New York, Monday to Friday; holidays are not detected) orders wait for the session unless you allow otherwise.</span></p>
    <div id="pp-summary"></div>
    <div class="bt-grid-2-1">
      <div class="bt-stack">
        <div class="bt-chart-card"><header class="bt-section-head"><h2>Account equity</h2><span class="bt-section-note" id="pp-feed"></span></header><div class="bt-chart-holder bt-chart-small"><canvas id="pp-equity" aria-label="Paper account equity history"></canvas></div></div>
        <div id="pp-positions"></div>
        <div id="pp-orders"></div>
        <div id="pp-fills"></div>
      </div>
      <div class="bt-stack">
        ${section('Order ticket', `<form class="bt-ticket" id="pp-ticket" data-tour="pp-ticket" autocomplete="off">
          <label>Symbol<input name="symbol" required maxlength="12" spellcheck="false" value=""></label>
          <div class="bt-segmented bt-side" role="group" aria-label="Side"><button type="button" data-side="buy" aria-pressed="true">Buy</button><button type="button" data-side="sell" aria-pressed="false">Sell / short</button></div>
          <label>Type<select name="type">${ORDER_TYPES.map(type => `<option value="${type}">${type}</option>`).join('')}</select></label>
          <label>Quantity<input name="qty" type="number" min="0" step="any" required inputmode="decimal"></label>
          <label data-for="limit" hidden>Limit price<input name="limitPrice" type="number" min="0" step="any" inputmode="decimal"></label>
          <label data-for="stop" hidden>Stop price<input name="stopPrice" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>Stop-loss<input name="stopLoss" type="number" min="0" step="any" inputmode="decimal" placeholder="optional"></label>
          <label>Take-profit<input name="takeProfit" type="number" min="0" step="any" inputmode="decimal" placeholder="optional"></label>
          <p id="pp-budget" role="alert" hidden></p>
          <p class="bt-note" id="pp-ticket-note"></p>
          <button class="bt-button bt-primary" type="submit">Submit simulated order</button>
        </form>`)}
        ${section('Account settings', `
          <label class="bt-check"><input type="checkbox" id="pp-outside"> Allow fills outside regular hours (at the last delayed price)</label>
          <form class="bt-inline-form" id="pp-reset"><label class="bt-inline-field">Starting balance<input type="number" id="pp-balance" min="1000" step="1000" value="${DEFAULT_BALANCE}"></label><button class="bt-button bt-danger" type="submit">Reset account</button></form>
          <p class="bt-note">Stored in this browser only (key <code>stocksai.paper.v1</code>). Clearing site data deletes it.</p>`)}
      </div>
    </div>
  </div>`;
  const equityChart = new LineChart($('#pp-equity', panel));

  function persist() { recordEquity(account); saveAccount(account); }

  function render() {
    const s = summary(account);
    const open = marketIsOpen();
    $('#pp-summary', panel).innerHTML = metricList([
      { label: 'Equity', value: money(s.equity, 2) },
      { label: 'Total return', value: pct(s.totalReturn), tone: toneOf(s.totalReturn) },
      { label: 'Cash', value: money(s.cash, 2) },
      { label: 'Buying power', value: money(s.buyingPower, 2) },
      { label: 'Gross exposure', value: money(s.grossExposure, 2) },
      { label: 'Unrealised P&L', value: money(s.unrealized, 2), tone: toneOf(s.unrealized) },
      { label: 'Realised P&L', value: money(s.realized, 2), tone: toneOf(s.realized) },
      { label: 'Session', value: open ? 'Regular session' : 'Market closed' },
    ], 'bt-headline');
    const quotes = Object.values(account.quotes);
    $('#pp-feed', panel).textContent = quoteError ? `Quotes unavailable: ${quoteError}` : quotes.length ? `Marked with ${[...new Set(quotes.map(quote => `${quote.freshness} ${quote.provider || ''}`.trim()))].join(', ')} quotes` : 'No quotes yet';
    equityChart.setData([{ label: 'Equity', color: '#D6A64A', fill: true, points: account.history.map(point => ({ time: point.time, value: point.equity })) }], { currency: true });
    $('#pp-outside', panel).checked = account.settings.allowOutsideHours;

    const positions = Object.entries(account.book.positions);
    $('#pp-positions', panel).innerHTML = section('Positions', table(['Symbol', 'Side', 'Qty', 'Avg price', 'Last', 'Market value', 'Unrealised', 'SL / TP', ''], positions.map(([symbol, position]) => {
      const quote = account.quotes[symbol];
      const last = quote?.price ?? position.lastPrice ?? position.avgPrice;
      const pnl = unrealized(account.book, symbol, last);
      return `<tr><td><b>${escapeHtml(symbol)}</b></td><td class="${position.qty > 0 ? 'positive' : 'negative'}">${position.qty > 0 ? 'Long' : 'Short'}</td><td class="num">${+Math.abs(position.qty).toFixed(4)}</td>
        <td class="num">${price(position.avgPrice)}</td><td class="num" title="${quote ? `${escapeHtml(quote.freshness)} quote, ${formatDateTime(quote.time)}` : 'No quote yet'}">${price(last)}</td>
        <td class="num">${money(position.qty * last, 2)}</td><td class="num ${toneOf(pnl)}">${money(pnl, 2)} <span class="bt-note">${pct(pnl / Math.abs(position.qty * position.avgPrice))}</span></td>
        <td class="num">${position.stopLoss ? price(position.stopLoss) : '—'} / ${position.takeProfit ? price(position.takeProfit) : '—'}</td>
        <td><button class="bt-link" type="button" data-close="${escapeHtml(symbol)}">Close</button></td></tr>`;
    }), { empty: 'No open positions.' }));

    const working = account.book.orders.filter(order => order.status === 'working');
    $('#pp-orders', panel).innerHTML = section('Working orders', table(['#', 'Symbol', 'Side', 'Type', 'Qty', 'Limit', 'Stop', 'Placed', ''], working.map(order => `
      <tr><td>${order.id}</td><td>${escapeHtml(order.symbol)}</td><td class="${order.side === 'buy' ? 'positive' : 'negative'}">${order.side}</td><td>${order.type}</td><td class="num">${+order.qty.toFixed(4)}</td>
      <td class="num">${order.limitPrice ? price(order.limitPrice) : '—'}</td><td class="num">${order.stopPrice ? price(order.stopPrice) : '—'}</td><td>${order.createdAt ? formatDateTime(order.createdAt) : ''}</td>
      <td><button class="bt-link" type="button" data-cancel="${order.id}">Cancel</button></td></tr>`), { empty: open || account.settings.allowOutsideHours ? 'No working orders.' : 'No working orders. Market orders placed now wait for the regular session.' }));

    const history = [...account.book.orders].filter(order => order.status !== 'working').reverse().slice(0, 40);
    $('#pp-fills', panel).innerHTML = section('Order history', table(['#', 'Symbol', 'Side', 'Type', 'Qty', 'Status', 'Fill', 'Time'], history.map(order => {
      const fill = account.book.fills.find(item => item.orderId === order.id);
      return `<tr><td>${order.id}</td><td>${escapeHtml(order.symbol)}</td><td>${order.side}</td><td>${order.type}</td><td class="num">${+order.qty.toFixed(4)}</td>
      <td>${escapeHtml(order.status)}${order.rejectReason ? ` <span class="bt-note">${escapeHtml(order.rejectReason)}</span>` : ''}${fill?.session && fill.session !== 'regular' ? ' <span class="bt-note">outside hours</span>' : ''}</td>
      <td class="num">${order.fillPrice ? price(order.fillPrice) : '—'}</td><td>${order.closedAt ? formatDateTime(order.closedAt) : ''}</td></tr>`;
    }), { empty: 'Filled, cancelled and rejected orders appear here.' }))
      + (account.book.trades.length ? section('Closed trades', table(['Symbol', 'Side', 'Qty', 'Entry', 'Exit', 'P&L', 'Closed'], [...account.book.trades].reverse().slice(0, 40).map(trade => `
      <tr><td>${escapeHtml(trade.symbol)}</td><td>${trade.side}</td><td class="num">${+trade.qty.toFixed(4)}</td><td class="num">${price(trade.entryPrice)}</td><td class="num">${price(trade.exitPrice)}</td><td class="num ${toneOf(trade.pnl)}">${money(trade.pnl, 2)}</td><td>${trade.closedAt ? formatDateTime(trade.closedAt) : ''}</td></tr>`))) : '');
    updateTicketNote();
  }

  function checkBudget(data,symbol) {
    const warning=$('#pp-budget',panel);
    const unit=['limit','stop-limit'].includes(data.type)?Number(data.limitPrice):
      data.type==='stop'?Math.max(Number(data.stopPrice),account.quotes[symbol]?.price||0):account.quotes[symbol]?.price;
    const held=account.book.positions[symbol]?.qty || 0;
    const cost=Math.max(0,Number(data.qty)+Math.min(0,held))*unit;
    const available=summary(account).buyingPower;
    const over=side==='buy' && cost>available+1e-8;
    warning.hidden=!over;
    warning.textContent=over?'Estimated cost '+money(cost,2)+' exceeds buying power of '+money(available,2)+'. Reduce quantity.':'';
    $('#pp-ticket',panel).qty.setAttribute('aria-invalid',String(over));
    return !over;
  }

  function updateTicketNote() {
    const form = $('#pp-ticket', panel);
    const type = form.type.value;
    form.querySelector('[data-for="limit"]').hidden = !['limit', 'stop-limit'].includes(type);
    form.querySelector('[data-for="stop"]').hidden = !['stop', 'stop-limit'].includes(type);
    const symbol = form.symbol.value.trim().toUpperCase();
    checkBudget(Object.fromEntries(new FormData(form)),symbol);
    const quote = account.quotes[symbol];
    const qty = Number(form.qty.value);
    const open = marketIsOpen();
    $('#pp-ticket-note', panel).textContent = quote
      ? `${symbol} ${price(quote.price)} (${quote.freshness}, ${formatDateTime(quote.time)}).${qty > 0 ? ` ≈ ${money(qty * quote.price)} notional.` : ''} ${open ? 'Fills on the next quote update.' : account.settings.allowOutsideHours ? 'Market closed: fills at the last delayed price.' : 'Market closed: the order waits for the regular session.'}`
      : `${symbol ? `No quote for ${symbol} yet; it is fetched when you submit.` : ''}`;
  }

  async function refreshQuotes(extra = []) {
    const symbols = [...new Set([...watchedSymbols(account), ...extra])].slice(0, 12);
    if (!symbols.length) { render(); return; }
    const fills = [];
    quoteError = null;
    await Promise.all(symbols.map(async symbol => {
      try {
        const { summary: quote, meta } = await loadQuote(symbol);
        if (!(quote?.current_price > 0)) return;
        const time = quote.regular_market_time ? Math.floor(Date.parse(quote.regular_market_time) / 1000) : Math.floor(Date.now() / 1000);
        fills.push(...applyQuote(account, symbol, { price: quote.current_price, time, provider: meta.provider, freshness: meta.freshness || (quote.delayed ? 'delayed' : 'unknown') }));
      } catch (error) {
        quoteError = error.message;
      }
    }));
    persist();
    render();
    for (const fill of fills) app.toast(`Simulated fill: ${fill.side} ${+fill.qty.toFixed(4)} ${fill.symbol} @ ${price(fill.price)}${fill.session && fill.session !== 'regular' ? ' (outside regular hours)' : ''}.`);
  }

  function startPolling() { stopPolling(); timer = setInterval(() => { if (!document.hidden) refreshQuotes(); }, POLL_MS); }
  function stopPolling() { clearInterval(timer); timer = null; }

  panel.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    if (form.id === 'pp-ticket') {
      const data = Object.fromEntries(new FormData(form));
      const symbol = data.symbol.trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
      if (!account.quotes[symbol]) await refreshQuotes([symbol]);
      if (!account.quotes[symbol]) { app.toast(`No quote available for ${symbol}; the order was not placed.`, 'error'); return; }
      if(!checkBudget(data,symbol)) return;
      const result = submitOrder(account, { ...data, symbol, side });
      if (result.error) { app.toast(result.error, 'error'); return; }
      persist();
      app.toast(`Simulated order #${result.order.id} placed.`);
      form.qty.value = '';
      await refreshQuotes([symbol]);
    }
    if (form.id === 'pp-reset') {
      const balance = Number($('#pp-balance', panel).value) || DEFAULT_BALANCE;
      if (!(await app.confirm(`Reset the paper account to ${money(balance)}? All positions, orders and history will be deleted.`, 'Reset account'))) return;
      account = createAccount(balance, { allowOutsideHours: account.settings.allowOutsideHours });
      persist();
      render();
      app.toast('Paper account reset.');
    }
  });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.side) {
      side = button.dataset.side;
      updateTicketNote();
      button.parentElement.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    }
    if (button.dataset.cancel) { cancel(account, Number(button.dataset.cancel)); persist(); render(); }
    if (button.dataset.close) {
      const symbol = button.dataset.close;
      if (!(await app.confirm(`Close the simulated ${symbol} position at market?`, 'Close position'))) return;
      const result = closePosition(account, symbol);
      if (result.error) app.toast(result.error, 'error'); else { persist(); await refreshQuotes([symbol]); }
    }
  });
  panel.addEventListener('change', event => {
    if (event.target.id === 'pp-outside') { account.settings.allowOutsideHours = event.target.checked; persist(); refreshQuotes(); }
    if (event.target.name === 'type' || event.target.name === 'symbol') updateTicketNote();
  });
  panel.addEventListener('input', event => { if (event.target.closest('#pp-ticket')) updateTicketNote(); });
  // Another tab may trade the same account.
  window.addEventListener('storage', event => { if (event.key === 'stocksai.paper.v1') { account = loadAccount(); render(); } });

  const ticket = $('#pp-ticket', panel);
  ticket.symbol.value = app.symbol;
  function resume(){
    refreshQuotes([ticket.symbol.value.trim().toUpperCase()]);
    startPolling();
    requestAnimationFrame(() => equityChart.render());
  }
  window.addEventListener('pagehide', stopPolling);
  window.addEventListener('pageshow', event => { if(event.persisted) resume(); });
  render();
  resume();
  return { get account() { return account; } };
}
