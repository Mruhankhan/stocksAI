import { studies, overlays, labels, paneLayout, palette } from './chart-studies.js';
import { nyDate } from '#lib/quant/time.js';

export const dash = style => style === 'dash' ? [6, 4] : style === 'dot' ? [2, 3] : [];
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const sessionDate = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' });
const date = new Intl.DateTimeFormat([], { timeZone:'UTC', month: 'short', day: 'numeric' });
const num = n => Number.isFinite(n) ? n.toFixed(2) : '—';
const vol = n => Number.isFinite(n) ? compact.format(n) : '—';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function clip(ctx, x, y, width, height) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
}
function line(ctx, color, x, y, x2, y2, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
function text(ctx, value, color, x, y, width = 1000) {
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, Math.max(1, width));
}

function tag(chart, value, color, y) {
  const { ctx, plotWidth, rightMargin, colors } = chart;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(plotWidth + 4, Math.round(y) - 9, rightMargin - 9, 18, 3);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '650 11px ' + chart.mono;
  // Keep tag text readable even with a custom dark swatch.
  const rgb = ctx.fillStyle.slice(1).match(/../g)?.map(x => parseInt(x, 16)) || [];
  const dark = rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 < 130;
  text(ctx, value, dark ? colors.ink : chart.rail, plotWidth + rightMargin / 2, y + 4, rightMargin - 14);
  ctx.restore();
}

export function series(chart, values, color, y = chart.frame.y, style, fillTo) {
  const { ctx, frame } = chart;
  ctx.save();
  ctx.lineWidth = 1.45;
  ctx.lineJoin = 'round';
  if (style) ctx.setLineDash(dash(style));
  let start, end;
  ctx.beginPath();
  for (let i = frame.first; i < frame.last; i++) {
    const value = values[i]?.value ?? values[i];
    if (!Number.isFinite(value)) { start = undefined; continue; }
    end = chart.xForIndex(i);
    if (start === undefined) { start = end; ctx.moveTo(end, y(value)); }
    else ctx.lineTo(end, y(value));
  }
  ctx.strokeStyle = color;
  ctx.stroke();
  if (Number.isFinite(fillTo) && start !== undefined) {
    ctx.lineTo(end, fillTo);
    ctx.lineTo(start, fillTo);
    ctx.closePath();
    ctx.globalAlpha = .16;
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

function priceSeries(chart) {
  const { ctx, frame: { first, last, y, base }, colors, chartType, data, priceBottom, plotWidth, spacing, ratio } = chart;
  if (chartType === 'line' || chartType === 'area') {
    series(chart, data.close, colors.price, y, null, chartType === 'area' ? priceBottom : undefined);
  } else if (chartType === 'baseline') {
    const mid = y(base);
    for (const [top, height, color] of [[0, mid, colors.up], [mid, priceBottom - mid, colors.down]]) {
      clip(ctx, 0, top, plotWidth, height);
      series(chart, data.close, color, y, null, mid);
      ctx.restore();
    }
    line(ctx, colors.axis, 0, mid, plotWidth, mid, .6);
  } else {
    // Round edges in backing pixels. Center wicks on bodies of matching parity.
    const wick = Math.max(1, Math.round(ratio));
    const width = Math.max(wick, Math.round((spacing * ratio * .76 - wick) / 2) * 2 + wick);
    const pixel = value => Math.round(y(value) * ratio);
    ctx.save();
    ctx.resetTransform();
    for (let i = first; i < last; i++) {
      const bar = chart.candles[i];
      const left = Math.round(chart.xForIndex(i) * ratio - width / 2);
      const center = left + (width - wick) / 2;
      const up = bar.close >= bar.open;
      const color = up ? colors.up : colors.down;
      const high = pixel(bar.high), low = pixel(bar.low);
      const open = pixel(bar.open), close = pixel(bar.close);
      const top = Math.min(open, close), h = Math.abs(open - close);
      ctx.fillStyle = color;
      if(low>high) ctx.fillRect(center, high, wick, low-high);
      if(open===close){
        const tick=Math.max(1,Math.round(1.75*ratio));
        ctx.fillRect(left,open-Math.floor(tick/2),width,tick);
      } else if (chartType === 'bars') {
        ctx.fillRect(left, open, center - left + wick, wick);
        ctx.fillRect(center, close, center - left + wick, wick);
      } else {
        ctx.fillRect(left, top, width, h);
        if (chartType === 'hollow' && up && h > 2 * wick && width > 2 * wick) {
          ctx.fillStyle = colors.background;
          ctx.fillRect(left + wick, top + wick, width - wick * 2, h - wick * 2);
        }
      }
    }
    ctx.restore();
  }
  for (const key of [...overlays, 'upper', 'lower', 'compare']) {
    if (!data[key]) continue;
    const id = ['upper','lower'].includes(key) ? 'bands' : key;
    series(chart, data[key], colors[id], y, chart.prefs.styles[id]);
  }
}

function legend(chart, key, index, top, fields) {
  const { ctx, plotWidth, colors, prefs, data } = chart;
  const name = key === 'compare' ? chart.compareSymbol + ' (normalized)' :
    [labels[key], ...(prefs.periods[key] || [])].join(' ');
  const parts = [[name, colors.ink]];
  for (const field of fields) {
    const value = data[field][index];
    const color = field === 'histogram' ? (value >= 0 ? colors.rising : colors.falling) :
      field === 'smooth' ? colors.signal : colors[field];
    parts.push([['volume','obv'].includes(field) ? vol(value) : num(value), color]);
  }
  let x = 10;
  ctx.save();
  ctx.font = '500 12px ' + chart.body;
  for (const [value, color] of parts) {
    const w = ctx.measureText(value).width;
    if (x + w > plotWidth) break;
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = .83;
    ctx.fillRect(x - 4, top + 3, w + 10, 16);
    ctx.globalAlpha = 1;
    text(ctx, value, color, x, top + 15);
    x += w + 10;
  }
  ctx.restore();
  return parts.map(pair => pair[0]).join(' ');
}

function studyPane(chart, pane, index) {
  const { ctx, frame, colors, plotWidth, data, prefs } = chart;
  const { key, top, height } = pane;
  const bottom = top + height;
  const fields = key === 'macd' ? ['histogram', 'macd', 'signal'] :
    key === 'stochastic' ? ['stochastic', 'smooth'] : [key];
  const bounded = key === 'rsi' || key === 'stochastic';
  let min = 0, max = bounded ? 100 : 0;
  let available = false;
  for (const field of fields) {
    for (let i = frame.first; i < frame.last; i++) {
      const v = data[field][i];
      if (!Number.isFinite(v)) continue;
      if (!bounded && !available && ['atr','obv'].includes(key)) min = max = v;
      min = Math.min(min, v);
      max = Math.max(max, v);
      available = true;
    }
  }
  const y = v => bottom - 2 - (v - min) / (max - min || 1) * Math.max(1, height - 8);
  clip(ctx, 0, top, chart.width, height);
  if (bounded) {
    const low = key === 'rsi' ? 30 : 20;
    ctx.fillStyle = colors[key];
    ctx.globalAlpha = .045;
    ctx.fillRect(0, y(100-low), plotWidth, y(low) - y(100-low));
    ctx.globalAlpha = 1;
    ctx.setLineDash([4, 4]);
    for (const v of [low, 100-low]) {
      line(ctx, colors.axis, 0, y(v), plotWidth, y(v), .4);
      if (height > 42 && Math.abs(y(v) - y(data[key][index])) > 16) text(ctx, v, colors.axis, plotWidth + 10, y(v) + 4);
    }
    ctx.setLineDash([]);
  }
  if (key === 'macd') line(ctx, colors.axis, 0, y(0), plotWidth, y(0), .4);
  clip(ctx, 0, top, plotWidth, height);
  for (const field of fields) {
    if (field !== 'volume' && field !== 'histogram') {
      series(chart, data[field], field === 'smooth' ? colors.signal : colors[field], y, prefs.styles[key]);
      continue;
    }
    const volume = field === 'volume';
    ctx.globalAlpha = volume ? .57 : .9;
    for (let i = frame.first; i < frame.last; i++) {
      const bar = chart.candles[i], v = data[field][i];
      if (!v || !Number.isFinite(v)) continue;
      ctx.fillStyle = volume ? (bar.close >= bar.open ? colors.up : colors.down) : (v >= 0 ? colors.rising : colors.falling);
      const w = Math.max(1, Math.round(chart.spacing * .81));
      ctx.fillRect(Math.round(chart.xForIndex(i) - w / 2), y(0), w, y(v) - y(0));
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  const selected = data[key][index];
  if (!available && plotWidth > 250) {
    text(ctx, key === 'volume' || key === 'obv' ? 'No volume reported' : 'Needs more history', colors.axis, plotWidth - 125, top + 15);
  }
  if (key === 'volume' && max > 0) {
    text(ctx, vol(max), colors.axis, plotWidth + 8, top + 13, chart.rightMargin - 12);
    if (height > 36) text(ctx, vol(max * .5), colors.axis, plotWidth + 8, y(max * .5) + 4);
  } else if (Number.isFinite(selected) && height >= 19) {
    const shown = key === 'macd' && height >= 56 ? fields : [key];
    const tags = shown.filter(f => Number.isFinite(data[f][index])).sort((a,b) => data[b][index] - data[a][index]);
    let prev = top - 9;
    tags.forEach((field, i) => {
      const value = data[field][index];
      const color = field === 'histogram' ? (value >= 0 ? colors.rising : colors.falling) : colors[field];
      const row = clamp(y(value), prev + 18, bottom - 9 - 18 * (tags.length - 1 - i));
      tag(chart, key === 'obv' ? vol(value) : num(value), color, row);
      prev = row;
    });
  }
  const title = legend(chart, key, index, top, fields);
  ctx.restore();
  const divider = chart.hoverPane === key ? colors.price : colors.grid;
  const row = Math.floor(top) + .5;
  line(ctx, divider, 0, row, chart.width, row);
  return title;
}

function axes(chart) {
  const { ctx, plotWidth, priceBottom, colors, frame, candles, spacing } = chart;
  const bottom = chart.height - chart.bottomMargin;
  const count = clamp(Math.floor(priceBottom / 33), 2, 10);
  ctx.textAlign = 'right';
  for (let i = 0; i < count; i++) {
    const y = Math.floor(priceBottom * (i + .5) / count) + .5;
    line(ctx, colors.grid, 0, y, plotWidth, y, .55);
    text(ctx, chart.priceLabel(chart.priceForY(y)), colors.axis, chart.width - 9, y + 4, chart.rightMargin - 13);
  }
  ctx.textAlign = 'center';
  const intraday = candles[1] && candles[1].time - candles[0].time < 86400;
  const step = Math.ceil((intraday ? 72 : 91) / spacing);
  const sessionStep = Math.max(1, Math.floor(8 / spacing));
  let previous = -1;
  for (let i = frame.first; i < frame.last; i++) {
    const x = Math.floor(chart.xForIndex(i)) + .5;
    const seconds = candles[i].time;
    if (x < 0 || x >= plotWidth) continue;
    if (chart.prefs.sessions && intraday && i && i % sessionStep === 0 &&
        nyDate(seconds) !== nyDate(candles[Math.max(0, i - sessionStep)].time)) {
      line(ctx, colors.axis, x, 0, x, bottom, .32);
    }
    if (i % step || x < 27 || x > plotWidth - 28) continue;
    const newDay = previous >= 0 && nyDate(previous) !== nyDate(seconds);
    const label = (!intraday ? date : newDay ? sessionDate : time).format(seconds * 1000);
    line(ctx, colors.grid, x, 0, x, bottom, .48);
    text(ctx, label, colors.axis, x, bottom + 16);
    previous = seconds;
  }
  ctx.textAlign = 'left';
  line(ctx, colors.grid, plotWidth + .5, 0, plotWidth + .5, bottom);
  line(ctx, colors.grid, 0, bottom + .5, chart.width, bottom + .5);
}

export function crosshair(chart) {
  const { frame, cursor, ctx, colors, plotWidth, priceBottom, bottomMargin, height } = chart;
  const hover = cursor && cursor.x >= 0 && cursor.x <= plotWidth && cursor.y >= 0 && cursor.y < height - bottomMargin && chart.candleAt(cursor.x);
  const bar = hover || chart.candles[Math.min(frame.last - 1, Math.floor(chart.firstIndex + plotWidth / chart.spacing - .5))];
  if (!bar) return;
  const ohlc = 'O ' + num(bar.open) + '   H ' + num(bar.high) + '   L ' + num(bar.low) + '   C ' + num(bar.close);
  const stamp = chart.formatTime(bar.time);
  const description = stamp + '  ' + ohlc + '  Vol ' + vol(bar.volume);
  if (chart.dataWindow && (hover || chart.canvas.id !== 'price-chart-2')) {
    const value = hover ? description + (cursor.y < priceBottom ? '  |  ' + chart.priceLabel(chart.priceForY(cursor.y)) : '') :
      chart.terminal ? ohlc : 'Move over the chart to inspect a candle';
    if (chart.dataWindow.textContent !== value) chart.dataWindow.textContent = value;
  }
  chart.canvas.setAttribute('aria-description', [description, ...chart.readout].join(', '));
  if (!hover) return;
  const x = chart.xForTime(bar.time);
  ctx.save();
  clip(ctx,0,0,plotWidth,height-bottomMargin);
  ctx.setLineDash([4, 4]);
  line(ctx, colors.crosshair, x, 0, x, height - bottomMargin);
  line(ctx, colors.crosshair, 0, cursor.y, plotWidth, cursor.y);
  ctx.restore();
  if (cursor.y < priceBottom) tag(chart, chart.priceLabel(chart.priceForY(cursor.y)), colors.ink, clamp(cursor.y, 9, priceBottom - 9));
  const w = Math.min(plotWidth, ctx.measureText(stamp).width + 14);
  const left = clamp(x - w / 2, 0, plotWidth - w);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(left, height - bottomMargin + 1, w, bottomMargin);
  text(ctx, stamp, chart.rail, left + 7, height - 6, w - 14);
  ctx.restore();
}

export function paint(chart) {
  const { canvas, ctx, candles, prefs, indicators } = chart;
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  chart.width = width;
  chart.height = height;
  chart.ratio = ratio;
  chart.rightMargin = width < 460 ? 58 : 71;
  chart.plotWidth = Math.max(1, width - chart.rightMargin);
  if (width < 2 || height < 2) return;
  if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
  const style = getComputedStyle(canvas);
  const colors = chart.colors = palette(style, prefs.theme, prefs.colors);
  chart.body = style.getPropertyValue('--font-body');
  chart.mono = style.getPropertyValue('--font-mono');
  chart.rail = style.getPropertyValue('--color-rail');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '450 11px ' + chart.mono;
  chart.hitRegions = [];
  // Preserve a readable price axis when the chart is short. Restore the
  // configured studies automatically once the pane is tall enough.
  chart.panes = height < 214 ? [] : paneLayout(height - chart.bottomMargin, indicators, prefs.sizes);
  chart.volumeHeight = chart.panes.find(p => p.key === 'volume')?.height || 0;
  chart.priceBottom = chart.panes[0]?.top ?? height - chart.bottomMargin;
  chart.frame = null;
  if (!candles.length || height < 48) return;
  chart.clampViewport();
  const { plotWidth, spacing, priceBottom } = chart;
  const first = Math.max(0, Math.floor(chart.firstIndex));
  const last = Math.min(candles.length, Math.ceil(chart.firstIndex + plotWidth / spacing));
  const visible = candles.slice(first, last);
  if (!visible.length) return;
  const signature = JSON.stringify([indicators, prefs.periods, candles.length, candles.at(-1)]);
  if (chart.cache?.candles !== candles || chart.cache.compare !== chart.compare || chart.cache.signature !== signature) {
    chart.data = studies(candles, indicators, prefs.periods, chart.compare);
    chart.cache = { candles, compare: chart.compare, signature };
  }
  const { data } = chart;
  const base = visible[0].close || 1;
  let min = Infinity, max = -Infinity;
  for (const c of visible) {
    min = Math.min(min, c.low);
    max = Math.max(max, c.high);
  }
  let scaleMode = chart.scaleMode;
  if (scaleMode === 'log' && min <= 0) scaleMode = 'linear';
  const scale = price => scaleMode === 'log' ? Math.log(price) : scaleMode === 'percentage' ? (price - base) * 100 / base : price;
  min = scale(min);
  max = scale(max);
  const range = max - min || Math.max(.001, Math.abs(max) * .001);
  const pad = Math.min(chart.terminal ? 21 : chart.topPad, priceBottom * .14);
  const span = range * (1 + 2 * chart.padding) * chart.verticalScale;
  const center = (max + min) / 2;
  chart.frame = {
    first, last, base, scaleMode, span, min: center - span / 2, max: center + span / 2,
    height: Math.max(1, priceBottom - pad - 4), pad, y: value => chart.yForPrice(value),
  };
  axes(chart);
  clip(ctx, 0, 0, plotWidth, priceBottom);
  priceSeries(chart);
  if (indicators.profile) chart.drawVolumeProfile(visible, first, last);
  if (chart.showLevels) chart.drawSupportResistance();
  chart.drawings.forEach(item => chart.draw(item === chart.editing ? chart.preview : item));
  if (chart.draft) chart.draw(chart.draft, true);
  ctx.restore();
  const close = candles.at(-1).close;
  const row = chart.yForPrice(close);
  if (row > 0 && row < priceBottom) {
    ctx.setLineDash([3, 4]);
    line(ctx, colors.price, 0, row, plotWidth, row, .65);
    ctx.setLineDash([]);
    tag(chart, chart.priceLabel(close), colors.price, clamp(row, 9, priceBottom - 9));
  }
  const hovered = chart.cursor && chart.candleAt(chart.cursor.x);
  const index = hovered ? Math.floor(chart.firstIndex + chart.cursor.x / spacing) :
    clamp(Math.floor(chart.firstIndex + plotWidth / spacing - .5), first, last - 1);
  chart.readout = [];
  if (chart.terminal) {
    let top = 24;
    for (const key of [...overlays, 'compare']) {
      if (!data[key] || top + 19 > priceBottom * .72) continue;
      chart.readout.push(legend(chart, key, index, top, [key]));
      top += 18;
    }
  }
  for (const pane of chart.panes) chart.readout.push(studyPane(chart, pane, index));
  chart.drawCursor();
}
