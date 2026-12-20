import { calculateEma, calculateVwap } from '#lib/chart-math.js';
import { buildVolumeProfile } from '#lib/analysis/orderflow.js';
import { supportResistanceLevels } from '#lib/analysis/levels.js';

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const number = value => Number(value).toFixed(2);
const formatTime = value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export class TerminalChart {
  constructor(canvas, dataWindow) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dataWindow = dataWindow;
    this.candles = [];
    this.compare = [];
    this.compareSymbol = '';
    this.drawings = [];
    this.draft = null;
    this.tool = 'cursor';
    this.indicators = { ema9: true, ema21: true, vwap: false, volume: true, profile: false };
    this.showLevels = false;
    this.spacing = 7;
    this.firstIndex = 0;
    this.followLive = true;
    this.formatTime = formatTime; // overridable label formatter (e.g. date-only for daily bars)
    this.padding = 0.12;
    this.cursor = null;
    this.dragging = false;
    this.listeners = [];
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(canvas.parentElement);
  }

  setData(candles, reset = false) {
    this.candles = candles;
    if (reset) {
      this.spacing = 7;
      this.followLive = true;
    }
    this.clampViewport();
    this.render();
  }

  reset() { this.followLive = true; this.spacing = 7; this.clampViewport(); this.render(); }
  maxIndex() { return Math.max(0, this.candles.length - (this.width - 76) / this.spacing); }
  clampViewport() {
    if (this.followLive) this.firstIndex = this.maxIndex();
    else this.firstIndex = Math.max(0, Math.min(this.maxIndex(), this.firstIndex));
  }
  pan(candles) { this.followLive = false; this.firstIndex -= candles; this.clampViewport(); this.render(); }
  zoom(factor, center = this.plotWidth / 2) {
    const index = this.firstIndex + center / this.spacing;
    this.spacing = Math.max(3, Math.min(48, this.spacing * factor));
    this.firstIndex = Math.max(0, Math.min(this.maxIndex(), index - center / this.spacing));
    this.followLive = false;
    this.render();
  }
  candleAt(x) { return this.candles[Math.round(this.firstIndex + x / this.spacing - 0.5)]; }
  xForTime(time) {
    const index = this.candles.findIndex(candle => candle.time === time);
    return index < 0 ? null : (index - this.firstIndex) * this.spacing + this.spacing / 2;
  }
  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const candle = this.candleAt(x);
    if (!candle || !this.frame) return null;
    const price = this.frame.max - (y - this.frame.pad) / this.frame.height * this.frame.span;
    return { time: candle.time, price: Math.max(this.frame.min, Math.min(this.frame.max, price)) };
  }
  draw(item, draft = false) {
    const ctx = this.ctx;
    const a = item.points[0];
    const b = item.points[1];
    const x = this.xForTime(a.time);
    const y = this.frame.y(a.price);
    if (y < 0 || y > this.height) return;
    ctx.strokeStyle = item.color || css('--color-accent');
    ctx.fillStyle = item.color || css('--color-accent');
    ctx.lineWidth = draft ? 1 : 1.5;
    if (item.type === 'level') {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotWidth, y); ctx.stroke();
      ctx.font = `500 10px ${css('--font-mono')}`;
      ctx.fillText(number(a.price), 8, y - 5);
      return;
    }
    if (item.type === 'vertical') {
      if (x === null) return;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.height - 24); ctx.stroke();
      return;
    }
    if (x === null) return;
    if (item.type === 'text') {
      ctx.font = `500 12px ${css('--font-mono')}`;
      ctx.fillText(item.text || 'Note', x + 6, y - 6);
      return;
    }
    if (!b) return;
    const x2 = this.xForTime(b.time);
    const y2 = this.frame.y(b.price);
    if (x2 === null) return;
    if (item.type === 'trend') {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
    }
    if (item.type === 'box') {
      ctx.globalAlpha = 0.12;
      ctx.fillRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y));
      ctx.globalAlpha = 1;
      ctx.strokeRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y));
    }
  }
  listen(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    this.listeners.push(() => target.removeEventListener(event, handler, options));
  }
  bindEvents() {
    this.listen(this.canvas, 'pointerdown', event => {
      const point = this.point(event);
      if (!point) return;
      if (this.tool === 'level' || this.tool === 'vertical') {
        this.onDrawing?.({ type: this.tool, points: [point], color: css('--color-accent') });
        return;
      }
      if (this.tool === 'text') {
        this.onTextPoint?.(point);
        return;
      }
      if (this.tool === 'trend' || this.tool === 'box') {
        this.draft = { type: this.tool, points: [point, point], color: this.tool === 'box' ? css('--color-accent') : css('--color-amber') };
        this.canvas.setPointerCapture(event.pointerId);
        return;
      }
      this.dragging = true;
      this.dragX = event.clientX;
      this.dragIndex = this.firstIndex;
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.listen(this.canvas, 'pointermove', event => {
      const rect = this.canvas.getBoundingClientRect();
      this.cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (this.draft) {
        const point = this.point(event);
        if (point) this.draft.points[1] = point;
      }
      if (this.dragging) {
        this.followLive = false;
        this.firstIndex = Math.max(0, Math.min(this.maxIndex(), this.dragIndex - (event.clientX - this.dragX) / this.spacing));
      }
      this.render();
    });
    this.listen(this.canvas, 'pointerup', () => {
      if (this.draft) {
        const drawing = this.draft;
        this.draft = null;
        if (Math.abs(drawing.points[1].time - drawing.points[0].time) > 0 || Math.abs(drawing.points[1].price - drawing.points[0].price) > 0.00001) this.onDrawing?.(drawing);
      }
      this.dragging = false;
    });
    this.listen(this.canvas, 'pointercancel', () => { this.dragging = false; this.draft = null; this.render(); });
    this.listen(this.canvas, 'pointerleave', () => { this.cursor = null; this.dragging = false; this.render(); });
    this.listen(this.canvas, 'wheel', event => {
      event.preventDefault();
      this.zoom(Math.exp(-event.deltaY * 0.001), Math.min(this.plotWidth, event.offsetX));
    }, { passive: false });
    this.listen(this.canvas, 'keydown', event => {
      if (['ArrowLeft', 'ArrowRight', '+', '=', '-', 'Home', 'End'].includes(event.key)) event.preventDefault();
      if (event.key === 'ArrowLeft') this.pan(-5);
      if (event.key === 'ArrowRight') this.pan(5);
      if (event.key === '+' || event.key === '=') this.zoom(1.15);
      if (event.key === '-') this.zoom(0.87);
      if (event.key === 'Home' || event.key === 'End') { this.followLive = true; this.clampViewport(); this.render(); }
    });
  }
  drawSeries(points, color) {
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    let started = false;
    for (let index = this.frame.first; index < this.frame.last; index += 1) {
      const point = points[index];
      if (!point) continue;
      const x = (index - this.firstIndex) * this.spacing + this.spacing / 2;
      const y = this.frame.y(point.value);
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  render() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.plotWidth = Math.max(1, this.width - 76);
    if (this.canvas.width !== Math.round(this.width * ratio) || this.canvas.height !== Math.round(this.height * ratio)) {
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
    }
    const ctx = this.ctx;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = css('--color-chart');
    ctx.fillRect(0, 0, this.width, this.height);
    if (this.candles.length < 2) return;
    this.clampViewport();
    const pad = 24;
    const volumeHeight = Math.min(112, this.height * 0.19);
    const height = this.height - volumeHeight - pad * 2;
    const first = Math.max(0, Math.floor(this.firstIndex));
    const last = Math.min(this.candles.length, Math.ceil(this.firstIndex + this.plotWidth / this.spacing) + 1);
    const visible = this.candles.slice(first, last);
    let max = Math.max(...visible.map(candle => candle.high));
    let min = Math.min(...visible.map(candle => candle.low));
    const range = max - min || 1;
    max += range * this.padding;
    min -= range * this.padding;
    const span = max - min;
    const y = value => pad + (max - value) / span * height;
    this.frame = { first, last, max, min, span, height, pad, y };
    ctx.font = `400 11px ${css('--font-mono')}`;
    ctx.lineWidth = 1;
    for (let index = 0; index <= 7; index += 1) {
      const row = pad + index * height / 7;
      ctx.strokeStyle = css('--grid-line');
      ctx.beginPath(); ctx.moveTo(0, row); ctx.lineTo(this.plotWidth, row); ctx.stroke();
      ctx.fillStyle = css('--chart-axis');
      ctx.fillText(number(max - index * span / 7), this.plotWidth + 9, row + 4);
    }
    for (let index = 0; index <= 8; index += 1) {
      const column = index * this.plotWidth / 8;
      ctx.beginPath(); ctx.moveTo(column, pad); ctx.lineTo(column, this.height - pad); ctx.stroke();
    }
    const maxVolume = Math.max(...visible.map(candle => candle.volume || 0), 1);
    for (let index = first; index < last; index += 1) {
      const candle = this.candles[index];
      const x = (index - this.firstIndex) * this.spacing + this.spacing / 2;
      const color = candle.close >= candle.open ? css('--color-positive') : css('--color-negative');
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(x, y(candle.high)); ctx.lineTo(x, y(candle.low)); ctx.stroke();
      ctx.fillRect(x - Math.max(1, this.spacing * 0.3), Math.min(y(candle.open), y(candle.close)), Math.max(2, this.spacing * 0.6), Math.max(1, Math.abs(y(candle.open) - y(candle.close))));
      if (this.indicators.volume) {
        const volume = (candle.volume || 0) / maxVolume * volumeHeight;
        ctx.globalAlpha = 0.27;
        ctx.fillRect(x - Math.max(1, this.spacing * 0.3), this.height - pad - volume, Math.max(2, this.spacing * 0.6), volume);
        ctx.globalAlpha = 1;
      }
    }
    if (this.indicators.ema9) this.drawSeries(calculateEma(this.candles, 9), css('--chart-ema-fast'));
    if (this.indicators.ema21) this.drawSeries(calculateEma(this.candles, 21), css('--chart-ema-slow'));
    if (this.indicators.vwap) this.drawSeries(calculateVwap(this.candles), css('--color-accent'));
    if (this.indicators.profile) this.drawVolumeProfile(visible, first, last);
    if (this.showLevels) this.drawSupportResistance();
    if (this.compare.length && this.compareSymbol) {
      const compareByTime = new Map(this.compare.map(candle => [candle.time, candle.close]));
      const paired = this.candles.filter(candle => compareByTime.has(candle.time));
      if (paired.length > 2) {
        const mainBase = paired[0].close;
        const compareBase = compareByTime.get(paired[0].time);
        this.drawSeries(paired.map(candle => ({ time: candle.time, value: mainBase * compareByTime.get(candle.time) / compareBase })), css('--color-accent-2'));
        ctx.fillStyle = css('--color-accent-2');
        ctx.fillText(`${this.compareSymbol} (normalized)`, this.plotWidth - 145, 16);
      }
    }
    this.drawings.forEach(item => this.draw(item));
    if (this.draft) this.draw(this.draft, true);
    const lastCandle = this.candles.at(-1);
    if (lastCandle.close >= min && lastCandle.close <= max) {
      const color = lastCandle.close >= lastCandle.open ? css('--color-positive') : css('--color-negative');
      ctx.strokeStyle = color;
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(0, y(lastCandle.close)); ctx.lineTo(this.plotWidth, y(lastCandle.close)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillRect(this.plotWidth, y(lastCandle.close) - 10, 76, 20);
      ctx.fillStyle = css('--color-chart');
      ctx.fillText(number(lastCandle.close), this.plotWidth + 9, y(lastCandle.close) + 4);
    }
    ctx.fillStyle = css('--chart-axis');
    let labelRight = 0;
    visible.forEach((candle, index) => {
      const actualIndex = first + index;
      const center = (actualIndex - this.firstIndex) * this.spacing;
      if (center < labelRight + 12) return;
      const label = this.formatTime(candle.time).replace(',', '');
      const width = ctx.measureText(label).width;
      const left = Math.max(0, center - width / 2);
      if (left < labelRight + 12 || left + width > this.plotWidth) return;
      ctx.fillText(label, left, this.height - 6);
      labelRight = left + width;
    });
    this.drawCursor();
  }
  /** Volume-at-price histogram over the VISIBLE candles, drawn in the right
   * margin of the plot area. Estimated from OHLCV (no tick data exists). */
  drawVolumeProfile(visible, first, last) {
    if (visible.length < 4) return;
    const profile = buildVolumeProfile(visible, Math.min(48, Math.max(12, Math.round(this.height / 14))));
    if (!profile) return;
    const ctx = this.ctx;
    const width = Math.min(150, this.plotWidth * 0.3);
    const x0 = this.plotWidth - width;
    const maxVolume = profile.totalVolume || 1;
    ctx.save();
    for (const bin of profile.bins) {
      if (bin.volume <= 0) continue;
      const yTop = this.frame.y(bin.high);
      const yBottom = this.frame.y(bin.low);
      const barHeight = Math.max(1, yBottom - yTop - 0.5);
      const barWidth = Math.min(width, bin.volume / maxVolume * width);
      const inValueArea = bin.low >= profile.valueArea.low && bin.high <= profile.valueArea.high;
      ctx.globalAlpha = inValueArea ? 0.34 : 0.18;
      ctx.fillStyle = inValueArea ? css('--color-accent') : css('--color-muted');
      ctx.fillRect(x0 + (width - barWidth), yTop, barWidth, barHeight);
    }
    ctx.globalAlpha = 1;
    // Point of control line across the plot.
    const pocY = this.frame.y(profile.poc.mid);
    if (pocY > this.frame.pad && pocY < this.height) {
      ctx.strokeStyle = css('--color-amber');
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(0, pocY); ctx.lineTo(this.plotWidth, pocY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = css('--color-amber');
      ctx.font = `500 9px ${css('--font-mono')}`;
      ctx.fillText('POC', 6, pocY - 4);
    }
    ctx.font = `500 9px ${css('--font-mono')}`;
    ctx.fillStyle = css('--color-muted');
    ctx.fillText('Vol@Price (est.)', x0 + 4, this.frame.pad + 9);
    ctx.restore();
  }

  /** Swing-clustered support/resistance lines across the loaded candles. */
  drawSupportResistance() {
    const { levels } = supportResistanceLevels(this.candles, { lookback: 5, tolerance: 0.004 });
    const ctx = this.ctx;
    const lastClose = this.candles.at(-1).close;
    const supports = levels.filter(level => level.role === 'support').sort((a, b) => b.price - a.price).slice(0, 3);
    const resistances = levels.filter(level => level.role === 'resistance').sort((a, b) => a.price - b.price).slice(0, 3);
    ctx.save();
    ctx.font = `500 10px ${css('--font-mono')}`;
    for (const level of [...supports, ...resistances]) {
      const y = this.frame.y(level.price);
      if (y < this.frame.pad || y > this.height - 24) continue;
      const isSupport = level.price <= lastClose;
      ctx.strokeStyle = isSupport ? css('--color-positive') : css('--color-negative');
      ctx.globalAlpha = Math.min(0.9, 0.4 + level.touches * 0.12);
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotWidth, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(`${isSupport ? 'S' : 'R'}${level.price.toFixed(2)} ×${level.touches}`, 8, y - 4);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawCursor() {
    if (!this.cursor || !this.frame) {
      this.dataWindow.textContent = 'Move over the chart to inspect a candle';
      return;
    }
    const candle = this.candleAt(this.cursor.x);
    if (!candle || this.cursor.x > this.plotWidth) return;
    const x = this.xForTime(candle.time);
    const ctx = this.ctx;
    ctx.strokeStyle = css('--chart-crosshair');
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x, this.height - 24);
    ctx.moveTo(0, this.cursor.y); ctx.lineTo(this.plotWidth, this.cursor.y);
    ctx.stroke(); ctx.setLineDash([]);
    const price = this.frame.max - (this.cursor.y - this.frame.pad) / this.frame.height * this.frame.span;
    this.dataWindow.textContent = `${this.formatTime(candle.time)}  O ${number(candle.open)}  H ${number(candle.high)}  L ${number(candle.low)}  C ${number(candle.close)}  Vol ${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(candle.volume)}  |  ${number(price)}`;
  }
  destroy() { this.resizeObserver.disconnect(); this.listeners.forEach(remove => remove()); }
}
