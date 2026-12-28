// Paper trading: a resettable virtual account that simulates orders against
// the delayed quote feed. Nothing here talks to a broker — orders, fills and
// balances exist only in this browser (localStorage).
import { PaperEquity } from './equity-chart.js';
import { mountPaperLayout } from './panel-layout.js';
import { icon } from '#components/icons.js';
import { applyQuote, cancel, closePosition, createAccount, DEFAULT_BALANCE, loadAccount, marketIsOpen, recordEquity, saveAccount, submitOrder, summary, watchedSymbols } from '#lib/quant/paper.js';
import { ORDER_TYPES, unrealized } from '#lib/quant/simbook.js';
import { loadQuote } from '../backtesting/history-data.js';
import { $, escapeHtml, formatDateTime, metricList, money, pct, price, section, table } from '../backtesting/ui.js';

const POLL_MS = 15000;
const toneOf = value => (value > 0 ? 'positive' : value < 0 ? 'negative' : '');

export function mountPaper(panel, app) {
  let account = loadAccount();
  let side = 'buy';
  let timer = null;
  let quoteError = null;

  panel.innerHTML = `
    <header class="pp-title"><h1>${icon('paper',17)}Paper trading</h1>
      <span class="pp-tag">Simulation</span>
      <span id="pp-feed"></span>
    </header>
    <div id="pp-summary"></div>
    <div class="pp-workspace">
      <div class="pp-reports">
        <section class="pp-pane pp-chart">
          <header class="pp-chart-head"><h2>${icon('area',16)}Account equity</h2>
            <div class="pp-periods" role="group" aria-label="Equity range">
              ${[[1,'1D'],[7,'1W'],[30,'1M'],[90,'3M'],[365,'1Y'],[0,'All']].map(([days,label])=>
                `<button type="button" aria-pressed="${days===0}" data-days="${days}">${label}</button>`).join('')}
            </div>
          </header>
          <div class="pp-plot"><canvas id="pp-equity" aria-label="Account equity history"></canvas></div>
        </section>
        <div class="pp-pane pp-ledger" id="pp-positions"></div>
        <div class="pp-pane pp-ledger" id="pp-orders"></div>
        <div class="pp-pane pp-ledger" id="pp-fills"></div>
      </div>
      <div class="pp-controls">
        <div class="pp-pane pp-entry">
        ${section('Order ticket', `<form class="bt-ticket" id="pp-ticket" data-tour="pp-ticket" autocomplete="off">
          <label class="pp-symbol">Symbol<input name="symbol" required maxlength="12" spellcheck="false" value=""></label>
          <div class="bt-segmented bt-side" role="group" aria-label="Side"><button type="button" data-side="buy" aria-pressed="true">Buy</button><button type="button" data-side="sell" aria-pressed="false">Sell / short</button></div>
          <label>Type<select name="type">${ORDER_TYPES.map(type => `<option value="${type}">${type[0].toUpperCase()+type.slice(1)}</option>`).join('')}</select></label>
          <label>Quantity<input name="qty" type="number" min="0" step="any" required inputmode="decimal"></label>
          <label data-for="limit" hidden>Limit price<input name="limitPrice" type="number" min="0" step="any" inputmode="decimal"></label>
          <label data-for="stop" hidden>Stop price<input name="stopPrice" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>Stop-loss<input name="stopLoss" type="number" min="0" step="any" inputmode="decimal" placeholder="Optional"></label>
          <label>Take-profit<input name="takeProfit" type="number" min="0" step="any" inputmode="decimal" placeholder="Optional"></label>
          <div class="pp-preview">
            <div>Last quote <b id="pp-last"></b></div>
            <div>Estimated value <b id="pp-notional"></b></div>
            <div>Buying power <b id="pp-power"></b></div>
          </div>
          <p id="pp-budget" role="alert" hidden></p>
          <p class="bt-note" id="pp-ticket-note"></p>
          <button class="bt-button bt-primary" type="submit">Submit simulated order</button>
        </form>`)}
        </div>
        <div class="pp-pane pp-settings">
        ${section('Account settings', `
          <label class="bt-check"><input type="checkbox" id="pp-outside"> Allow fills outside regular hours</label>
          <form class="bt-inline-form" id="pp-reset"><label class="bt-inline-field">Starting balance (USD)<input type="number" id="pp-balance" min="1000" step="1000" value="${DEFAULT_BALANCE}"></label><button class="bt-button bt-danger" type="submit">Reset account</button></form>
          <details><summary>Simulation rules · Saved in this browser</summary>
            <p>No orders go to a broker. Fills model spread and slippage. Regular hours are weekdays 09:30–16:00 New York time, without holiday detection. Outside hours, eligible orders use the last delayed quote if enabled. Clearing site data erases this account.</p>
          </details>`)}
        </div>
      </div>
    </div>`;
  const balancePanels=mountPaperLayout($('.pp-workspace',panel));
  const equityChart = new PaperEquity(panel);
  for(const [selector,glyph] of [['.pp-entry','list'],['.pp-settings','sliders']]){
    $(selector+' h2',panel).insertAdjacentHTML('afterbegin',icon(glyph,15));
  }

  function persist() { recordEquity(account); saveAccount(account); }

  function render() {
    const s = summary(account);
    const open = marketIsOpen();
    $('#pp-summary', panel).innerHTML = metricList([
      { label: 'Equity', value: money(s.equity, 2) },
      { label: 'Total return', value: pct(s.totalReturn,s.totalReturn && Math.abs(s.totalReturn)<.00005?4:2), tone: toneOf(s.totalReturn) },
      { label: 'Cash', value: money(s.cash, 2) },
      { label: 'Buying power', value: money(s.buyingPower, 2) },
      { label: 'Gross exposure', value: money(s.grossExposure, 2) },
      { label: 'Unrealized P&L', value: money(s.unrealized, 2), tone: toneOf(s.unrealized) },
      { label: 'Realized P&L', value: money(s.realized, 2), tone: toneOf(s.realized) },
      { label: 'Session', value: open ? 'Open' : 'Closed', tone: open?'positive':'' },
    ], 'bt-headline');
    const quotes = Object.values(account.quotes);
    const feed=$('#pp-feed',panel);
    feed.textContent=quoteError ? 'Quote update failed' : quotes.length
      ? [...new Set(quotes.map(q=>[q.provider,q.freshness].filter(Boolean).join(' · ')))].join(' / ')
      : 'Waiting for quotes';
    feed.title=quoteError||feed.textContent;
    feed.classList.toggle('failed',!!quoteError);
    const scroll=[...panel.querySelectorAll('.pp-ledger')].map(el=>[el,el.scrollTop,el.querySelector('.bt-table-wrap')?.scrollLeft||0]);
    equityChart.setData([{label:'Equity',points:account.history.map(point=>({time:point.time,value:point.equity}))}],{currency:true});
    $('#pp-outside', panel).checked = account.settings.allowOutsideHours;

    const positions = Object.entries(account.book.positions);
    $('#pp-positions', panel).innerHTML = section('Positions', table(['Symbol', 'Side', 'Qty', 'Avg price', 'Last', 'Market value', 'Unrealized', 'SL / TP', ''], positions.map(([symbol, position]) => {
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
    const counts=[positions.length,working.length,history.length];
    balancePanels(counts);
    for(const [i,[el,top,left]] of scroll.entries()){
      const heading=el.querySelector('h2');
      heading.insertAdjacentHTML('afterbegin',icon(['portfolio','clock','replay'][i],15));
      const count=document.createElement('span');
      count.textContent=counts[i];
      heading.append(count);
      el.scrollTop=top;
      const wrap=el.querySelector('.bt-table-wrap');
      if(wrap) wrap.scrollLeft=left;
    }
    updateTicketNote();
  }

  function checkBudget(data,symbol) {
    const warning=$('#pp-budget',panel);
    const quote=account.quotes[symbol] ?? (preview?.symbol===symbol?preview:null);
    const unit=['limit','stop-limit'].includes(data.type)?Number(data.limitPrice):
      data.type==='stop'?Math.max(Number(data.stopPrice),quote?.price||0):quote?.price;
    const held=account.book.positions[symbol]?.qty || 0;
    const cost=Math.max(0,Number(data.qty)+Math.min(0,held))*unit;
    const available=summary(account).buyingPower;
    const notional=Number(data.qty)*(data.type==='stop'?Number(data.stopPrice):unit);
    $('#pp-notional',panel).textContent=notional>0 && Number.isFinite(notional)?money(notional,2):'—';
    $('#pp-power',panel).textContent=money(available,2);
    const over=side==='buy' && cost>available+1e-8;
    warning.hidden=!over;
    warning.textContent=over?'Estimated cost '+money(cost,2)+' exceeds buying power of '+money(available,2)+'. Reduce quantity.':'';
    $('#pp-ticket',panel).qty.setAttribute('aria-invalid',String(over));
    return !over;
  }

  let preview, previewTimer;
  async function previewSymbol(symbol){
    if(!symbol || account.quotes[symbol] || !/^[A-Z0-9.^=-]+$/.test(symbol)) return;
    try {
      const {summary:q,meta}=await loadQuote(symbol);
      if(ticket.symbol.value.trim().toUpperCase()!==symbol || !(q?.current_price>0)) return;
      // Preview only. Only the account's normal quote cycle may process fills.
      preview={symbol,price:q.current_price,time:Date.parse(q.regular_market_time)/1000,freshness:meta?.freshness||'delayed'};
      updateTicketNote();
    } catch { /* Submission still requests an account quote. */ }
  }

  function updateTicketNote() {
    const form = $('#pp-ticket', panel);
    const type = form.type.value;
    for(const kind of ['limit','stop']){
      const active=type===kind || type==='stop-limit';
      const input=form.elements[kind+'Price'];
      input.parentElement.hidden=!active;
      input.disabled=!active;
      input.required=active;
    }
    const symbol = form.symbol.value.trim().toUpperCase();
    checkBudget(Object.fromEntries(new FormData(form)),symbol);
    const quote = account.quotes[symbol] ?? (preview?.symbol===symbol?preview:null);
    $('#pp-last',panel).textContent=quote?money(quote.price,2):'—';
    const session=marketIsOpen()?'Eligible orders fill on quote updates.':
      account.settings.allowOutsideHours?'Outside hours · Last delayed quote applies.':'Orders wait for the regular session.';
    $('#pp-ticket-note',panel).textContent=quote
      ? [quote.freshness,Number.isFinite(quote.time)&&formatDateTime(quote.time),session].filter(Boolean).join(' · ')
      : symbol?'Quote requested on submission.':'Enter a symbol to preview the order.';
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
      if (result.error) {
        const warning=$('#pp-budget',panel);
        warning.textContent=result.error;
        warning.hidden=false;
        return;
      }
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
  panel.addEventListener('input', event => {
    if(!event.target.closest('#pp-ticket')) return;
    if(event.target.name==='symbol'){
      clearTimeout(previewTimer);
      const symbol=event.target.value.trim().toUpperCase();
      previewTimer=setTimeout(()=>previewSymbol(symbol),350);
    }
    updateTicketNote();
  });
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
