import { calculateEma, calculateVwap } from './math.js';

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const price = value => Number(value).toFixed(2);
const time = value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export class MarketChart {
  constructor(canvas, tooltip) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tooltip = tooltip;
    this.candles = [];
    this.indicators = { ema9: true, ema21: true, vwap: true };
    this.spacing = 10;
    this.firstIndex = 0;
    this.cursor = null;
    this.dragging = false;
    this.listeners = [];
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(canvas.parentElement);
  }

  setData(candles) {
    this.candles = candles;
    this.firstIndex = Math.max(0, candles.length - Math.floor((canvasWidth(this.canvas) - 70) / this.spacing));
    this.render();
  }

  toggleIndicator(name) {
    this.indicators[name] = !this.indicators[name];
    this.render();
  }

  listen(element, event, handler, options) {
    element.addEventListener(event, handler, options);
    this.listeners.push(() => element.removeEventListener(event, handler, options));
  }

  bindEvents() {
    this.listen(this.canvas, 'pointerdown', event => {
      this.dragging = true;
      this.dragX = event.clientX;
      this.dragIndex = this.firstIndex;
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.listen(this.canvas, 'pointermove', event => {
      const rect = this.canvas.getBoundingClientRect();
      this.cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (this.dragging) {
        this.firstIndex = Math.max(0, Math.min(this.maxIndex(), this.dragIndex - (event.clientX - this.dragX) / this.spacing));
      }
      this.render();
    });
    this.listen(this.canvas, 'pointerup', () => { this.dragging = false; });
    this.listen(this.canvas, 'pointercancel', () => { this.dragging = false; });
    this.listen(this.canvas, 'pointerleave', () => { this.cursor = null; this.dragging = false; this.render(); });
    this.listen(this.canvas, 'wheel', event => {
      event.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const candle = this.firstIndex + x / this.spacing;
      this.spacing = Math.max(3, Math.min(30, this.spacing * Math.exp(-event.deltaY * 0.001)));
      this.firstIndex = Math.max(0, Math.min(this.maxIndex(), candle - x / this.spacing));
      this.render();
    }, { passive: false });
  }

  maxIndex() {
    return Math.max(0, this.candles.length - (canvasWidth(this.canvas) - 70) / this.spacing);
  }

  render() {
    const { width, height } = resizeCanvas(this.canvas, this.ctx);
    const ctx = this.ctx;
    ctx.fillStyle = css('--color-chart');
    ctx.fillRect(0, 0, width, height);
    if (this.candles.length < 2) {
      ctx.fillStyle = css('--color-muted');
      ctx.font = `400 14px ${css('--font-body')}`;
      ctx.fillText('Loading chart data…', 24, 48);
      return;
    }
    const axis = 70;
    const pad = 24;
    const volumeHeight = Math.min(90, height * 0.2);
    const plotWidth = width - axis;
    const plotHeight = height - volumeHeight - pad * 2;
    const first = Math.max(0, Math.floor(this.firstIndex));
    const visible = this.candles.slice(first, Math.min(this.candles.length, Math.ceil(this.firstIndex + plotWidth / this.spacing) + 1));
    const high = Math.max(...visible.map(candle => candle.high));
    const low = Math.min(...visible.map(candle => candle.low));
    const range = (high - low) || 1;
    const max = high + range * 0.08;
    const min = low - range * 0.08;
    const span = max - min;
    const x = index => (index - this.firstIndex) * this.spacing + this.spacing / 2;
    const y = value => pad + (max - value) / span * plotHeight;
    this.geometry = { first, visible, plotWidth, plotHeight, max, min, x, y, axis, pad };
    ctx.lineWidth = 1;
    ctx.font = `400 11px ${css('--font-body')}`;
    for (let index = 0; index <= 5; index += 1) {
      const row = pad + index * plotHeight / 5;
      ctx.strokeStyle = css('--grid-line');
      ctx.beginPath(); ctx.moveTo(0, row); ctx.lineTo(plotWidth, row); ctx.stroke();
      ctx.fillStyle = css('--chart-axis');
      ctx.fillText(price(max - index * span / 5), plotWidth + 8, row + 4);
    }
    for (let index = 0; index <= 6; index += 1) {
      const column = index * plotWidth / 6;
      ctx.beginPath(); ctx.moveTo(column, pad); ctx.lineTo(column, height - pad); ctx.stroke();
    }
    const maxVolume = Math.max(...visible.map(candle => candle.volume || 0), 1);
    for (const candle of visible) {
      const index = this.candles.indexOf(candle);
      const left = x(index);
      const positive = candle.close >= candle.open;
      const color = positive ? css('--color-positive') : css('--color-negative');
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(left, y(candle.high)); ctx.lineTo(left, y(candle.low)); ctx.stroke();
      ctx.fillRect(left - Math.max(1, this.spacing * 0.3), Math.min(y(candle.open), y(candle.close)), Math.max(2, this.spacing * 0.6), Math.max(1, Math.abs(y(candle.open) - y(candle.close))));
      ctx.globalAlpha = 0.28;
      const volume = (candle.volume || 0) / maxVolume * volumeHeight;
      ctx.fillRect(left - Math.max(1, this.spacing * 0.3), height - pad - volume, Math.max(2, this.spacing * 0.6), volume);
      ctx.globalAlpha = 1;
    }
    const series = [
      ['ema9', calculateEma(this.candles, 9), css('--color-amber')],
      ['ema21', calculateEma(this.candles, 21), css('--color-violet')],
      ['vwap', calculateVwap(this.candles), css('--color-accent')],
    ];
    for (const [key, points, color] of series) {
      if (!this.indicators[key]) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      points.slice(first, first + visible.length).forEach((point, index) => {
        const actualIndex = first + index;
        if (index === 0) ctx.moveTo(x(actualIndex), y(point.value));
        else ctx.lineTo(x(actualIndex), y(point.value));
      });
      ctx.stroke();
    }
    const last = this.candles.at(-1);
    if (last.close >= min && last.close <= max) {
      ctx.strokeStyle = last.close >= last.open ? css('--color-positive') : css('--color-negative');
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(0, y(last.close)); ctx.lineTo(plotWidth, y(last.close)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillRect(plotWidth, y(last.close) - 10, axis, 20);
      ctx.fillStyle = css('--color-chart');
      ctx.fillText(price(last.close), plotWidth + 8, y(last.close) + 4);
    }
    ctx.fillStyle = css('--chart-axis');
    visible.forEach((candle, index) => {
      const actualIndex = first + index;
      if (actualIndex % Math.max(1, Math.ceil(100 / this.spacing)) !== 0) return;
      ctx.fillText(time(candle.time).replace(',', ''), x(actualIndex) - 28, height - 6);
    });
    this.drawCursor();
  }

  drawCursor() {
    if (!this.cursor || !this.geometry) {
      if (this.tooltip) this.tooltip.hidden = true;
      return;
    }
    const { plotWidth, plotHeight, pad, x, y } = this.geometry;
    if (this.cursor.x > plotWidth) return;
    const index = Math.round(this.firstIndex + this.cursor.x / this.spacing - 0.5);
    const candle = this.candles[index];
    if (!candle) return;
    const ctx = this.ctx;
    ctx.strokeStyle = css('--chart-crosshair');
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x(index), pad); ctx.lineTo(x(index), plotHeight + pad);
    ctx.moveTo(0, this.cursor.y); ctx.lineTo(plotWidth, this.cursor.y);
    ctx.stroke(); ctx.setLineDash([]);
    if (this.tooltip) {
      this.tooltip.hidden = false;
      this.tooltip.textContent = `${time(candle.time)}  O ${price(candle.open)}  H ${price(candle.high)}  L ${price(candle.low)}  C ${price(candle.close)}`;
    }
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.listeners.forEach(remove => remove());
  }
}

function canvasWidth(canvas) { return canvas.getBoundingClientRect().width; }
function resizeCanvas(canvas, ctx) {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}
