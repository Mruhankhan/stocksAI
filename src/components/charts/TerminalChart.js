import { calculateEma, calculateVwap } from '#lib/chart-math.js';
import { buildVolumeProfile } from '#lib/analysis/orderflow.js';
import { supportResistanceLevels } from '#lib/analysis/levels.js';

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const number = value => Number(value).toFixed(2);
const formatTime = value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Persisted chart state key prefix.
const STORAGE_PREFIX = 'stocksai-chart:';

// Chart types supported by the engine.
export const CHART_TYPES = {
  candle: 'candle',
  line: 'line',
  area: 'area',
  bars: 'bars',
};

// Price scale modes.
export const SCALE_MODES = {
  linear: 'linear',
  log: 'log',
  percentage: 'percentage',
};

// Default drawing color palette.
const DRAWING_COLORS = {
  trend: css('--color-accent'),
  ray: css('--color-accent-2'),
  channel: css('--color-violet'),
  fibonacci: css('--color-amber'),
  level: css('--color-positive'),
  vertical: css('--color-muted'),
  text: css('--color-ink-2'),
  box: css('--color-accent'),
};

export class TerminalChart {
  constructor(canvas, dataWindow, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dataWindow = dataWindow;
    this.candles = [];
    this.compare = [];
    this.compareSymbol = '';
    this.drawings = [];
    this.draft = null;
    this.tool = options.tool || 'cursor';
    this.indicators = { ema9: true, ema21: true, vwap: false, volume: true, profile: false };
    this.showLevels = false;
    this.spacing = options.spacing || 7;
    this.firstIndex = 0;
    this.followLive = true;
    this.formatTime = options.formatTime || formatTime;
    this.padding = options.padding !== undefined ? options.padding : 0.12;
    this.cursor = null;
    this.dragging = false;
    this.listeners = [];
    this.chartType = options.chartType || CHART_TYPES.candle;
    this.scaleMode = options.scaleMode || SCALE_MODES.linear;
    this.priceMin = null;
    this.priceMax = null;
    this.width = 0;
    this.height = 0;
    this.plotWidth = 0;
    this.frame = null;
    this.volumeHeight = 0;
    this.rightMargin = 76;
    this.bottomMargin = 24;
    this.topPad = 24;
    this.onDrawing = options.onDrawing;
    this.onTextPoint = options.onTextPoint;
    this.onChange = options.onChange; // called when chart state (zoom/pan/type/scale) changes
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(canvas.parentElement);
    this.bindEvents();

    // Restore persisted state.
    this._loadPersistedState();
  }

  // ------------------------------------------------------------------ state

  setData(candles, reset = false) {
    this.candles = candles;
    if (reset) {
      this.spacing = 7;
      this.followLive = true;
      this.priceMin = null;
      this.priceMax = null;
    }
    this.clampViewport();
    this.render();
    this._notifyChange();
  }

  setChartType(type) {
    if (!CHART_TYPES[type]) return;
    this.chartType = type;
    this.followLive = true;
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  setScaleMode(mode) {
    if (!SCALE_MODES[mode]) return;
    this.scaleMode = mode;
    this.priceMin = null;
    this.priceMax = null;
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  reset() {
    this.followLive = true;
    this.spacing = 7;
    this.priceMin = null;
    this.priceMax = null;
    this.clampViewport();
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  maxIndex() {
    return Math.max(0, this.candles.length - (this.plotWidth - 76) / this.spacing);
  }

  clampViewport() {
    if (this.followLive) this.firstIndex = this.maxIndex();
    else this.firstIndex = Math.max(0, Math.min(this.maxIndex(), this.firstIndex));
  }

  pan(candles) {
    this.followLive = false;
    this.firstIndex -= candles;
    this.clampViewport();
    this.render();
    this._notifyChange();
  }

  zoom(factor, center = this.plotWidth / 2) {
    const index = this.firstIndex + center / this.spacing;
    this.spacing = Math.max(3, Math.min(64, this.spacing * factor));
    this.firstIndex = Math.max(0, Math.min(this.maxIndex(), index - center / this.spacing));
    this.followLive = false;
    this.render();
    this._notifyChange();
  }

  zoomToFit() {
    if (!this.candles.length) return;
    this.spacing = 7;
    this.followLive = true;
    this.clampViewport();
    this.render();
    this._notifyChange();
  }

  candleAt(x) {
    return this.candles[Math.round(this.firstIndex + x / this.spacing - 0.5)];
  }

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
    const price = this.priceForY(y);
    return { time: candle.time, price: Math.max(this.frame.min, Math.min(this.frame.max, price)) };
  }

  priceForY(y) {
    if (!this.frame) return null;
    let value = this.frame.max - (y - this.frame.pad) / this.frame.height * this.frame.span;
    if (this.frame.scaleMode === SCALE_MODES.log) value = Math.exp(value);
    else if (this.frame.scaleMode === SCALE_MODES.percentage) value = this.frame.base + value / 100 * this.frame.base;
    return value;
  }

  yForPrice(price) {
    if (!this.frame) return null;
    let v = price;
    if (this.frame.scaleMode === SCALE_MODES.log) v = Math.log(price > 0 ? price : 1);
    else if (this.frame.scaleMode === SCALE_MODES.percentage) v = (price - this.frame.base) / this.frame.base * 100;
    return this.frame.pad + (this.frame.max - v) / this.frame.span * this.frame.height;
  }

  // ------------------------------------------------------------------ persistence

  _storageKey() {
    return `${STORAGE_PREFIX}${window.location.pathname}`;
  }

  _loadPersistedState() {
    try {
      const raw = localStorage.getItem(this._storageKey());
      if (!raw) return;
      const state = JSON.parse(raw);
      if (state.chartType) this.chartType = state.chartType;
      if (state.scaleMode) this.scaleMode = state.scaleMode;
      if (Number.isFinite(state.spacing)) this.spacing = state.spacing;
      if (Number.isFinite(state.padding)) this.padding = state.padding;
    } catch { /* ignore corrupt storage */ }
  }

  _savePersistedState() {
    try {
      localStorage.setItem(this._storageKey(), JSON.stringify({
        chartType: this.chartType,
        scaleMode: this.scaleMode,
        spacing: this.spacing,
        padding: this.padding,
      }));
    } catch { /* ignore storage failures */ }
  }

  _notifyChange() {
    if (this.onChange) this.onChange({
      chartType: this.chartType,
      scaleMode: this.scaleMode,
      spacing: this.spacing,
      padding: this.padding,
      firstIndex: this.firstIndex,
    });
  }

  // ------------------------------------------------------------------ drawing primitives

  draw(item, draft = false) {
    const ctx = this.ctx;
    const a = item.points[0];
    const b = item.points[1];
    const x = this.xForTime(a.time);
    const y = this.yForPrice(a.price);
    if (y === null || y < 0 || y > this.height) return;
    ctx.strokeStyle = item.color || DRAWING_COLORS[item.type] || css('--color-accent');
    ctx.fillStyle = item.color || DRAWING_COLORS[item.type] || css('--color-accent');
    ctx.lineWidth = draft ? 1 : 1.5;
    if (item.type === 'level') {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotWidth, y); ctx.stroke();
      ctx.font = `500 10px ${css('--font-mono')}`;
      ctx.fillText(number(a.price), 8, y - 5);
      return;
    }
    if (item.type === 'vertical') {
      if (x === null) return;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.height - this.bottomMargin); ctx.stroke();
      return;
    }
    if (item.type === 'text') {
      ctx.font = `500 12px ${css('--font-mono')}`;
      ctx.fillText(item.text || 'Note', x + 6, y - 6);
      return;
    }
    if (item.type === 'box') {
      const x2 = this.xForTime(b.time);
      const y2 = this.yForPrice(b.price);
      if (x2 === null || y2 === null) return;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y));
      ctx.globalAlpha = 1;
      ctx.strokeRect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y));
      return;
    }
    if (!b) return;
    const x2 = this.xForTime(b.time);
    const y2 = this.yForPrice(b.price);
    if (x2 === null || y2 === null) return;
    if (item.type === 'trend') {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
    }
    if (item.type === 'ray') {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(this.plotWidth, y + (y2 - y) * (this.plotWidth - x) / Math.max(1, x2 - x)); ctx.stroke();
    }
    if (item.type === 'channel') {
      // Channel: two parallel lines through a and b plus a third offset point.
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      const dx = x2 - x;
      const dy = y2 - y;
      const nx = -dy, ny = dx;
      const len = Math.sqrt(nx * nx + ny * ny) || 1;
      const offset = (item.offset || 40) * (len / 40);
      const ox = (nx / len) * offset, oy = (ny / len) * offset;
      ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.lineTo(x2 + ox, y2 + oy); ctx.stroke();
    }
    if (item.type === 'fibonacci') {
      this.drawFibonacci(item, x, y, x2, y2, draft);
    }
  }

  drawFibonacci(item, x1, y1, x2, y2, draft = false) {
    const ctx = this.ctx;
    const levels = item.levels || [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    ctx.save();
    ctx.lineWidth = draft ? 1 : 1;
    ctx.strokeStyle = item.color || DRAWING_COLORS.fibonacci;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `500 10px ${css('--font-mono')}`;
    ctx.fillStyle = css('--color-ink-2');
    for (const level of levels) {
      const lx = x1 + dx * level;
      const ly = y1 + dy * level;
      if (lx < 0 || lx > this.plotWidth) continue;
      ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, this.height - this.bottomMargin); ctx.stroke();
      ctx.fillText(`${(level * 100).toFixed(0)}%`, lx + 4, ly - 6);
    }
    ctx.restore();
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
        this.onDrawing?.({ type: this.tool, points: [point], color: DRAWING_COLORS[this.tool] || css('--color-accent') });
        return;
      }
      if (this.tool === 'text') {
        this.onTextPoint?.(point);
        return;
      }
      if (this.tool === 'trend' || this.tool === 'box' || this.tool === 'ray' || this.tool === 'channel' || this.tool === 'fibonacci') {
        this.draft = { type: this.tool, points: [point, point], color: DRAWING_COLORS[this.tool] || css('--color-accent') };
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
        const p0 = drawing.points[0];
        const p1 = drawing.points[1];
        if (Math.abs(p1.time - p0.time) > 0 || Math.abs(p1.price - p0.price) > 0.00001) this.onDrawing?.(drawing);
      }
      this.dragging = false;
    });
    this.listen(this.canvas, 'pointercancel', () => { this.dragging = false; this.draft = null; this.render(); });
    this.listen(this.canvas, 'pointerleave', () => { this.cursor = null; this.dragging = false; this.render(); });
    this.listen(this.canvas, 'wheel', event => {
      event.preventDefault();
      this.zoom(Math.exp(-event.deltaY * 0.001), Math.min(this.plotWidth, event.offsetX));
    }, { passive: false });
    // Pinch-to-zoom for touch devices.
    let lastSpan = null;
    let lastCenterX = null;
    this.listen(this.canvas, 'touchstart', event => {
      if (event.touches.length === 2) {
        lastSpan = touchSpan(event.touches);
        lastCenterX = touchCenterX(event.touches);
      }
    }, { passive: false });
    this.listen(this.canvas, 'touchmove', event => {
      if (event.touches.length === 2 && lastSpan !== null) {
        event.preventDefault();
        const span = touchSpan(event.touches);
        const centerX = touchCenterX(event.touches);
        const rect = this.canvas.getBoundingClientRect();
        const center = centerX - rect.left;
        this.zoom(span / lastSpan, center);
        lastSpan = span;
        lastCenterX = centerX;
      }
    }, { passive: false });
    this.listen(this.canvas, 'touchend', () => { lastSpan = null; lastCenterX = null; });
    this.listen(this.canvas, 'touchcancel', () => { lastSpan = null; lastCenterX = null; });
    this.listen(this.canvas, 'keydown', event => {
      if (['ArrowLeft', 'ArrowRight', '+', '=', '-', 'Home', 'End', '0'].includes(event.key)) event.preventDefault();
      if (event.key === 'ArrowLeft') this.pan(-5);
      if (event.key === 'ArrowRight') this.pan(5);
      if (event.key === '+' || event.key === '=') this.zoom(1.15);
      if (event.key === '-') this.zoom(0.87);
      if (event.key === '0') this.zoomToFit();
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
      const y = this.yForPrice(point.value);
      if (y === null) continue;
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  drawArea(points, color) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.15;
    ctx.beginPath();
    let started = false;
    let firstX = 0;
    for (let index = this.frame.first; index < this.frame.last; index += 1) {
      const point = points[index];
      if (!point) continue;
      const x = (index - this.firstIndex) * this.spacing + this.spacing / 2;
      const y = this.yForPrice(point.value);
      if (y === null) continue;
      if (!started) { ctx.moveTo(x, this.height - this.bottomMargin); ctx.lineTo(x, y); firstX = x; started = true; }
      else ctx.lineTo(x, y);
    }
    if (started) {
      ctx.lineTo(firstX, this.height - this.bottomMargin);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawBars(points, color) {
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    const half = Math.max(1, Math.round(this.spacing * 0.25));
    for (let index = this.frame.first; index < this.frame.last; index += 1) {
      const c = points[index];
      if (!c) continue;
      const x = (index - this.firstIndex) * this.spacing + this.spacing / 2;
      const yHigh = this.yForPrice(c.high);
      const yLow = this.yForPrice(c.low);
      const yOpen = this.yForPrice(c.open);
      const yClose = this.yForPrice(c.close);
      if (yHigh === null || yLow === null) continue;
      ctx.beginPath(); ctx.moveTo(x, yHigh); ctx.lineTo(x, yLow); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - half, yOpen); ctx.lineTo(x, yOpen); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, yClose); ctx.lineTo(x + half, yClose); ctx.stroke();
    }
  }

  // ------------------------------------------------------------------ render

  render() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.plotWidth = Math.max(1, this.width - this.rightMargin);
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
    const volumeHeight = Math.min(112, this.height * 0.19);
    this.volumeHeight = volumeHeight;
    const height = this.height - volumeHeight - this.topPad * 2;
    const first = Math.max(0, Math.floor(this.firstIndex));
    const last = Math.min(this.candles.length, Math.ceil(this.firstIndex + this.plotWidth / this.spacing) + 1);
    const visible = this.candles.slice(first, last);
    const prices = visible.flatMap(c => [c.high, c.low]);
    let max = Math.max(...prices);
    let min = Math.min(...prices);
    const base = visible[0]?.close || min;
    let scaleMin = min, scaleMax = max;
    if (this.scaleMode === SCALE_MODES.log) {
      // Log scale: transform prices to log space for even relative spacing.
      scaleMin = Math.log(min > 0 ? min : 1);
      scaleMax = Math.log(max > 0 ? max : 1);
    } else if (this.scaleMode === SCALE_MODES.percentage) {
      scaleMin = (min - base) / base * 100;
      scaleMax = (max - base) / base * 100;
    }
    const range = scaleMax - scaleMin || 1;
    scaleMax += range * this.padding;
    scaleMin -= range * this.padding;
    const span = scaleMax - scaleMin;
    // yForPrice must transform through the same scale.
    const y = value => {
      let v = value;
      if (this.scaleMode === SCALE_MODES.log) v = Math.log(value > 0 ? value : 1);
      else if (this.scaleMode === SCALE_MODES.percentage) v = (value - base) / base * 100;
      return this.topPad + (scaleMax - v) / span * height;
    };
    this.frame = { first, last, max: scaleMax, min: scaleMin, span, height, pad: this.topPad, y, base, scaleMode: this.scaleMode };
    ctx.font = `400 11px ${css('--font-mono')}`;
    ctx.lineWidth = 1;

    // Price axis labels on the right.
    for (let index = 0; index <= 7; index += 1) {
      const row = this.topPad + index * height / 7;
      const rawValue = max - index * span / 7;
      let displayValue = rawValue;
      if (this.frame.scaleMode === SCALE_MODES.log) displayValue = Math.exp(rawValue);
      else if (this.frame.scaleMode === SCALE_MODES.percentage) displayValue = rawValue;
      const label = this.frame.scaleMode === SCALE_MODES.percentage ? `${displayValue.toFixed(2)}%` : number(displayValue);
      ctx.strokeStyle = css('--grid-line');
      ctx.beginPath(); ctx.moveTo(0, row); ctx.lineTo(this.plotWidth, row); ctx.stroke();
      ctx.fillStyle = css('--chart-axis');
      ctx.fillText(label, this.plotWidth + 8, row + 4);
    }

    // Current price label on the right edge.
    const lastCandle = this.candles.at(-1);
    if (lastCandle) {
      const curY = this.yForPrice(lastCandle.close);
      if (curY !== null && curY > this.topPad && curY < this.height - volumeHeight) {
        let curDisplay = lastCandle.close;
        if (this.frame.scaleMode === SCALE_MODES.percentage) curDisplay = (lastCandle.close - this.frame.base) / this.frame.base * 100;
        const curLabel = this.frame.scaleMode === SCALE_MODES.percentage ? `${curDisplay.toFixed(2)}%` : number(curDisplay);
        const color = lastCandle.close >= lastCandle.open ? css('--color-positive') : css('--color-negative');
        ctx.fillStyle = color;
        ctx.fillRect(this.plotWidth, curY - 9, 74, 18);
        ctx.fillStyle = css('--color-chart');
        ctx.font = `600 10px ${css('--font-mono')}`;
        ctx.fillText(curLabel, this.plotWidth + 8, curY + 4);
      }
    }

    // Time grid vertical lines.
    for (let index = 0; index <= 8; index += 1) {
      const column = index * this.plotWidth / 8;
      ctx.beginPath(); ctx.moveTo(column, this.topPad); ctx.lineTo(column, this.height - this.bottomMargin); ctx.stroke();
    }

    const maxVolume = Math.max(...visible.map(candle => candle.volume || 0), 1);
    const volumeBaseline = this.height - this.bottomMargin;

    for (let index = first; index < last; index += 1) {
      const candle = this.candles[index];
      const x = (index - this.firstIndex) * this.spacing + this.spacing / 2;
      const isUp = candle.close >= candle.open;
      const color = isUp ? css('--color-positive') : css('--color-negative');

      if (this.chartType === CHART_TYPES.candle) {
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(x, y(candle.high)); ctx.lineTo(x, y(candle.low)); ctx.stroke();
        ctx.fillRect(x - Math.max(1, this.spacing * 0.3), Math.min(y(candle.open), y(candle.close)), Math.max(2, this.spacing * 0.6), Math.max(1, Math.abs(y(candle.open) - y(candle.close))));
      } else if (this.chartType === CHART_TYPES.bars) {
        const half = Math.max(1, Math.round(this.spacing * 0.25));
        ctx.strokeStyle = color;
        ctx.beginPath(); ctx.moveTo(x, y(candle.high)); ctx.lineTo(x, y(candle.low)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - half, y(candle.open)); ctx.lineTo(x, y(candle.open)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y(candle.close)); ctx.lineTo(x + half, y(candle.close)); ctx.stroke();
      } else if (this.chartType === CHART_TYPES.line) {
        // handled by drawSeries after loop
      } else if (this.chartType === CHART_TYPES.area) {
        // handled by drawArea after loop
      }

      if (this.indicators.volume) {
        const volume = (candle.volume || 0) / maxVolume * volumeHeight;
        ctx.globalAlpha = 0.27;
        ctx.fillStyle = color;
        ctx.fillRect(x - Math.max(1, this.spacing * 0.3), volumeBaseline - volume, Math.max(2, this.spacing * 0.6), volume);
        ctx.globalAlpha = 1;
      }
    }

    if (this.chartType === CHART_TYPES.line) {
      this.drawSeries(visible.map((c, i) => ({ time: c.time, value: c.close })), css('--chart-ema-fast'));
    }
    if (this.chartType === CHART_TYPES.area) {
      this.drawArea(visible.map((c, i) => ({ time: c.time, value: c.close })), css('--chart-ema-fast'));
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

    // Current price line across the chart.
    if (lastCandle) {
      const curY = this.yForPrice(lastCandle.close);
      if (curY !== null && curY > this.topPad && curY < this.height - volumeHeight) {
        const color = lastCandle.close >= lastCandle.open ? css('--color-positive') : css('--color-negative');
        ctx.strokeStyle = color;
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(0, curY); ctx.lineTo(this.plotWidth, curY); ctx.stroke();
        ctx.setLineDash([]);
      }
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
      const yTop = this.yForPrice(bin.high);
      const yBottom = this.yForPrice(bin.low);
      if (yTop === null || yBottom === null) continue;
      const barHeight = Math.max(1, yBottom - yTop - 0.5);
      const barWidth = Math.min(width, bin.volume / maxVolume * width);
      const inValueArea = bin.low >= profile.valueArea.low && bin.high <= profile.valueArea.high;
      ctx.globalAlpha = inValueArea ? 0.34 : 0.18;
      ctx.fillStyle = inValueArea ? css('--color-accent') : css('--color-muted');
      ctx.fillRect(x0 + (width - barWidth), yTop, barWidth, barHeight);
    }
    ctx.globalAlpha = 1;
    const pocY = this.yForPrice(profile.poc.mid);
    if (pocY !== null && pocY > this.frame.pad && pocY < this.height) {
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

  drawSupportResistance() {
    const { levels } = supportResistanceLevels(this.candles, { lookback: 5, tolerance: 0.004 });
    const ctx = this.ctx;
    const lastClose = this.candles.at(-1).close;
    const supports = levels.filter(level => level.role === 'support').sort((a, b) => b.price - a.price).slice(0, 3);
    const resistances = levels.filter(level => level.role === 'resistance').sort((a, b) => a.price - b.price).slice(0, 3);
    ctx.save();
    ctx.font = `500 10px ${css('--font-mono')}`;
    for (const level of [...supports, ...resistances]) {
      const y = this.yForPrice(level.price);
      if (y === null || y < this.frame.pad || y > this.height - 24) continue;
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
    ctx.moveTo(x, 0); ctx.lineTo(x, this.height - this.bottomMargin);
    ctx.moveTo(0, this.cursor.y); ctx.lineTo(this.plotWidth, this.cursor.y);
    ctx.stroke(); ctx.setLineDash([]);
    const price = this.priceForY(this.cursor.y);
    this.dataWindow.textContent = `${this.formatTime(candle.time)}  O ${number(candle.open)}  H ${number(candle.high)}  L ${number(candle.low)}  C ${number(candle.close)}  Vol ${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(candle.volume)}  |  ${number(price ?? 0)}`;
    // Crosshair price label on the right axis.
    const curY = this.cursor.y;
    if (curY > this.frame.pad && curY < this.height - this.bottomMargin) {
      const label = this.frame.scaleMode === SCALE_MODES.percentage ? `${price.toFixed(2)}%` : number(price);
      ctx.fillStyle = css('--color-ink-2');
      ctx.fillRect(this.plotWidth + 8, curY - 10, ctx.measureText(label).width + 10, 18);
      ctx.fillStyle = css('--color-chart');
      ctx.font = `600 10px ${css('--font-mono')}`;
      ctx.fillText(label, this.plotWidth + 13, curY + 4);
    }
    // Crosshair time label on the bottom axis.
    if (x > 0 && x < this.plotWidth) {
      const timeLabel = this.formatTime(candle.time).replace(',', '');
      ctx.fillStyle = css('--color-ink-2');
      ctx.fillRect(x - ctx.measureText(timeLabel).width / 2 - 6, this.height - this.bottomMargin + 4, ctx.measureText(timeLabel).width + 12, 16);
      ctx.fillStyle = css('--color-chart');
      ctx.font = `600 10px ${css('--font-mono')}`;
      ctx.fillText(timeLabel, x - ctx.measureText(timeLabel).width / 2, this.height - this.bottomMargin + 16);
    }
  }

  destroy() { this.resizeObserver.disconnect(); this.listeners.forEach(remove => remove()); }
}

function touchSpan(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

function touchCenterX(touches) {
  return (touches[0].clientX + touches[1].clientX) / 2;
}
