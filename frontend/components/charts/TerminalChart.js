import { barIndex, DrawingEditor, bindInput, paintDrawing } from './chart-drawings.js';
import { defaults, preferences, orderedBars } from './chart-studies.js';
import { paint, series, crosshair } from './chart-render.js';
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
  hollow: 'hollow',
  baseline: 'baseline',
};

// Price scale modes.
export const SCALE_MODES = {
  linear: 'linear',
  log: 'log',
  percentage: 'percentage',
};

export class TerminalChart {
  constructor(canvas, dataWindow, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dataWindow = dataWindow;
    this.candles = [];
    this.compare = [];
    this.compareSymbol = '';
    this.terminal = options.terminal ?? new.target === TerminalChart;
    this.prefs = preferences();
    this._drawings = [];
    this.editor = new DrawingEditor(this);
    this.onDrawingsChange = options.onDrawingsChange;
    this.verticalScale = 1;
    this.panes = [];
    this.hitRegions = [];
    this.draft = null;
    this.tool = options.tool || 'cursor';
    this.indicators = this.terminal ? defaults : { volume: true };
    this.showLevels = false;
    this.defaultSpacing = options.spacing || (this.terminal ? 10 : 7);
    this.spacing = this.defaultSpacing;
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
    this.resizeObserver.observe(canvas);
    this.bindEvents();

    // Restore persisted state.
    this._loadPersistedState();
  }

  // ------------------------------------------------------------------ state

  get indicators() { return this._indicators; }
  set indicators(value) {
    this._indicators = { ...this._indicators, ...value };
  }

  get drawingKey() { return this._drawingKey; }
  set drawingKey(value) {
    if (value === this._drawingKey) return;
    this._drawingKey = value;
    this.editor.reset();
    this.cancelGesture?.();
  }

  get drawings() { return this._drawings; }
  set drawings(items) {
    this._drawings = items;
    if (this.selection && !items.includes(this.selection)) {
      this.selection = items.find(item => item.id && item.id === this.selection.id);
      this.uiUpdate?.();
    }
  }

  setData(candles, reset = false) {
    this.cache = null;
    this.candles = orderedBars(candles);
    if (reset) {
      this.cancelGesture?.();
      this.followLive = true;
      this.priceMin = this.priceMax = null;
      this.verticalScale = 1;
      if (!this.drawingKey) this.editor.reset();
    }
    this.clampViewport();
    this.render();
    this._notifyChange();
  }

  setChartType(type) {
    if (!Object.hasOwn(CHART_TYPES, type)) return;
    this.chartType = type;
    this.followLive = true;
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  setScaleMode(mode) {
    if (!Object.hasOwn(SCALE_MODES, mode)) return;
    this.scaleMode = mode;
    this.priceMin = null;
    this.priceMax = null;
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  reset() {
    this.followLive = true;
    this.spacing = this.defaultSpacing;
    this.verticalScale = 1;
    this.prefs.sizes = {};
    this.priceMin = null;
    this.priceMax = null;
    this.clampViewport();
    this.render();
    this._savePersistedState();
    this._notifyChange();
  }

  maxIndex() {
    return Math.max(0, this.candles.length - (this.plotWidth - Math.min(86, this.plotWidth * .115)) / this.spacing);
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
    this.spacing = Math.max(Math.min(2, this.plotWidth / Math.max(1, this.candles.length)), Math.min(80, this.spacing * factor));
    this.firstIndex = Math.max(0, Math.min(this.maxIndex(), index - center / this.spacing));
    this.followLive = false;
    this.render();
    this._notifyChange();
  }

  latest() {
    this.followLive = true;
    this.clampViewport();
    this.render();
    this._notifyChange();
  }

  zoomToFit() {
    if (!this.candles.length) return;
    this.spacing = Math.min(80, this.plotWidth / this.candles.length);
    this.verticalScale = 1;
    this.firstIndex = 0;
    this.followLive = false;
    this.render();
    this._notifyChange();
  }

  candleAt(x) {
    return this.candles[Math.floor(this.firstIndex + x / this.spacing)];
  }

  xForIndex(i) { return (i - this.firstIndex + .5) * this.spacing; }

  xForTime(time) {
    return this.xForIndex(barIndex(this.candles, time));
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    const candle = this.candleAt(event.clientX - rect.left);
    if (!candle || !this.frame) return null;
    const y = Math.max(0, Math.min(this.priceBottom, event.clientY - rect.top));
    let price = this.priceForY(y);
    if (this.prefs.magnet || event.shiftKey) {
      price = [candle.open, candle.high, candle.low, candle.close].sort(
        (a,b) => Math.abs(this.yForPrice(a) - y) - Math.abs(this.yForPrice(b) - y))[0];
    }
    return { time: candle.time, price };
  }

  priceLabel(price) {
    return this.frame.scaleMode === 'percentage' ? number((price / this.frame.base - 1) * 100) + '%' : number(price);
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
      const state = JSON.parse(localStorage.getItem(this._storageKey()));
      if (!state) return;
      if (Object.hasOwn(CHART_TYPES, state.chartType)) {
        // Older Terminal builds labeled open/close ticks simply "Bars".
        const legacyBars = this.terminal && state.chartType === 'bars' && !state.ohlcSelected;
        this.chartType = legacyBars ? CHART_TYPES.candle : state.chartType;
      }
      if (Object.hasOwn(SCALE_MODES, state.scaleMode)) this.scaleMode = state.scaleMode;
      if (state.spacing >= 2 && state.spacing <= 80) this.spacing = Number(state.spacing);
      if (state.padding >= 0 && state.padding <= 1) this.padding = Number(state.padding);
      this.prefs = preferences(state.prefs);
      if (this.terminal) {
        for (const key of Object.keys(defaults)) {
          if (typeof state.indicators?.[key] === 'boolean') this.indicators[key] = state.indicators[key];
        }
        this.savedIndicators = { ...this.indicators };
      }
    } catch { /* Storage may be unavailable or hold an older record. */ }
  }

  commitSettings() {
    this._savePersistedState();
    this.render();
    this._notifyChange();
    this.uiUpdate?.();
  }

  _savePersistedState() {
    try {
      localStorage.setItem(this._storageKey(), JSON.stringify({
        prefs: this.prefs,
        indicators: this.indicators,
        chartType: this.chartType,
        ohlcSelected: this.chartType === CHART_TYPES.bars,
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

  listen(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    this.listeners.push(() => target.removeEventListener(event, handler, options));
  }

  bindEvents() { bindInput(this); }

  draw(item, draft = false) { paintDrawing(this, item, draft); }

  drawFibonacci(item, x1, y1, x2, y2, draft = false) {
    this.draw({ ...item, type: 'fibonacci' }, draft);
  }

  drawSeries(points, color) { series(this, points, color); }

  drawArea(points, color) { series(this, points, color, this.frame.y, null, this.priceBottom); }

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

  render() { paint(this); }

  drawCursor() { crosshair(this); }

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

  destroy() {
    this.resizeObserver.disconnect();
    this.listeners.splice(0).forEach(remove => remove());
  }
}
