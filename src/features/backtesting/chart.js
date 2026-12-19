// Research chart: extends the existing TerminalChart (zoom, pan, crosshair,
// OHLC data window, volume, drawing tools) with strategy overlays, trade
// markers and stop/target levels. It does not change TerminalChart itself.
import { TerminalChart } from '#components/charts/TerminalChart.js';
import { LineChart } from '#components/charts/LineChart.js';

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const DEFAULT_TIME = value => new Date(value * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** LineChart with a custom value formatter (LineChart itself formats fractions as % or currency). */
export class SeriesChart extends LineChart {
  constructor(canvas, formatter = null) { super(canvas); this.formatter = formatter; }
  format(value) { return this.formatter ? this.formatter(value) : super.format(value); }
}

export const OVERLAY_COLORS = ['#6F9BD2', '#D6A03F', '#B0B6BE', '#C48BB4', '#5FB3B3', '#D9895A'];

export class ResearchChart extends TerminalChart {
  constructor(canvas, dataWindow) {
    super(canvas, dataWindow);
    this.indicators = { ema9: false, ema21: false, vwap: false, volume: true, profile: false };
    this.overlays = [];   // [{ label, values: number[]|null[], color, dashed? }]
    this.trades = [];     // engine trades (indices refer to this.candles)
    this.levels = [];     // [{ price, color, label }]
    this.cursorLine = null; // replay cursor marker (time)
  }

  /** Date-only labels for daily/weekly/monthly bars (their timestamp is a session marker, not a time). */
  setDaily(daily) {
    this.formatTime = daily
      ? value => new Date(value * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/New_York' })
      : DEFAULT_TIME;
  }

  setOverlays(overlays) { this.overlays = overlays || []; this.render(); }
  setTrades(trades) { this.trades = trades || []; this.render(); }
  setLevels(levels) { this.levels = levels || []; this.render(); }

  /** Scroll so the first candle at or after `time` is near the left edge. */
  goToTime(time) {
    const index = this.candles.findIndex(candle => candle.time >= time);
    if (index < 0) return false;
    this.followLive = false;
    this.firstIndex = Math.max(0, index - 5);
    this.clampViewport();
    this.render();
    return true;
  }

  xForIndex(index) { return (index - this.firstIndex) * this.spacing + this.spacing / 2; }

  render() {
    super.render();
    if (!this.frame || this.candles.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.plotWidth, this.height);
    ctx.clip();
    for (const overlay of this.overlays) {
      ctx.save();
      if (overlay.dashed) ctx.setLineDash([5, 4]);
      this.drawSeries(overlay.values.map(value => (value === null || value === undefined ? undefined : { value })), overlay.color);
      ctx.restore();
    }
    this.drawTrades(ctx);
    for (const level of this.levels) {
      const y = this.frame.y(level.price);
      if (y < this.frame.pad || y > this.height - 24) continue;
      ctx.strokeStyle = level.color;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotWidth, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = level.color;
      ctx.font = `500 10px ${css('--font-body')}`;
      ctx.fillText(`${level.label} ${level.price.toFixed(2)}`, 8, y - 4);
    }
    ctx.restore();
    this.drawLegend(ctx);
  }

  drawTrades(ctx) {
    if (!this.trades.length) return;
    const { first, last } = this.frame;
    const positive = css('--color-positive');
    const negative = css('--color-negative');
    for (const trade of this.trades) {
      if (trade.exitIndex < first || trade.entryIndex > last) continue;
      const x1 = this.xForIndex(trade.entryIndex);
      const x2 = this.xForIndex(trade.exitIndex);
      const long = trade.side === 'long';
      const win = trade.netPnl >= 0;
      // Stop / target bands for the life of the trade.
      for (const [level, color] of [[trade.stopLevel, negative], [trade.targetLevel, positive]]) {
        if (!level) continue;
        const y = this.frame.y(level);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      // Entry → exit connector.
      const yEntry = this.frame.y(trade.entryPrice);
      const yExit = this.frame.y(trade.exitPrice);
      ctx.strokeStyle = win ? positive : negative;
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.moveTo(x1, yEntry); ctx.lineTo(x2, yExit); ctx.stroke();
      ctx.globalAlpha = 1;
      // Entry marker: violet triangle pointing in the trade direction.
      ctx.fillStyle = css('--color-accent');
      ctx.beginPath();
      if (long) { ctx.moveTo(x1, yEntry + 3); ctx.lineTo(x1 - 6, yEntry + 13); ctx.lineTo(x1 + 6, yEntry + 13); }
      else { ctx.moveTo(x1, yEntry - 3); ctx.lineTo(x1 - 6, yEntry - 13); ctx.lineTo(x1 + 6, yEntry - 13); }
      ctx.closePath(); ctx.fill();
      // Exit marker: square coloured by outcome.
      ctx.fillStyle = win ? positive : negative;
      ctx.fillRect(x2 - 4, yExit - 4, 8, 8);
    }
  }

  drawLegend(ctx) {
    const items = this.overlays.filter(overlay => overlay.label);
    if (!items.length) return;
    ctx.save();
    ctx.font = `500 11px ${css('--font-body')}`;
    let x = 10;
    for (const item of items) {
      ctx.fillStyle = item.color;
      ctx.fillRect(x, 10, 10, 3);
      ctx.fillStyle = css('--color-ink-2');
      ctx.fillText(item.label, x + 14, 15);
      x += ctx.measureText(item.label).width + 30;
    }
    ctx.restore();
  }
}
