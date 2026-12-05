// Paper-trading account: a resettable virtual account that simulates orders
// against the delayed market feed. It is NEVER connected to a broker; every
// order, fill and balance is simulated locally and persisted in the browser.
import { cancelOrder, emptyBook, equityOf, placeOrder, positionValue, processBar, unrealized } from './simbook.js';
import { isRegularSession } from './time.js';

export const PAPER_STORAGE_KEY = 'stocksai.paper.v1';
export const DEFAULT_BALANCE = 100000;

export function createAccount(balance = DEFAULT_BALANCE, settings = {}) {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    book: emptyBook({ cash: balance, costs: { commissionBps: 0, commissionPerOrder: 0, slippageBps: 2, spreadBps: 2 }, allowShort: true }),
    quotes: {},
    history: [{ time: Math.floor(Date.now() / 1000), equity: balance }],
    settings: { allowOutsideHours: false, ...settings },
  };
}

export function loadAccount(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(PAPER_STORAGE_KEY));
    if (saved?.version === 1 && saved.book) return saved;
  } catch { /* corrupted or unavailable storage: start fresh */ }
  return createAccount();
}

export function saveAccount(account, storage = globalThis.localStorage) {
  try { storage?.setItem(PAPER_STORAGE_KEY, JSON.stringify(account)); return true; } catch { return false; }
}

export const prices = account => Object.fromEntries(Object.entries(account.quotes).map(([symbol, quote]) => [symbol, quote.price]));

export function summary(account) {
  const marks = prices(account);
  const { gross } = positionValue(account.book, marks);
  const equity = equityOf(account.book, marks);
  const unrealizedTotal = Object.entries(account.book.positions).reduce((sum, [symbol, position]) => sum + unrealized(account.book, symbol, marks[symbol] ?? position.lastPrice ?? position.avgPrice), 0);
  return {
    cash: account.book.cash,
    equity,
    buyingPower: Math.max(0, equity - gross),
    grossExposure: gross,
    realized: account.book.realized,
    unrealized: unrealizedTotal,
    totalReturn: equity / account.book.startingCash - 1,
    startingCash: account.book.startingCash,
  };
}

export function marketIsOpen(seconds = Date.now() / 1000) {
  return isRegularSession(seconds);
}

/** Queue an order; it fills on the next quote that satisfies it. */
export function submitOrder(account, input) {
  const quote = account.quotes[String(input.symbol || '').toUpperCase()];
  const result = placeOrder(account.book, input, { time: Math.floor(Date.now() / 1000), price: quote?.price });
  return result;
}

export function cancel(account, id) {
  return cancelOrder(account.book, id, { time: Math.floor(Date.now() / 1000) });
}

export function closePosition(account, symbol) {
  const position = account.book.positions[symbol];
  if (!position) return { error: 'No open position.' };
  return submitOrder(account, { symbol, side: position.qty > 0 ? 'sell' : 'buy', type: 'market', qty: Math.abs(position.qty), reason: 'close position' });
}

/**
 * Apply a new delayed quote. Orders only execute during the regular session
 * unless the user enabled "allow outside regular hours" (then they fill at
 * the last delayed price, labelled as such).
 */
export function applyQuote(account, symbol, quote, now = Date.now() / 1000) {
  if (!(quote?.price > 0)) return [];
  account.quotes[symbol] = { price: quote.price, time: quote.time ?? Math.floor(now), provider: quote.provider || null, freshness: quote.freshness || 'delayed' };
  const open = marketIsOpen(now);
  if (!open && !account.settings.allowOutsideHours) return [];
  const bar = { open: quote.price, high: quote.price, low: quote.price, close: quote.price };
  const fills = processBar(account.book, symbol, bar, { time: Math.floor(now) }, prices(account));
  fills.forEach(fill => { fill.session = open ? 'regular' : 'outside regular hours'; });
  return fills;
}

export function recordEquity(account, now = Date.now() / 1000) {
  const { equity } = summary(account);
  const last = account.history.at(-1);
  if (!last || now - last.time >= 60 || Math.abs(last.equity - equity) > 0.005) account.history.push({ time: Math.floor(now), equity });
  if (account.history.length > 5000) account.history.splice(0, account.history.length - 5000);
}

export function watchedSymbols(account) {
  return [...new Set([
    ...Object.keys(account.book.positions),
    ...account.book.orders.filter(order => order.status === 'working').map(order => order.symbol),
  ])];
}
