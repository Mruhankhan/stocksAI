import { LineChart } from '#components/charts/LineChart.js';
import { money } from '../backtesting/ui.js';

const clock=new Intl.DateTimeFormat('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const date=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});
const gold='#f5be41';

// LineChart owns pointer tracking, data updates, canvas observation and cleanup.
export class PaperEquity extends LineChart {
  constructor(panel){
    super(panel.querySelector('#pp-equity'));
    this.range=0;
    const controls=panel.querySelector('.pp-periods');
    this.listen(controls,'click',event=>{
      const button=event.target.closest('button');
      if(!button) return;
      this.range=Number(button.dataset.days);
      for(const b of controls.children) b.setAttribute('aria-pressed',String(b===button));
      this.render();
    });
  }
  render(){
    const {canvas,ctx}=this;
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if(w<140 || h<90) return;
    const scale=Math.min(2,devicePixelRatio||1);
    if(canvas.width!==Math.round(w*scale)) canvas.width=Math.round(w*scale);
    if(canvas.height!==Math.round(h*scale)) canvas.height=Math.round(h*scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.clearRect(0,0,w,h);
    const cutoff=this.range?Date.now()/1000-this.range*86400:0;
    const points=(this.series[0]?.points||[]).filter(p=>p.time>=cutoff&&Number.isFinite(p.value));
    const first=points[0],last=points.at(-1);
    const text=(str,x,y,color='#96a1b0',align='center')=>{
      ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(str,x,y);
    };
    const line=(x,y,a,b,color)=>{
      ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
    };
    ctx.font='11px "JetBrains Mono Variable", monospace';
    ctx.textBaseline='middle';
    if(!last){
      text('No observations in this range',w/2,h/2);
      return;
    }
    const values=points.map(p=>p.value);
    const min=Math.min(...values),max=Math.max(...values);
    const margin=Math.max(.03,(max-min)*.16,max===min?Math.abs(max)*.004:0);
    const lo=min-margin,hi=max+margin;
    const fmt=value=>money(value,hi-lo<50?2:0);
    const left=18,right=w-Math.max(ctx.measureText(fmt(hi)).width,ctx.measureText(fmt(lo)).width)-26;
    const top=18,bottom=h-34,span=last.time-first.time;
    const x=p=>span?left+(p.time-first.time)*(right-left)/span:(left+right)/2;
    const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
    const ny=Math.max(2,Math.min(8,2*Math.floor((bottom-top)/85)));
    for(let i=0;i<=ny;i++){
      const v=lo+(hi-lo)*i/ny;
      const row=Math.round(y(v))+.5;
      line(left,row,right+6,row,'#222a34');
      text(fmt(v),w-10,row,'#99a4b3','right');
    }
    const nx=Math.max(1,Math.min(9,Math.floor((right-left)/107),span>=86400?Math.floor(span/86400):span));
    for(let i=0;i<=nx;i++){
      const t=first.time+span*i/nx;
      const col=Math.round(left+(right-left)*i/nx)+.5;
      line(col,top,col,bottom,'#1b222c');
      if(span){
        const label=span/nx>=86400?date.format(t*1000):clock.format(t*1000);
        text(label,col,h-14,'#96a1b0',i===0?'left':i===nx?'right':'center');
      }
    }
    if(span){
      ctx.beginPath();
      for(const p of points) ctx.lineTo(x(p),y(p.value));
      ctx.strokeStyle=gold;ctx.lineWidth=1.8;ctx.stroke();ctx.lineWidth=1;
      ctx.lineTo(right,bottom);ctx.lineTo(left,bottom);ctx.closePath();
      const fill=ctx.createLinearGradient(0,y(max),0,bottom);
      fill.addColorStop(0,'#f5be4128');fill.addColorStop(1,'#f5be4101');
      ctx.fillStyle=fill;ctx.fill();
    } else {
      const cx=x(last),cy=y(last.value);
      ctx.fillStyle='#0b0f15';
      ctx.fillRect(cx-102,cy-62,204,106);
      ctx.font='500 12px system-ui';
      text('Recorded balance',cx,cy-46);
      ctx.font='600 20px "JetBrains Mono Variable", monospace';
      text(money(last.value,2),cx,cy-23,'#f2f5fa');
      ctx.font='12px system-ui';
      text('Waiting for the next update',cx,cy+24);
      text(date.format(last.time*1000)+' · '+clock.format(last.time*1000),x(last),h-14);
    }
    const hover=this.cursorX!=null && this.cursorX>=left && this.cursorX<=right && span;
    const mark=hover?points.reduce((a,b)=>Math.abs(x(a)-this.cursorX)<Math.abs(x(b)-this.cursorX)?a:b,last):last;
    const px=x(mark),py=y(mark.value);
    if(hover){
      ctx.setLineDash([3,4]);
      line(left,py,right,py,'#8d99a9');line(px,top,px,bottom,'#8d99a9');
      ctx.setLineDash([]);
      const label=date.format(mark.time*1000)+'  '+clock.format(mark.time*1000)+'   '+money(mark.value,2);
      const width=ctx.measureText(label).width+22;
      const tx=Math.max(3,Math.min(w-width-3,px-width/2)),ty=py<55?py+12:py-40;
      ctx.fillStyle='#252d38';ctx.fillRect(tx,ty,width,28);
      text(label,tx+width/2,ty+14,'#fff');
    }
    ctx.beginPath();ctx.arc(px,py,4,0,2*Math.PI);ctx.fillStyle=gold;ctx.fill();
    canvas.setAttribute('aria-label','Account equity '+money(last.value,2)+' · '+points.length+' observations');
  }
}
