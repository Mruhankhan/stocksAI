// Historical replay: trade the past one candle at a time. The chart only ever
// receives ReplaySession.visible(), so candles after the cursor are never
// drawn, scaled against or fed into indicators.
import { ResearchChart, OVERLAY_COLORS } from '../chart.js';
import { LineChart } from '#components/charts/LineChart.js';
import { ReplaySession } from '#lib/quant/replay.js';
import { operandLabel, operandSeries, strategyOverlays } from '#lib/quant/strategy.js';
import { ORDER_TYPES } from '#lib/quant/simbook.js';
import * as store from '../store.js';
import { icon } from '#components/icons.js';
import { $, dateOf, emptyState, escapeHtml, isoDate, metricList, money, pct, price, section, table } from '../ui.js';

const SPEEDS = [1, 2, 5, 10, 25];
const toneOf = value => (value >= 0 ? 'positive' : 'negative');

export function mountReplay(panel, app) {
  panel.innerHTML = `
  <div class="bt-replay">
    <div id="rp-setup"></div>
    <div id="rp-live" hidden>
      <p class="bt-mode" data-mode="replay" role="note"><b>Historical replay</b><span>Past candles, revealed one at a time. Candles after the cursor stay hidden. Orders are simulated here and never sent to a broker.</span></p>
      <div class="bt-replay-bar" role="toolbar" aria-label="Replay controls">
        <button class="bt-icon-button" type="button" data-act="restart" title="Restart from the start date" aria-label="Restart">${icon('refresh', 16)}</button>
        <button class="bt-icon-button" type="button" data-act="back" title="Step back (only over candles without orders)" aria-label="Step back">${icon('chevronLeft', 16)}</button>
        <button class="bt-icon-button bt-play" type="button" data-act="play" title="Play / pause (space)" aria-label="Play">${icon('play', 16)}</button>
        <button class="bt-icon-button" type="button" data-act="step" title="Next candle (→)" aria-label="Next candle">${icon('chevronRight', 16)}</button>
        <button class="bt-icon-button" type="button" data-act="skip" title="Forward 10 candles" aria-label="Forward 10 candles">${icon('forward', 16)}</button>
        <label class="bt-inline-field">Speed<select id="rp-speed">${SPEEDS.map(speed => `<option value="${speed}">${speed} bar/s</option>`).join('')}</select></label>
        <form class="bt-inline-form" id="rp-jump"><label class="bt-inline-field">Jump forward to<input type="date" id="rp-jump-date" required></label><button class="bt-button" type="submit">Go</button></form>
        <label class="bt-check"><input type="checkbox" id="rp-pause-fill" checked> Pause on fills</label>
        <span class="bt-replay-pos" id="rp-pos" aria-live="polite"></span>
        <span class="bt-spacer"></span>
        <button class="bt-button" type="button" data-act="save">Save session</button>
        <button class="bt-button" type="button" data-act="end">End replay</button>
      </div>
      <div class="bt-grid-replay">
        <div class="bt-chart-card">
          <div class="bt-data-window" id="rp-window"></div>
          <div class="bt-chart-holder bt-chart-main"><canvas id="rp-chart" tabindex="0" aria-label="Replay chart; only candles up to the cursor are shown"></canvas></div>
          <div class="bt-chart-holder bt-chart-tiny"><canvas id="rp-equity" aria-label="Replay account equity"></canvas></div>
        </div>
        <div class="bt-stack">
          <div id="rp-account"></div>
          ${section('Order ticket', `<form class="bt-ticket" id="rp-ticket">
            <div class="bt-segmented bt-side" role="group" aria-label="Side"><button type="button" data-side="buy" aria-pressed="true">Buy</button><button type="button" data-side="sell" aria-pressed="false">Sell / short</button></div>
            <label>Type<select name="type">${ORDER_TYPES.map(type => `<option value="${type}">${type}</option>`).join('')}</select></label>
            <label>Quantity<input name="qty" type="number" min="0" step="any" required inputmode="decimal"></label>
            <label data-for="limit">Limit price<input name="limitPrice" type="number" min="0" step="any" inputmode="decimal"></label>
            <label data-for="stop">Stop price<input name="stopPrice" type="number" min="0" step="any" inputmode="decimal"></label>
            <label>Stop-loss<input name="stopLoss" type="number" min="0" step="any" inputmode="decimal" placeholder="optional"></label>
            <label>Take-profit<input name="takeProfit" type="number" min="0" step="any" inputmode="decimal" placeholder="optional"></label>
            <p class="bt-note" id="rp-ticket-note"></p>
            <button class="bt-button bt-primary" type="submit">Place order</button>
          </form>`, { note: 'Fills from the next candle' })}
        </div>
      </div>
      <div class="bt-grid-2">
        <div id="rp-orders"></div>
        <div id="rp-journal"></div>
      </div>
    </div>
    <div id="rp-saved"></div>
  </div>`;

  const chart = new ResearchChart($('#rp-chart', panel), $('#rp-window', panel));
  const equityChart = new LineChart($('#rp-equity', panel));
  let session = null;
  let timer = null;
  let side = 'buy';

  function candles() { return app.state.data?.candles || []; }

  function renderSetup() {
    const data = app.state.data;
    const el = $('#rp-setup', panel);
    $('#rp-live', panel).hidden = !session;
    if (session) { el.innerHTML = ''; return; }
    if (!data) { el.innerHTML = emptyState('No candles to replay', app.state.loading ? 'Loading history…' : 'Load a symbol with historical data first.'); return; }
    const list = data.candles;
    const defaultIndex = Math.max(1, Math.floor(list.length * 0.6));
    el.innerHTML = section('Start a replay', `
      <form class="bt-form-grid" id="rp-start" data-tour="rp-start">
        <label>Start date<input type="date" id="rp-start-date" min="${isoDate(list[1].time)}" max="${isoDate(list.at(-2).time)}" value="${isoDate(list[defaultIndex].time)}" required></label>
        <label>Starting cash<input type="number" id="rp-capital" min="1000" step="1000" value="${app.state.strategy.capital.initial}" required></label>
        <label class="bt-check"><input type="checkbox" id="rp-shorts" checked> Allow short selling</label>
        <button class="bt-button bt-primary" type="submit">${icon('replay', 14)} Start replay</button>
      </form>
      <p class="bt-note">${escapeHtml(app.state.strategy.symbol)} ${escapeHtml(app.state.strategy.interval)}: ${list.length.toLocaleString()} candles from ${escapeHtml(data.meta.provider)}. Candles after the start date stay hidden until you step to them. Orders placed on a candle fill from the next candle (market orders at its open), with ${app.state.strategy.costs.slippageBps} bps slippage and ${app.state.strategy.costs.spreadBps} bps spread from the active strategy's costs.</p>`);
  }

  function renderSaved() {
    const saved = store.listReplays();
    $('#rp-saved', panel).innerHTML = section('Saved replay sessions', table(['Market', 'Started', 'Position in replay', 'Equity', 'Saved', ''], saved.map(item => {
      const equity = item.equityCurve.at(-1)?.value;
      return `<tr><td>${escapeHtml(item.symbol)} ${escapeHtml(item.interval)}</td><td>${dateOf(item.startTime, item.interval.match(/m|h$/))}</td><td>${dateOf(item.cursorTime, item.interval.match(/m|h$/))}</td>
        <td class="num ${toneOf(equity - item.book.startingCash)}">${money(equity)}</td><td>${escapeHtml(new Date(item.savedAt).toLocaleString())}</td>
        <td class="bt-row-actions"><button class="bt-link" type="button" data-resume="${escapeHtml(item.id)}">Resume</button><button class="bt-link" type="button" data-delete-replay="${escapeHtml(item.id)}">Delete</button></td></tr>`;
    }), { empty: 'Saved sessions keep your orders, fills and position; candles are reloaded from the provider when you resume.' }));
  }

  function chartTrades(snapshot) {
    const trades = snapshot.trades.map((trade, index) => ({
      id: index + 1, side: trade.side, entryIndex: trade.openedIndex ?? snapshot.cursor, exitIndex: trade.closedIndex ?? snapshot.cursor,
      entryPrice: trade.entryPrice, exitPrice: trade.exitPrice, netPnl: trade.pnl,
    }));
    const position = snapshot.position;
    if (position) trades.push({ id: 0, side: position.qty > 0 ? 'long' : 'short', entryIndex: position.openedIndex ?? snapshot.cursor, exitIndex: snapshot.cursor, entryPrice: position.avgPrice, exitPrice: snapshot.price, netPnl: snapshot.unrealized, stopLevel: position.stopLoss, targetLevel: position.takeProfit });
    return trades;
  }

  function renderSession({ follow = true } = {}) {
    if (!session) return;
    const snapshot = session.snapshot();
    const visible = session.visible();
    const cache = new Map();
    chart.overlays = strategyOverlays(app.state.strategy)
      .filter(operand => !['rsi', 'macd', 'atr', 'volumeSma'].includes(operand.name))
      .map((operand, index) => ({ label: operandLabel(operand), values: operandSeries(visible, operand, cache), color: OVERLAY_COLORS[index % OVERLAY_COLORS.length] }));
    chart.trades = chartTrades(snapshot);
    const position = snapshot.position;
    chart.levels = [
      ...(position ? [{ price: position.avgPrice, color: '#9C8CF2', label: 'Avg' }] : []),
      ...(position?.stopLoss ? [{ price: position.stopLoss, color: '#E2584F', label: 'SL' }] : []),
      ...(position?.takeProfit ? [{ price: position.takeProfit, color: '#3DB27E', label: 'TP' }] : []),
      ...snapshot.orders.filter(order => order.status === 'working').flatMap(order => [order.limitPrice && { price: order.limitPrice, color: '#D6A03F', label: `#${order.id} limit` }, order.stopPrice && { price: order.stopPrice, color: '#D6A03F', label: `#${order.id} stop` }].filter(Boolean)),
    ];
    if (follow) chart.followLive = true;
    chart.setDaily(!app.intraday());
    chart.setData(visible);
    equityChart.setData([{ label: 'Equity', color: '#9C8CF2', fill: true, points: session.equityCurve }], { currency: true });
    const intraday = app.intraday();
    $('#rp-pos', panel).textContent = `${dateOf(snapshot.time, intraday)}, candle ${snapshot.cursor + 1} of ${snapshot.total}`;
    $('[data-act="back"]', panel).disabled = !session.canStepBack();
    $('[data-act="step"]', panel).disabled = session.atEnd;
    $('[data-act="skip"]', panel).disabled = session.atEnd;
    $('#rp-jump-date', panel).min = isoDate(snapshot.time + 86400);
    const totalReturn = snapshot.equity / snapshot.startingCash - 1;
    $('#rp-account', panel).innerHTML = section('Replay account', metricList([
      { label: 'Equity', value: money(snapshot.equity, 2) },
      { label: 'Return', value: pct(totalReturn), tone: toneOf(totalReturn) },
      { label: 'Cash', value: money(snapshot.cash, 2) },
      { label: 'Last price', value: price(snapshot.price) },
      { label: 'Position', value: position ? `${position.qty > 0 ? 'Long' : 'Short'} ${Math.abs(position.qty).toFixed(Math.abs(position.qty) < 10 ? 3 : 0)} @ ${price(position.avgPrice)}` : 'Flat' },
      { label: 'Unrealised', value: money(snapshot.unrealized, 2), tone: toneOf(snapshot.unrealized) },
      { label: 'Realised', value: money(snapshot.realized, 2), tone: toneOf(snapshot.realized) },
      { label: 'Closed trades', value: String(snapshot.trades.length) },
    ]) + (position ? `<form class="bt-inline-form" id="rp-bracket"><label class="bt-inline-field">SL<input name="stopLoss" type="number" step="any" min="0" value="${position.stopLoss ?? ''}"></label><label class="bt-inline-field">TP<input name="takeProfit" type="number" step="any" min="0" value="${position.takeProfit ?? ''}"></label><button class="bt-button" type="submit">Update bracket</button><button class="bt-button bt-danger" type="button" data-act="close">Close position</button></form>` : ''));
    const working = snapshot.orders.filter(order => order.status === 'working');
    $('#rp-orders', panel).innerHTML = section('Orders', table(['#', 'Side', 'Type', 'Qty', 'Limit', 'Stop', 'Status', ''], [...snapshot.orders].reverse().slice(0, 30).map(order => `
      <tr><td>${order.id}</td><td class="${order.side === 'buy' ? 'positive' : 'negative'}">${order.side}</td><td>${order.type}</td><td class="num">${+order.qty.toFixed(4)}</td>
      <td class="num">${order.limitPrice ? price(order.limitPrice) : '—'}</td><td class="num">${order.stopPrice ? price(order.stopPrice) : '—'}</td>
      <td>${escapeHtml(order.status)}${order.fillPrice ? ` @ ${price(order.fillPrice)}` : ''}${order.rejectReason ? ` <span class="bt-note">${escapeHtml(order.rejectReason)}</span>` : ''}</td>
      <td>${order.status === 'working' ? `<button class="bt-link" type="button" data-cancel="${order.id}">Cancel</button>` : ''}</td></tr>`), { empty: 'No orders yet. Use the ticket to trade the current candle.' }), { note: `${working.length} working` })
      + section('Closed trades', table(['Side', 'Qty', 'Entry', 'Exit', 'P&L', 'Reason'], [...snapshot.trades].reverse().map(trade => `
      <tr><td>${trade.side}</td><td class="num">${+trade.qty.toFixed(4)}</td><td class="num">${price(trade.entryPrice)}</td><td class="num">${price(trade.exitPrice)}</td><td class="num ${toneOf(trade.pnl)}">${money(trade.pnl, 2)}</td><td>${escapeHtml(trade.reason)}</td></tr>`), { empty: 'No closed trades yet.' }));
    $('#rp-journal', panel).innerHTML = section('Journal', `<ol class="bt-journal">${[...snapshot.events].reverse().slice(0, 80).map(event => `<li data-type="${event.type}"><time>${event.time ? dateOf(event.time, intraday) : ''}</time> ${escapeHtml(event.message)}</li>`).join('')}</ol>`);
    updateTicketNote();
  }

  function updateTicketNote() {
    const form = $('#rp-ticket', panel);
    if (!form || !session) return;
    const type = form.type.value;
    form.querySelector('[data-for="limit"]').hidden = !['limit', 'stop-limit'].includes(type);
    form.querySelector('[data-for="stop"]').hidden = !['stop', 'stop-limit'].includes(type);
    const qty = Number(form.qty.value);
    const estimate = qty > 0 ? qty * session.price : 0;
    $('#rp-ticket-note', panel).textContent = `Last close ${price(session.price)}. ${qty > 0 ? `≈ ${money(estimate)} notional. ` : ''}${type === 'market' ? 'Fills at the next candle\'s open.' : 'Works from the next candle until filled or cancelled.'}`;
  }

  function stop() { clearInterval(timer); timer = null; const button = $('[data-act="play"]', panel); button.innerHTML = icon('play', 16); button.setAttribute('aria-label', 'Play'); }
  function play() {
    if (!session || session.atEnd) return;
    const button = $('[data-act="play"]', panel);
    button.innerHTML = icon('pause', 16);
    button.setAttribute('aria-label', 'Pause');
    clearInterval(timer);
    timer = setInterval(() => {
      const fills = session.step();
      renderSession();
      if (session.atEnd || (fills.length && $('#rp-pause-fill', panel).checked)) stop();
    }, 1000 / Number($('#rp-speed', panel).value));
  }

  function start(fromSaved = null) {
    const list = candles();
    try {
      if (fromSaved) session = ReplaySession.restore(fromSaved, list);
      else {
        const time = Date.parse(`${$('#rp-start-date', panel).value}T23:59:59Z`) / 1000;
        let index = list.findIndex(candle => candle.time > time) - 1;
        if (index < 0) index = list.length - 2;
        const s = app.state.strategy;
        session = new ReplaySession({ candles: list, symbol: s.symbol, interval: s.interval, startIndex: index, capital: Number($('#rp-capital', panel).value), costs: { ...s.costs }, allowShort: $('#rp-shorts', panel).checked });
      }
    } catch (error) { app.toast(error.message, 'error'); return; }
    $('#rp-ticket', panel).qty.value = '';
    renderSetup();
    renderSession();
  }

  panel.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (form.id === 'rp-start') start();
    if (form.id === 'rp-jump' && session) {
      const time = Date.parse(`${$('#rp-jump-date', panel).value}T00:00:00Z`) / 1000;
      if (time <= session.current.time) { app.toast('Replay only jumps forward; earlier decisions cannot be re-made.', 'warn'); return; }
      session.advanceToTime(time);
      renderSession();
    }
    if (form.id === 'rp-ticket' && session) {
      const data = Object.fromEntries(new FormData(form));
      const result = session.place({ ...data, side });
      if (result.error) app.toast(result.error, 'error');
      else { app.toast(`Order #${result.order.id} placed; it can fill from the next candle.`); form.reset(); }
      renderSession({ follow: false });
    }
    if (form.id === 'rp-bracket' && session) {
      const result = session.setBracket({ stopLoss: Number(form.stopLoss.value) || null, takeProfit: Number(form.takeProfit.value) || null });
      if (result.error) app.toast(result.error, 'error'); else app.toast('Bracket updated; it applies from the next candle.');
      renderSession({ follow: false });
    }
  });

  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.side) {
      side = button.dataset.side;
      button.parentElement.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      return;
    }
    if (button.dataset.cancel) { session?.cancel(Number(button.dataset.cancel)); renderSession({ follow: false }); return; }
    if (button.dataset.resume) {
      const saved = store.listReplays().find(item => item.id === button.dataset.resume);
      if (!saved) return;
      if (saved.symbol !== app.state.strategy.symbol || saved.interval !== app.state.strategy.interval) {
        app.toast(`Loading ${saved.symbol} ${saved.interval} to resume this session…`);
        app.setStrategy(strategy => ({ ...strategy, symbol: saved.symbol, interval: saved.interval }));
        const once = () => { start(saved); };
        pendingResume = once;
        return;
      }
      start(saved);
      return;
    }
    if (button.dataset.deleteReplay) {
      if (await app.confirm('Delete this saved replay session?', 'Delete')) { store.deleteReplay(button.dataset.deleteReplay); renderSaved(); }
      return;
    }
    const act = button.dataset.act;
    if (!act || !session) return;
    if (act === 'play') { if (timer) stop(); else play(); }
    if (act === 'step') { stop(); session.step(); renderSession(); }
    if (act === 'skip') { stop(); session.advanceTo(session.cursor + 10); renderSession(); }
    if (act === 'back') { stop(); if (!session.stepBack()) app.toast('You can only step back over candles where nothing was traded.', 'warn'); renderSession(); }
    if (act === 'close') { const result = session.closePosition(); if (result.error) app.toast(result.error, 'error'); renderSession({ follow: false }); }
    if (act === 'save') { store.saveReplay(session.serialize()); renderSaved(); app.toast('Replay session saved in this browser.'); }
    if (act === 'restart') {
      if (session.book.orders.length && !(await app.confirm('Restart this replay? Orders and fills in this session will be discarded unless you saved it.', 'Restart'))) return;
      stop();
      const s = session;
      session = new ReplaySession({ candles: candles(), symbol: s.symbol, interval: s.interval, startIndex: s.startIndex, capital: s.book.startingCash, costs: s.book.costs, allowShort: s.book.allowShort });
      renderSession();
    }
    if (act === 'end') {
      if (session.book.orders.length && !(await app.confirm('End this replay? Unsaved progress will be lost.', 'End replay'))) return;
      stop();
      session = null;
      renderSetup();
    }
  });
  panel.addEventListener('change', event => {
    if (event.target.id === 'rp-speed' && timer) play();
    if (event.target.name === 'type') updateTicketNote();
  });
  panel.addEventListener('input', event => { if (event.target.name === 'qty') updateTicketNote(); });
  panel.addEventListener('keydown', event => {
    if (!session || event.target.matches('input, select, textarea')) return;
    if (event.key === 'ArrowRight' && event.shiftKey) { event.preventDefault(); $('[data-act="step"]', panel).click(); }
    if (event.key === ' ' && event.target === chart.canvas) { event.preventDefault(); $('[data-act="play"]', panel).click(); }
  });

  let pendingResume = null;
  app.on('data', () => {
    stop();
    if (pendingResume && app.state.data) { const resume = pendingResume; pendingResume = null; session = null; resume(); return; }
    if (session && (session.symbol !== app.state.strategy.symbol || session.interval !== app.state.strategy.interval)) session = null;
    renderSetup();
  });
  app.on('loading', renderSetup);
  app.on('show', key => {
    if (key !== 'replay') { stop(); return; }
    renderSaved();
    requestAnimationFrame(() => { chart.render(); equityChart.render(); });
  });
  renderSetup();
  renderSaved();
  return { chart, get session() { return session; } };
}
