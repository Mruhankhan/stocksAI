import { dash } from './chart-render.js';

export const tools = {
  cursor: 'Select & pan', trend: 'Trend line', level: 'Horizontal line', vertical: 'Vertical line',
  ray: 'Ray', extended: 'Extended line', channel: 'Parallel channel', fibonacci: 'Fibonacci',
  box: 'Rectangle', ellipse: 'Ellipse', brush: 'Brush', arrow: 'Arrow', text: 'Text',
  measure: 'Price range', duration: 'Time range',
};

// Binary search lets a time anchor fall inside a coarser bar without changing
// its persisted timestamp. Offscreen anchors are clipped by the price pane.
export function barIndex(candles, time) {
  let lo = 0, hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  if (candles[lo]?.time === time) return lo;
  if (!lo) return -1;
  if (lo === candles.length) return lo;
  const prev = candles[lo - 1].time;
  return lo - 1 + (time - prev) / (candles[lo].time - prev);
}

export function paintDrawing(chart, item, draft) {
  if (item.hidden || !item.points?.length) return;
  const { ctx, colors, plotWidth, priceBottom } = chart;
  const points = item.points.map(p => ({ x: chart.xForTime(p.time), y: chart.yForPrice(p.price) }));
  const [a, b = a, c] = points;
  const dx = b.x - a.x, dy = b.y - a.y;
  const path = new Path2D();
  const segment = (x, y, toX, toY) => { path.moveTo(x, y); path.lineTo(toX, toY); };
  const color = item.color || colors.price;
  const active = item === chart.selection || item === chart.preview;
  const hover = item === chart.hover;
  const { type } = item;
  const handles = type === 'brush' ? [0, points.length - 1] : points.map((_, i) => i);
  ctx.save();
  ctx.globalAlpha = item.opacity ?? 1;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = (item.width || 1.5) + (hover ? .65 : 0);
  ctx.font = '500 12px ' + chart.body;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash(item.style));
  let filled = false;
  if (type === 'level') {
    segment(0, a.y, plotWidth, a.y);
    ctx.fillText(item.points[0].price.toFixed(2), 9, a.y - 5);
  } else if (type === 'vertical') {
    segment(a.x, 0, a.x, priceBottom);
  } else if (type === 'text') {
    const note = item.text || 'Note';
    ctx.font = '500 ' + (10 + (item.width || 1.5) * 2) + 'px ' + chart.body;
    ctx.fillText(note, a.x + 5, a.y - 5);
    path.rect(a.x, a.y - 23, ctx.measureText(note).width + 9, 24);
    filled = true;
  } else if (type === 'box' || type === 'ellipse') {
    if (type === 'box') path.rect(a.x, a.y, dx, dy);
    else path.ellipse(a.x + dx / 2, a.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
    filled = true;
  } else if (type === 'brush') {
    path.moveTo(a.x, a.y);
    for (const p of points) path.lineTo(p.x, p.y);
  } else if (type === 'channel') {
    const offset = c ? c.y - a.y - (dx ? dy * (c.x - a.x) / dx : 0) : item.offset || -32;
    path.moveTo(a.x, a.y);
    path.lineTo(b.x, b.y);
    path.lineTo(b.x, b.y + offset);
    path.lineTo(a.x, a.y + offset);
    path.closePath();
    segment(a.x, a.y + offset / 2, b.x, b.y + offset / 2);
    filled = true;
  } else if (type === 'fibonacci') {
    ctx.font = '500 11px ' + chart.body;
    for (const level of item.levels || [0, .236, .382, .5, .618, .786, 1]) {
      const price = item.points[0].price + level * ((item.points[1]?.price ?? item.points[0].price) - item.points[0].price);
      const y = chart.yForPrice(price);
      const right = Math.max(a.x, b.x);
      const caption = level + '  (' + price.toFixed(2) + ')';
      const w = ctx.measureText(caption).width;
      const x = Math.min(right + 5, plotWidth - w - 5);
      segment(Math.min(a.x, b.x), y, right, y);
      ctx.fillStyle = colors.background;
      ctx.fillRect(x - 2, y - 7, w + 5, 14);
      ctx.fillStyle = color;
      ctx.fillText(caption, x, y + 4);
    }
  } else if (type === 'ray' || type === 'extended') {
    const length = 2 * (plotWidth + priceBottom + Math.abs(a.x) + Math.abs(a.y)) / (Math.hypot(dx, dy) || 1);
    const back = type === 'ray' ? 0 : length;
    segment(a.x - dx * back, a.y - dy * back, a.x + dx * length, a.y + dy * length);
  } else if (type === 'measure' || type === 'duration') {
    path.rect(a.x, a.y, dx, dy);
    filled = true;
    const [start, end = start] = item.points;
    const diff = end.price - start.price;
    const seconds = Math.abs(end.time - start.time);
    const duration = seconds >= 86400 ? (seconds / 86400).toFixed(2) + ' days' : (seconds / 60).toFixed(1) + ' min';
    const caption = type === 'duration' ? Math.round(Math.abs(dx) / chart.spacing) + ' bars  ' + duration :
      diff.toFixed(2) + (start.price ? '  (' + (100 * diff / start.price).toFixed(2) + '%)' : '');
    ctx.fillText(caption, Math.min(a.x, b.x), Math.min(a.y, b.y) - 6);
  } else {
    segment(a.x, a.y, b.x, b.y);
    if (type === 'arrow') {
      const angle = Math.atan2(dy, dx);
      for (const d of [-.48, .48]) segment(b.x, b.y, b.x - 11 * Math.cos(angle + d), b.y - 11 * Math.sin(angle + d));
    }
  }
  if (type !== 'text') {
    ctx.stroke(path);
    if (filled) { ctx.globalAlpha *= .1; ctx.fill(path); }
  }
  if ((active || hover || draft) && !item.locked) {
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([]);
    ctx.fillStyle = colors.background;
    for (const index of handles) {
      const p = points[index];
      ctx.beginPath();
      ctx.arc(p.x, p.y, active ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
  if (!draft) chart.hitRegions.push({ item, path, points, handles, filled });
}

function hit(chart, x, y, radius) {
  const { ctx, hitRegions } = chart;
  ctx.save();
  ctx.resetTransform();
  ctx.lineWidth = radius * 2;
  try {
    for (let i = hitRegions.length - 1; i >= 0; i--) {
      const { item, handles, path, points, filled } = hitRegions[i];
      const anchor = handles.find(j => Math.hypot(points[j].x - x, points[j].y - y) <= radius + 2);
      if (anchor !== undefined || ctx.isPointInStroke(path, x, y) || (filled && ctx.isPointInPath(path, x, y))) {
        return { item, anchor };
      }
    }
  } finally { ctx.restore(); }
}

export class DrawingEditor {
  constructor(chart) {
    this.chart = chart;
    this.past = [];
    this.future = [];
  }

  select(item) {
    this.chart.selection = item;
    this.chart.uiUpdate?.();
    this.chart.render();
  }

  reset() {
    this.past = [];
    this.future = [];
    this.chart.selection = this.chart.hover = null;
    this.chart.uiUpdate?.();
  }

  record(before) {
    this.past.push(before);
    if (this.past.length > 60) this.past.shift();
    this.future = [];
  }

  apply(items, selection) {
    const chart = this.chart;
    chart.drawings = items;
    chart.onDrawingsChange?.(items);
    chart._notifyChange();
    this.select(selection ? chart.drawings.find(d => d.id === selection.id) : null);
  }

  undo(redo = false) {
    const from = redo ? this.future : this.past;
    if (!from.length) return;
    (redo ? this.past : this.future).push(this.chart.drawings.slice());
    this.apply(from.pop());
  }

  update(changes, item = this.chart.selection) {
    if (!item || (item.locked && changes?.locked !== false && changes?.hidden === undefined)) return;
    const list = this.chart.drawings;
    if (!list.includes(item)) return;
    this.record(list.slice());
    const next = changes && { ...item, ...changes };
    this.apply(list.map(d => d === item ? next : d).filter(Boolean), next?.hidden ? null : next);
  }

  create(item) {
    const chart = this.chart;
    const before = chart.drawings.slice();
    if (item.type === 'text' && !item.text && chart.onTextPoint) chart.onTextPoint(item.points[0]);
    else if (chart.onDrawing) chart.onDrawing(item);
    else this.apply([...before, { ...item, id: crypto.randomUUID() }]);
    if (chart.drawings.length <= before.length) return;
    this.record(before);
    if (chart.terminal) {
      chart.tool = 'cursor';
      chart.uiTool?.('cursor');
    }
    this.select(chart.drawings.at(-1));
    chart._notifyChange();
  }

  duplicate(item = this.chart.selection) {
    if (!item) return;
    this.create({ ...item, locked: false, hidden: false, id: crypto.randomUUID(),
      points: item.points.map(p => ({ ...p, price: this.chart.priceForY(this.chart.yForPrice(p.price) + 12) })) });
  }
}

export function bindInput(chart) {
  const { canvas, editor } = chart;
  const on = (...args) => chart.listen(canvas, ...args);
  const local = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const divider = (y, radius) => chart.panes.find(p => Math.abs(p.top - y) <= radius);
  let drag;
  const pointers = new Map();
  const span = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  let previousSpan;
  const cancel = () => {
    drag = chart.preview = chart.editing = chart.draft = null;
    chart.dragging = false;
    chart.render();
  };
  chart.cancelGesture = cancel;
  on('pointerdown', event => {
    if (event.button !== 0 || !chart.frame) return;
    canvas.focus({ preventScroll: true });
    const { x, y } = local(event);
    const radius = event.pointerType === 'touch' ? 11 : 5;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x, y });
    if (pointers.size > 1) {
      cancel();
      previousSpan = span();
      return;
    }
    const pane = divider(y, radius);
    const point = chart.point(event);
    drag = { x, y, index: chart.firstIndex, vertical: chart.verticalScale, spacing: chart.spacing };
    if (pane) {
      drag.pane = pane;
      drag.above = chart.panes[chart.panes.indexOf(pane) - 1];
    } else if (y >= chart.height - chart.bottomMargin) drag.time = true;
    else if (x >= chart.plotWidth) drag.price = true;
    else if (y < chart.priceBottom && chart.tool !== 'cursor' && tools[chart.tool] && point) {
      const type = chart.tool;
      const item = { type, points: [point], color: chart.colors.price };
      if (['level','vertical','text'].includes(type)) {
        drag = null;
        editor.create(item);
      } else {
        item.points.push(point);
        chart.draft = item;
      }
    } else {
      const region = chart.terminal && y < chart.priceBottom && hit(chart, x, y, radius);
      editor.select(region?.item);
      if (region) {
        if (region.item.locked) { drag = null; return; }
        chart.preview = chart.editing = region.item;
        drag.anchor = region.anchor;
      } else chart.dragging = true;
    }
  });

  on('pointermove', event => {
    const { x, y } = chart.cursor = local(event);
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x, y });
    if (pointers.size > 1) {
      const [a, b] = pointers.values();
      const next = span();
      if (previousSpan && next) chart.zoom(next / previousSpan, (a.x + b.x) / 2);
      previousSpan = next;
      return;
    }
    if (!chart.frame) return;
    if (!drag) {
      chart.hoverPane = divider(y, 5)?.key;
      chart.hover = chart.terminal && y < chart.priceBottom && chart.tool === 'cursor' && hit(chart, x, y, 5)?.item;
      canvas.style.cursor = chart.hoverPane ? 'ns-resize' : y > chart.height - chart.bottomMargin ? 'ew-resize' :
        x >= chart.plotWidth ? 'ns-resize' : chart.hover ? (chart.hover.locked ? 'pointer' : 'move') :
        chart.tool === 'cursor' ? 'crosshair' : 'copy';
      chart.render();
      return;
    }
    const dx = x - drag.x, dy = y - drag.y;
    if (drag.pane) {
      const h = chart.height - chart.bottomMargin;
      const above = drag.above?.height ?? drag.pane.top;
      const delta = Math.min(drag.pane.height - 30, Math.max((drag.above ? 30 : h * .3) - above, dy));
      chart.prefs.sizes[drag.pane.key] = (drag.pane.height - delta) / h;
      if (drag.above) chart.prefs.sizes[drag.above.key] = (above + delta) / h;
    } else if (drag.price) {
      chart.verticalScale = Math.max(.15, Math.min(10, drag.vertical * Math.exp(dy * .009)));
    } else if (drag.time) {
      chart.zoom(drag.spacing * Math.exp(dx * .006) / chart.spacing, chart.plotWidth * .8);
      return;
    } else if (chart.draft) {
      const point = chart.point(event);
      if (!point) return;
      const { points, type } = chart.draft;
      if (type === 'brush') points.push(point);
      else points[1] = point;
      if (type === 'channel') {
        points[2] = { time: points[0].time, price: chart.priceForY(drag.y + (drag.y > 34 ? -28 : 28)) };
      }
    } else if (chart.editing) {
      const { points } = chart.editing;
      const indices = points.map(p => Math.round(barIndex(chart.candles, p.time)));
      let steps = Math.round(dx / chart.spacing);
      for (const index of indices) steps = Math.min(chart.candles.length - index - 1, Math.max(-index, steps));
      chart.preview = { ...chart.editing, points: points.map((p, i) => {
        if (drag.anchor !== undefined) return i === drag.anchor ? chart.point(event) || p : p;
        return {
          time: steps ? chart.candles[indices[i] + steps]?.time ?? p.time : p.time,
          price: chart.priceForY(chart.yForPrice(p.price) + dy),
        };
      }) };
    } else if (chart.dragging) {
      chart.followLive = false;
      chart.firstIndex = drag.index - dx / chart.spacing;
      chart.clampViewport();
    }
    chart.render();
  });
  on('pointerup', event => {
    pointers.delete(event.pointerId);
    if (!drag) return;
    const { draft, preview, editing } = chart;
    const changed = drag.pane || drag.price || chart.dragging;
    drag = chart.draft = chart.editing = chart.preview = null;
    chart.dragging = false;
    if (draft) {
      const [a, b] = draft.points;
      if (draft.points.length > 2 || a.time !== b.time || a.price !== b.price) editor.create(draft);
    } else if (editing && preview !== editing) editor.update(preview, editing);
    if (changed) chart.commitSettings();
    chart.render();
  });
  on('pointercancel', event => { pointers.delete(event.pointerId); cancel(); });
  on('pointerleave', () => {
    if (drag) return;
    chart.cursor = chart.hover = chart.hoverPane = null;
    chart.render();
  });
  on('wheel', event => {
    event.preventDefault();
    if (!drag) chart.zoom(Math.exp(-event.deltaY * .001), Math.min(chart.plotWidth, event.offsetX));
  }, { passive: false });
  on('dblclick', event => {
    if (event.offsetX > chart.plotWidth) { chart.verticalScale = 1; chart.render(); }
    else if (event.offsetY > chart.height - chart.bottomMargin) chart.zoomToFit();
  });
  on('keydown', event => {
    const key = event.key.toLowerCase();
    if (key === 'escape') { cancel(); chart.tool = 'cursor'; chart.uiTool?.('cursor'); editor.select(null); }
    else if ((event.ctrlKey || event.metaKey) && ['z','y'].includes(key)) editor.undo(key === 'y' || event.shiftKey);
    else if (key === 'delete' || key === 'backspace') editor.update(null);
    else if (key === 'arrowleft') chart.pan(-5);
    else if (key === 'arrowright') chart.pan(5);
    else if (key === '+' || key === '=') chart.zoom(1.15);
    else if (key === '-') chart.zoom(.87);
    else if (key === '0') chart.zoomToFit();
    else if (key === 'home' || key === 'end') chart.latest();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
}
