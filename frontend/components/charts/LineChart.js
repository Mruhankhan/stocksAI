const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Minimal HiDPI multi-series line chart for equity curves and drawdowns.
 * Series: [{ points: [{ time, value }], color, label, dashed?, fill? }] */
export class LineChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.series = [];
    this.currency = false;
    this.listeners = [];
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(canvas.parentElement);
    this.listen(canvas, 'pointermove', event => {
      const rect = canvas.getBoundingClientRect();
      this.cursorX = event.clientX - rect.left;
      this.render();
    });
    this.listen(canvas, 'pointerleave', () => { this.cursorX = null; this.render(); });
  }

  listen(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    this.listeners.push(() => target.removeEventListener(event, handler, options));
  }

  setData(series, { currency = false } = {}) {
    this.series = series;
    this.currency = currency;
    this.render();
  }

  render() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    if (this.canvas.width !== Math.round(width * ratio) || this.canvas.height !== Math.round(height * ratio)) {
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
    }
    const ctx = this.ctx;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = css('--color-chart');
    ctx.fillRect(0, 0, width, height);
    const points = this.series.flatMap(series => series.points).filter(point => Number.isFinite(point.value));
    if (!points.length) {
      ctx.fillStyle = css('--color-muted');
      ctx.font = `400 12px ${css('--font-body')}`;
      ctx.textAlign = 'center';
      ctx.fillText('No data to display', width / 2, height / 2);
      ctx.textAlign = 'start';
      return;
    }
    let min = Math.min(...points.map(point => point.value));
    let max = Math.max(...points.map(point => point.value));
    if(max===min){
      const margin=Math.max(1,Math.abs(max)*.01);
      min-=margin; max+=margin;
    }
    const range = max - min;
    const pad = 10;
    const plotWidth = width - 64;
    const times = points.map(point => point.time);
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const timeSpan = maxTime - minTime || 1;
    const x = time => maxTime===minTime ? (plotWidth+pad)/2 : pad + (time - minTime) / timeSpan * (plotWidth - pad);
    const y = value => pad + (1 - (value - min) / range) * (height - pad * 2 - 12);
    // Gridlines + value axis.
    ctx.font = `400 10px ${css('--font-mono')}`;
    ctx.lineWidth = 1;
    for (let index = 0; index <= 4; index += 1) {
      const row = pad + index * (height - pad * 2 - 12) / 4;
      ctx.strokeStyle = css('--grid-line');
      ctx.beginPath(); ctx.moveTo(0, row); ctx.lineTo(plotWidth, row); ctx.stroke();
      const value = max - index * range / 4;
      ctx.fillStyle = css('--chart-axis');
      ctx.fillText(this.format(value), plotWidth + 6, row + 3);
    }
    // Time axis labels (first / middle / last).
    ctx.fillStyle = css('--chart-axis');
    const formatDay = time => new Date(time * 1000).toLocaleDateString([], { timeZone:'UTC', month: 'short', day: 'numeric', year: '2-digit' });
    const shortRange=maxTime-minTime<86400;
    const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'UTC'});
    const labels=[minTime,(minTime+maxTime)/2,maxTime].map(t=>shortRange?clock.format(t*1000):formatDay(t));
    ctx.save();
    if(new Set(labels).size<3 || plotWidth-pad<3*Math.max(...labels.map(t=>ctx.measureText(t).width))+16){
      ctx.textAlign='center';
      ctx.fillText(formatDay(minTime),(plotWidth+pad)/2,height-2);
    }else labels.forEach((label,i)=>{
      ctx.textAlign=['left','center','right'][i];
      ctx.fillText(label,pad+(plotWidth-pad)*i/2,height-2);
    });
    ctx.restore();
    for (const series of this.series) {
      const visible = series.points.filter(point => Number.isFinite(point.value));
      if (!visible.length) continue;
      if(maxTime===minTime){
        ctx.fillStyle=series.color;
        ctx.beginPath();ctx.arc(x(minTime),y(visible.at(-1).value),3,0,Math.PI*2);ctx.fill();
        continue;
      }
      ctx.beginPath();
      visible.forEach((point, index) => {
        const px = x(point.time);
        const py = y(point.value);
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = series.color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(series.dashed ? [5, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      if (series.fill) {
        ctx.globalAlpha = 0.14;
        ctx.lineTo(x(visible.at(-1).time), y(min));
        ctx.lineTo(x(visible[0].time), y(min));
        ctx.closePath();
        ctx.fillStyle = series.color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    // Crosshair with nearest value of the first series.
    if (this.cursorX != null && this.cursorX <= plotWidth) {
      const primary = this.series[0]?.points.filter(point => Number.isFinite(point.value)) || [];
      if (primary.length > 1) {
        const time = minTime + Math.max(0, Math.min(1, (this.cursorX - pad) / (plotWidth - pad))) * timeSpan;
        const nearest = primary.reduce((best, point) => (Math.abs(point.time - time) < Math.abs(best.time - time) ? point : best), primary[0]);
        ctx.strokeStyle = css('--chart-crosshair');
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(x(nearest.time), 0); ctx.lineTo(x(nearest.time), height); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = css('--color-ink');
        ctx.fillText(`${formatDay(nearest.time)} · ${this.format(nearest.value)}`, Math.min(plotWidth - 110, Math.max(pad, x(nearest.time) - 50)), 12);
      }
    }
  }

  format(value) {
    return this.currency
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value)
      : `${(value * 100).toFixed(1)}%`;
  }

  destroy() { this.resizeObserver.disconnect(); this.listeners.forEach(remove => remove()); }
}
