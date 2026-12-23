// Shared simulated order book with a single NET position per symbol.
// Used by both historical replay (bars) and paper trading (quotes). Nothing
// here can reach a broker: fills are computed locally from market prices.
//
// Order types: market, limit, stop, stop-limit; sides buy / sell.
// A buy against a short covers it first; any remainder opens a long (and vice
// versa). Shorts are cash-collateralised: gross exposure may not exceed
// equity (no leverage). Fees: commission bps + fixed per order; slippage bps
// and half the spread are charged on market and stop fills (limit fills
// execute at the limit or better and pay commission only).

export const ORDER_TYPES = ['market', 'limit', 'stop', 'stop-limit'];

const round = value => Math.round(value * 1e8) / 1e8;

export function emptyBook({ cash, costs = {}, allowShort = true } = {}) {
  return {
    cash,
    startingCash: cash,
    positions: {},
    orders: [],
    fills: [],
    trades: [],
    realized: 0,
    nextId: 1,
    costs: { commissionBps: 0, commissionPerOrder: 0, slippageBps: 2, spreadBps: 2, ...costs },
    allowShort,
  };
}

export function positionValue(book, prices) {
  let net = 0;
  let gross = 0;
  for (const [symbol, position] of Object.entries(book.positions)) {
    const price = prices[symbol] ?? position.lastPrice ?? position.avgPrice;
    net += position.qty * price;
    gross += Math.abs(position.qty) * price;
  }
  return { net, gross };
}

export function equityOf(book, prices) {
  return book.cash + positionValue(book, prices).net;
}

export function unrealized(book, symbol, price) {
  const position = book.positions[symbol];
  if (!position || !position.qty) return 0;
  return position.qty * (price - position.avgPrice);
}

/** Validate and queue an order. Returns { order } or { error }. */
export function placeOrder(book, input, context = {}) {
  const symbol = String(input.symbol || '').toUpperCase();
  const qty = Number(input.qty);
  const type = input.type || 'market';
  const side = input.side;
  if (!symbol) return { error: 'Choose a symbol.' };
  if (!['buy', 'sell'].includes(side)) return { error: 'Choose buy or sell.' };
  if (!ORDER_TYPES.includes(type)) return { error: 'Unknown order type.' };
  if (!(qty > 0) || !Number.isFinite(qty)) return { error: 'Quantity must be a positive number.' };
  const limitPrice = input.limitPrice === undefined || input.limitPrice === '' ? null : Number(input.limitPrice);
  const stopPrice = input.stopPrice === undefined || input.stopPrice === '' ? null : Number(input.stopPrice);
  if ((type === 'limit' || type === 'stop-limit') && !(limitPrice > 0)) return { error: 'Enter a positive limit price.' };
  if ((type === 'stop' || type === 'stop-limit') && !(stopPrice > 0)) return { error: 'Enter a positive stop price.' };
  const position = book.positions[symbol]?.qty || 0;
  if (side === 'sell' && !book.allowShort && qty > position + 1e-9) return { error: 'Short selling is disabled: you can only sell shares you hold.' };
  for (const key of ['stopLoss', 'takeProfit']) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== '' && !(Number(input[key]) > 0)) return { error: 'Stop-loss and take-profit must be positive prices.' };
  }
  const reference = context.price;
  if (reference > 0) {
    const stopLoss = Number(input.stopLoss) || null;
    const takeProfit = Number(input.takeProfit) || null;
    if (side === 'buy' && stopLoss && stopLoss >= reference) return { error: 'A buy\'s stop-loss must be below the current price.' };
    if (side === 'buy' && takeProfit && takeProfit <= reference) return { error: 'A buy\'s take-profit must be above the current price.' };
    if (side === 'sell' && stopLoss && stopLoss <= reference) return { error: 'A short\'s stop-loss must be above the current price.' };
    if (side === 'sell' && takeProfit && takeProfit >= reference) return { error: 'A short\'s take-profit must be below the current price.' };
  }
  const order = {
    id: book.nextId++,
    symbol,
    side,
    type,
    qty,
    limitPrice,
    stopPrice,
    stopLoss: Number(input.stopLoss) || null,
    takeProfit: Number(input.takeProfit) || null,
    status: 'working',
    triggered: false,
    createdAt: context.time ?? null,
    createdIndex: context.index ?? null,
    reason: input.reason || 'manual',
  };
  book.orders.push(order);
  return { order };
}

export function cancelOrder(book, id, context = {}) {
  const order = book.orders.find(item => item.id === id && item.status === 'working');
  if (!order) return false;
  order.status = 'cancelled';
  order.closedAt = context.time ?? null;
  order.closedIndex = context.index ?? null;
  return true;
}

/** Apply one fill to cash and the net position, recording realised P&L. */
function applyFill(book, order, rawPrice, fillPrice, context, prices) {
  const symbol = order.symbol;
  const signed = order.side === 'buy' ? order.qty : -order.qty;
  const position = book.positions[symbol] || { qty: 0, avgPrice: 0, openedAt: null, stopLoss: null, takeProfit: null };
  // Buying-power check: post-trade gross exposure must not exceed equity.
  const pricesAfter = { ...prices, [symbol]: fillPrice };
  const notional = order.qty * fillPrice;
  const commission = notional * book.costs.commissionBps / 10000 + book.costs.commissionPerOrder;
  const newQty = position.qty + signed;
  const otherGross = positionValue({ positions: Object.fromEntries(Object.entries(book.positions).filter(([key]) => key !== symbol)) }, pricesAfter).gross;
  const equityAfter = book.cash - signed * fillPrice - commission + positionValue({ positions: { ...book.positions, [symbol]: { ...position, qty: newQty } } }, pricesAfter).net;
  const grossAfter = otherGross + Math.abs(newQty) * fillPrice;
  if (Math.abs(newQty) > Math.abs(position.qty) + 1e-9 && grossAfter > equityAfter * (1 + 1e-9)) {
    order.status = 'rejected';
    order.rejectReason = 'Insufficient buying power (no leverage is simulated).';
    order.closedAt = context.time ?? null;
    order.closedIndex = context.index ?? null;
    return null;
  }
  let realizedPnl = 0;
  const reducing = position.qty !== 0 && Math.sign(signed) !== Math.sign(position.qty);
  if (reducing) {
    const closingQty = Math.min(Math.abs(signed), Math.abs(position.qty));
    realizedPnl = closingQty * (fillPrice - position.avgPrice) * Math.sign(position.qty);
    book.trades.push({
      symbol,
      side: position.qty > 0 ? 'long' : 'short',
      qty: closingQty,
      entryPrice: position.avgPrice,
      exitPrice: fillPrice,
      openedAt: position.openedAt,
      closedAt: context.time ?? null,
      openedIndex: position.openedIndex ?? null,
      closedIndex: context.index ?? null,
      pnl: realizedPnl - commission,
      reason: order.reason,
    });
  }
  book.cash = round(book.cash - signed * fillPrice - commission);
  book.realized = round(book.realized + realizedPnl - commission);
  if (Math.abs(newQty) < 1e-9) {
    delete book.positions[symbol];
  } else {
    const flipped = position.qty !== 0 && Math.sign(newQty) !== Math.sign(position.qty);
    const increasing = !reducing;
    const avgPrice = flipped || position.qty === 0 ? fillPrice
      : increasing ? (position.avgPrice * Math.abs(position.qty) + fillPrice * order.qty) / Math.abs(newQty) : position.avgPrice;
    const opening = flipped || position.qty === 0;
    book.positions[symbol] = {
      qty: newQty,
      avgPrice,
      openedAt: opening ? context.time ?? null : position.openedAt,
      openedIndex: opening ? context.index ?? null : position.openedIndex,
      stopLoss: opening || order.stopLoss ? order.stopLoss ?? null : position.stopLoss,
      takeProfit: opening || order.takeProfit ? order.takeProfit ?? null : position.takeProfit,
      lastPrice: fillPrice,
    };
  }
  const fill = { orderId: order.id, symbol, side: order.side, qty: order.qty, raw: rawPrice, price: fillPrice, commission, time: context.time ?? null, index: context.index ?? null, reason: order.reason };
  book.fills.push(fill);
  order.status = 'filled';
  order.fillPrice = fillPrice;
  order.closedAt = context.time ?? null;
  order.closedIndex = context.index ?? null;
  return fill;
}

const slip = (book, price, side) => price * (1 + (side === 'buy' ? 1 : -1) * ((book.costs.spreadBps || 0) / 2 + (book.costs.slippageBps || 0)) / 10000);

/**
 * Process working orders and protective exits for one symbol against a new
 * price observation. `bar` = { open, high, low, close } for replay; for live
 * quotes pass open = high = low = close = last price.
 */
export function processBar(book, symbol, bar, context = {}, prices = {}) {
  const fills = [];
  const marks = { ...prices, [symbol]: bar.close };
  // 1. Protective exits on a position held before this bar (gaps fill at the open).
  const held = book.positions[symbol];
  if (held && (context.index === undefined || held.openedIndex === null || held.openedIndex < context.index)) protect(book, symbol, bar, context, marks, fills, false);
  // 2. Working orders, oldest first. Orders placed on this same bar wait for the next one.
  for (const order of book.orders.filter(item => item.status === 'working' && item.symbol === symbol)) {
    if (context.index !== undefined && order.createdIndex !== null && order.createdIndex >= context.index) continue;
    let raw = null;
    let price = null;
    const buy = order.side === 'buy';
    if (order.type === 'market') { raw = bar.open; price = slip(book, raw, order.side); }
    if (order.type === 'stop' || order.type === 'stop-limit') {
      if (!order.triggered) {
        const hit = buy ? bar.high >= order.stopPrice : bar.low <= order.stopPrice;
        if (!hit) continue;
        order.triggered = true;
        if (order.type === 'stop') {
          raw = buy ? Math.max(bar.open, order.stopPrice) : Math.min(bar.open, order.stopPrice);
          price = slip(book, raw, order.side);
        }
      }
    }
    if (order.type === 'limit' || (order.type === 'stop-limit' && order.triggered && raw === null)) {
      const reachable = buy ? bar.low <= order.limitPrice : bar.high >= order.limitPrice;
      if (!reachable) continue;
      raw = buy ? Math.min(bar.open, order.limitPrice) : Math.max(bar.open, order.limitPrice);
      price = raw;
    }
    if (raw === null) continue;
    const fill = applyFill(book, order, raw, price, context, marks);
    if (fill) fills.push(fill);
  }
  // 3. A position opened at this bar's open can still hit its bracket intrabar.
  const opened = book.positions[symbol];
  if (opened && context.index !== undefined && opened.openedIndex === context.index) protect(book, symbol, bar, context, marks, fills, true);
  if (book.positions[symbol]) book.positions[symbol].lastPrice = bar.close;
  return fills;
}

function protect(book, symbol, bar, context, marks, fills, intrabarOnly) {
  const position = book.positions[symbol];
  if (!position || !(position.stopLoss || position.takeProfit)) return;
  const long = position.qty > 0;
  const { stopLoss, takeProfit } = position;
  let raw = null;
  let reason = null;
  if (long) {
    if (!intrabarOnly && stopLoss && bar.open <= stopLoss) { raw = bar.open; reason = 'stop-loss (gap)'; }
    else if (!intrabarOnly && takeProfit && bar.open >= takeProfit) { raw = bar.open; reason = 'take-profit (gap)'; }
    else if (stopLoss && bar.low <= stopLoss) { raw = stopLoss; reason = 'stop-loss'; }
    else if (takeProfit && bar.high >= takeProfit) { raw = takeProfit; reason = 'take-profit'; }
  } else {
    if (!intrabarOnly && stopLoss && bar.open >= stopLoss) { raw = bar.open; reason = 'stop-loss (gap)'; }
    else if (!intrabarOnly && takeProfit && bar.open <= takeProfit) { raw = bar.open; reason = 'take-profit (gap)'; }
    else if (stopLoss && bar.high >= stopLoss) { raw = stopLoss; reason = 'stop-loss'; }
    else if (takeProfit && bar.low <= takeProfit) { raw = takeProfit; reason = 'take-profit'; }
  }
  if (raw === null) return;
  const side = long ? 'sell' : 'buy';
  const { order } = placeOrder(book, { symbol, side, type: 'market', qty: Math.abs(position.qty), reason }, context);
  const price = reason === 'take-profit' ? raw : slip(book, raw, side);
  const fill = applyFill(book, order, raw, price, context, marks);
  if (fill) fills.push(fill);
}
