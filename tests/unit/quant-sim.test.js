import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplaySession } from '../../frontend/lib/quant/replay.js';
import { emptyBook, placeOrder, processBar, equityOf } from '../../frontend/lib/quant/simbook.js';
import { applyQuote, closePosition, createAccount, submitOrder, summary } from '../../frontend/lib/quant/paper.js';

const DAY = 86400;
const T0 = Date.UTC(2024, 0, 2, 14, 30) / 1000;
const bar = (i, o, h, l, c) => ({ time: T0 + i * DAY, open: o, high: h, low: l, close: c, volume: 100 });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const noCosts = { commissionBps: 0, commissionPerOrder: 0, slippageBps: 0, spreadBps: 0 };

function candles() {
  return [bar(0, 10, 11, 9, 10), bar(1, 10, 12, 10, 11), bar(2, 11, 13, 11, 12), bar(3, 12, 12, 8, 9), bar(4, 9, 10, 8, 10), bar(5, 10, 15, 10, 14)];
}

test('replay never exposes candles beyond the cursor', () => {
  const session = new ReplaySession({ candles: candles(), symbol: 'TEST', interval: '1D', startIndex: 1, capital: 1000, costs: noCosts });
  assert.equal(session.visible().length, 2);
  assert.equal(session.visible().at(-1).close, 11);
  session.step();
  assert.equal(session.visible().length, 3);
  assert.ok(!JSON.stringify(session.snapshot()).includes('"close":14'), 'future close not in the snapshot');
});

test('replay market orders fill at the next revealed open, not the current close', () => {
  const session = new ReplaySession({ candles: candles(), symbol: 'TEST', interval: '1D', startIndex: 1, capital: 1000, costs: noCosts });
  const { order } = session.place({ side: 'buy', type: 'market', qty: 10 });
  assert.equal(order.status, 'working');
  session.step();
  assert.equal(order.status, 'filled');
  near(order.fillPrice, 11); // bar 2 open
  near(session.snapshot().cash, 1000 - 110);
  near(session.equity(), 1000 - 110 + 10 * 12);
});

test('replay bracket stop fills at the level, gap at the open; step back is blocked after activity', () => {
  const session = new ReplaySession({ candles: candles(), symbol: 'TEST', interval: '1D', startIndex: 1, capital: 1000, costs: noCosts });
  session.place({ side: 'buy', type: 'market', qty: 10, stopLoss: 10.5 });
  session.step(); // filled at 11 on bar 2 (low 11, stop not hit)
  assert.equal(session.canStepBack(), false);
  session.step(); // bar 3 opens 12 then low 8 -> stop at 10.5
  const trade = session.snapshot().trades[0];
  near(trade.exitPrice, 10.5);
  near(trade.pnl, 10 * (10.5 - 11));
  near(session.equity(), 1000 - 5);
});

test('replay limit and stop orders respect the revealed range', () => {
  const session = new ReplaySession({ candles: candles(), symbol: 'TEST', interval: '1D', startIndex: 2, capital: 1000, costs: noCosts });
  const limit = session.place({ side: 'buy', type: 'limit', qty: 5, limitPrice: 8.5 }).order;
  session.step(); // bar 3 low 8 -> limit fills at 8.5 (open 12 above limit)
  near(limit.fillPrice, 8.5);
  const stop = session.place({ side: 'sell', type: 'stop', qty: 5, stopPrice: 8.2 }).order;
  session.step(); // bar 4 low 8 -> stop sells at 8.2
  near(stop.fillPrice, 8.2);
  assert.equal(session.snapshot().position, null);
});

test('replay sessions survive serialization with the same state', () => {
  const data = candles();
  const session = new ReplaySession({ candles: data, symbol: 'TEST', interval: '1D', startIndex: 1, capital: 1000, costs: noCosts });
  session.place({ side: 'buy', type: 'market', qty: 3 });
  session.step();
  session.step();
  const restored = ReplaySession.restore(JSON.parse(JSON.stringify(session.serialize())), data);
  assert.equal(restored.cursor, session.cursor);
  near(restored.equity(), session.equity());
  assert.equal(restored.visible().length, session.visible().length);
});

test('simulated book rejects leverage and covers shorts before going long', () => {
  const book = emptyBook({ cash: 1000, costs: noCosts });
  placeOrder(book, { symbol: 'X', side: 'buy', type: 'market', qty: 200 });
  processBar(book, 'X', { open: 10, high: 10, low: 10, close: 10 });
  assert.equal(book.orders[0].status, 'rejected');
  placeOrder(book, { symbol: 'X', side: 'sell', type: 'market', qty: 50 });
  processBar(book, 'X', { open: 10, high: 10, low: 10, close: 10 });
  assert.equal(book.positions.X.qty, -50);
  near(book.cash, 1500);
  placeOrder(book, { symbol: 'X', side: 'buy', type: 'market', qty: 80 });
  processBar(book, 'X', { open: 8, high: 8, low: 8, close: 8 });
  assert.equal(book.positions.X.qty, 30);
  near(book.realized, 50 * 2);
  near(equityOf(book, { X: 8 }), 1000 + 100);
});

test('paper account: market orders wait for the session; fills update cash and P&L; reset is clean', () => {
  const account = createAccount(100000);
  const saturdayNoon = Date.UTC(2026, 11, 5, 17, 0) / 1000;
  const mondayMidday = Date.UTC(2026, 11, 7, 17, 0) / 1000;
  assert.ok(submitOrder(account, { symbol: 'AAPL', side: 'buy', type: 'market', qty: 10 }).order);
  assert.deepEqual(applyQuote(account, 'AAPL', { price: 200 }, saturdayNoon), [], 'closed market: queued');
  const fills = applyQuote(account, 'AAPL', { price: 200 }, mondayMidday);
  assert.equal(fills.length, 1);
  const filled = account.book.fills[0].price;
  near(filled, 200 * (1 + 3 / 10000)); // 1 bp half-spread + 2 bp slippage
  applyQuote(account, 'AAPL', { price: 210 }, mondayMidday + 60);
  const stats = summary(account);
  near(stats.unrealized, 10 * (210 - filled));
  near(stats.equity, 100000 + 10 * (210 - filled));
  closePosition(account, 'AAPL');
  applyQuote(account, 'AAPL', { price: 210 }, mondayMidday + 120);
  assert.equal(Object.keys(account.book.positions).length, 0);
  assert.ok(account.book.realized > 0);
  const limit = submitOrder(account, { symbol: 'MSFT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100 }).order;
  applyQuote(account, 'MSFT', { price: 120 }, mondayMidday + 180);
  assert.equal(limit.status, 'working');
  applyQuote(account, 'MSFT', { price: 99 }, mondayMidday + 240);
  near(limit.fillPrice, 99);
  account.settings.allowOutsideHours = true;
  submitOrder(account, { symbol: 'MSFT', side: 'sell', type: 'market', qty: 1 });
  assert.equal(applyQuote(account, 'MSFT', { price: 101 }, saturdayNoon)[0].session, 'outside regular hours');
  const fresh = createAccount(100000);
  assert.equal(summary(fresh).equity, 100000);
});
