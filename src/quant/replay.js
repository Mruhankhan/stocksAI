// Historical replay: trade the past one candle at a time.
//
// The full candle history is held in a private field. The UI only ever
// receives `visible()` — candles up to and including the cursor — so future
// price action cannot leak into the chart, indicators or price scale.
//
// Order timing (no look-ahead): an order placed while candle i is the latest
// revealed candle is evaluated from candle i + 1 onward. Market orders fill at
// that candle's open; limit/stop orders when its range reaches them.
// Stepping back is allowed only over candles without any order activity, so
// a decision can never be re-made with knowledge of what followed.
import { cancelOrder, emptyBook, equityOf, placeOrder, processBar, unrealized } from './simbook.js';

export class ReplaySession {
  #candles;

  constructor({ candles, symbol, interval, startIndex, capital = 100000, costs, allowShort = true, id = null, createdAt = null }) {
    if (!Array.isArray(candles) || candles.length < 2) throw new Error('Replay needs at least two candles.');
    this.#candles = candles;
    this.symbol = symbol;
    this.interval = interval;
    this.startIndex = Math.max(0, Math.min(candles.length - 2, startIndex ?? 0));
    this.cursor = this.startIndex;
    this.book = emptyBook({ cash: capital, costs, allowShort });
    this.events = [];
    this.lastActivityIndex = -1;
    this.equityCurve = [{ time: candles[this.cursor].time, value: capital }];
    this.id = id || `replay-${symbol}-${interval}-${candles[this.startIndex].time}`;
    this.createdAt = createdAt || new Date().toISOString();
    this.log('start', `Replay starts at candle ${this.cursor + 1} of ${candles.length}. Later candles stay hidden.`);
  }

  get total() { return this.#candles.length; }
  get atEnd() { return this.cursor >= this.#candles.length - 1; }
  get current() { return this.#candles[this.cursor]; }
  get price() { return this.current.close; }
  visible() { return this.#candles.slice(0, this.cursor + 1); }
  context() { return { time: this.current.time, index: this.cursor, price: this.price }; }

  log(type, message) {
    this.events.push({ type, message, index: this.cursor, time: this.#candles[this.cursor]?.time ?? null });
  }

  step() {
    if (this.atEnd) return [];
    this.cursor += 1;
    const candle = this.current;
    const fills = processBar(this.book, this.symbol, candle, { time: candle.time, index: this.cursor }, {});
    for (const fill of fills) {
      this.lastActivityIndex = this.cursor;
      this.log('fill', `${fill.side.toUpperCase()} ${+fill.qty.toFixed(4)} ${this.symbol} @ ${fill.price.toFixed(2)} (${fill.reason})`);
    }
    for (const order of this.book.orders.filter(item => item.status === 'rejected' && item.closedIndex === this.cursor)) {
      this.lastActivityIndex = this.cursor;
      this.log('reject', `Order #${order.id} rejected: ${order.rejectReason}`);
    }
    this.equityCurve.push({ time: candle.time, value: this.equity() });
    return fills;
  }

  canStepBack() {
    return this.cursor > this.startIndex && this.cursor > this.lastActivityIndex
      && !this.book.orders.some(order => order.createdIndex !== null && order.createdIndex >= this.cursor);
  }

  stepBack() {
    if (!this.canStepBack()) return false;
    this.cursor -= 1;
    this.equityCurve.pop();
    return true;
  }

  /** Jump forward, processing every candle in between (no skipping of fills). */
  advanceTo(index) {
    const target = Math.min(this.#candles.length - 1, index);
    while (this.cursor < target) this.step();
  }

  advanceToTime(time) {
    const index = this.#candles.findIndex(candle => candle.time >= time);
    this.advanceTo(index < 0 ? this.#candles.length - 1 : index);
  }

  place(input) {
    const result = placeOrder(this.book, { ...input, symbol: this.symbol }, this.context());
    if (result.order) {
      this.lastActivityIndex = this.cursor;
      const order = result.order;
      const priceText = order.type === 'market' ? 'at next open' : [order.limitPrice && `limit ${order.limitPrice}`, order.stopPrice && `stop ${order.stopPrice}`].filter(Boolean).join(' / ');
      this.log('order', `Placed ${order.type} ${order.side} ${+order.qty.toFixed(4)} ${priceText}${order.stopLoss ? ` · SL ${order.stopLoss}` : ''}${order.takeProfit ? ` · TP ${order.takeProfit}` : ''}`);
    }
    return result;
  }

  cancel(id) {
    const done = cancelOrder(this.book, id, this.context());
    if (done) { this.lastActivityIndex = this.cursor; this.log('cancel', `Cancelled order #${id}`); }
    return done;
  }

  closePosition() {
    const position = this.book.positions[this.symbol];
    if (!position) return { error: 'No open position.' };
    return this.place({ side: position.qty > 0 ? 'sell' : 'buy', type: 'market', qty: Math.abs(position.qty), reason: 'manual close' });
  }

  setBracket({ stopLoss = null, takeProfit = null }) {
    const position = this.book.positions[this.symbol];
    if (!position) return { error: 'No open position.' };
    const long = position.qty > 0;
    if (stopLoss && (long ? stopLoss >= this.price : stopLoss <= this.price)) return { error: `Stop-loss must be ${long ? 'below' : 'above'} the current price.` };
    if (takeProfit && (long ? takeProfit <= this.price : takeProfit >= this.price)) return { error: `Take-profit must be ${long ? 'above' : 'below'} the current price.` };
    position.stopLoss = stopLoss || null;
    position.takeProfit = takeProfit || null;
    this.lastActivityIndex = this.cursor;
    this.log('bracket', `Bracket set: SL ${stopLoss ?? '—'} · TP ${takeProfit ?? '—'}`);
    return { ok: true };
  }

  equity() { return equityOf(this.book, { [this.symbol]: this.price }); }

  snapshot() {
    const position = this.book.positions[this.symbol] || null;
    return {
      cash: this.book.cash,
      equity: this.equity(),
      startingCash: this.book.startingCash,
      position,
      unrealized: position ? unrealized(this.book, this.symbol, this.price) : 0,
      realized: this.book.realized,
      orders: this.book.orders,
      trades: this.book.trades,
      fills: this.book.fills,
      events: this.events,
      cursor: this.cursor,
      total: this.#candles.length,
      time: this.current.time,
      price: this.price,
    };
  }

  /** Persistable state. Candles are NOT stored; they are reloaded from the provider. */
  serialize() {
    return {
      version: 1,
      id: this.id,
      createdAt: this.createdAt,
      savedAt: new Date().toISOString(),
      symbol: this.symbol,
      interval: this.interval,
      startTime: this.#candles[this.startIndex].time,
      cursorTime: this.current.time,
      book: this.book,
      events: this.events,
      lastActivityTime: this.lastActivityIndex >= 0 ? this.#candles[this.lastActivityIndex].time : null,
      equityCurve: this.equityCurve,
    };
  }

  static restore(saved, candles) {
    const startIndex = candles.findIndex(candle => candle.time === saved.startTime);
    const cursor = candles.findIndex(candle => candle.time === saved.cursorTime);
    if (startIndex < 0 || cursor < 0) throw new Error('The saved replay\'s candles are no longer in the provider window for this timeframe.');
    const session = new ReplaySession({ candles, symbol: saved.symbol, interval: saved.interval, startIndex, capital: saved.book.startingCash, id: saved.id, createdAt: saved.createdAt });
    session.cursor = cursor;
    session.book = saved.book;
    session.events = saved.events;
    session.equityCurve = saved.equityCurve;
    session.lastActivityIndex = saved.lastActivityTime === null ? -1 : candles.findIndex(candle => candle.time === saved.lastActivityTime);
    return session;
  }
}
