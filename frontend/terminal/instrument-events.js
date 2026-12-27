import {dataset} from '#services/instrument-data.js';
import {add,button,select,sourcePanel,evidence,facts,format,link,localTime,notice,finite,pct,table} from './instrument-ui.js';

const dates=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const monthFormat=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
const keyOf=d=>d.toISOString().slice(0,10);
const importance=['High','Medium','Low'];
const newMonth=(d,n)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n,1));

export function isUpcoming(event,now=new Date()){
  if(event.time && Number.isFinite(Date.parse(event.time))) return Date.parse(event.time)>=+now;
  return event.date>=dates.format(now);
}

function timeline(parent,records) {
  for(const event of records) {
    const item=add(parent,'details',null,'inst-event-row');
    const summary=add(item,'summary');
    const stamp=add(summary,'time',event.date);
    stamp.dateTime=event.date;
    add(summary,'strong',event.name);
    const details=[event.type==='Economic'?event.impact:event.type,event.country,event.importance];
    if(finite(event.amount)) details.push(format(event.amount),event.currency);
    if(finite(event.numerator)&&finite(event.denominator)) details.push(event.numerator+' for '+event.denominator);
    if(event.actual!=null) details.push('Actual '+format(event.actual));
    if(event.forecast!=null) details.push('Est. '+format(event.forecast));
    add(summary,'small',details.filter(Boolean).join(' · '));
    if(event.description && event.description!==event.name) add(item,'p',event.description);
    const time=event.time?localTime(event.time):'Time not published';
    add(item,'p',time);
    if(event.zone && event.time) add(item,'small','Source time · '+event.time.slice(11,16)+' '+event.zone);
    if(event.type==='IPO' && event.estimate) add(item,'small','Estimated date');
    if(event.importanceSource) add(item,'small','Importance reflects the '+event.importanceSource.toLowerCase()+'.');
    if(['Economic','Earnings'].includes(event.type)) {
      const formatValue=v=>v==null?'Unavailable':format(v)+(event.unit?' '+event.unit:'');
      const eps=event.type==='Earnings'?'EPS ':'';
      facts(item,[[eps+'Previous',formatValue(event.previous)],[eps+'Forecast',formatValue(event.forecast)],
        [eps+'Actual',formatValue(event.actual)],...(eps?[
          ['Revenue estimate',formatValue(event.revenueForecast)],['Revenue actual',formatValue(event.revenueActual)]
        ]:[])]);
    }
    add(item,'p',(event.related||[]).join(' · '));
    link(item,event.schedule?'Release source ↗':event.provider+' ↗',event.url);
    if(event.schedule) link(item,'Schedule adapted from the New York Fed ↗',event.schedule);
    add(item,'small','Retrieved '+localTime(event.fetched));
  }
}

function mountReadings(parent,refresh) {
  const block=add(parent,'details',null,'inst-readings');
  add(block,'summary','Latest US economic readings');
  block.ontoggle=async()=>{
    if(!block.open || block.childElementCount>1) return;
    const pending=notice(block,'loading');
    const data=await dataset('','readings',{refresh});
    pending.remove();
    if(data.status!=='ok') return evidence(block,data);
    const display=(value,unit)=>unit==='thousand'?(finite(value)?format(value)+'K':'—'):pct(value,unit==='MoM');
    const grid=table(block,['Indicator','Prior','Latest'],data.rows.map(r=>[
      r.name,display(r.previous,r.unit),display(r.actual,r.unit)]));
    data.rows.forEach((r,i)=>{
      const label=grid.tBodies[0].rows[i].cells[0];
      link(label,r.asOf+' ↗',r.url);
    });
    add(block,'p','Seasonally adjusted. Prices show monthly changes, payrolls show the monthly change in jobs, and unemployment shows the rate. Months refer to observations, including revisions.');
    evidence(block,data,'Bureau of Labor Statistics');
  };
}

export function mountEvents(host,symbol='',asset='',refresh=false) {
  const corporate=['stock','etf'].includes(asset);
  const controls=add(host,'div',null,'inst-controls');
  let events=[],mode='Timeline',scope='All events',impact='All categories',level='Any importance';
  const today=dates.format(new Date());
  let cursor=newMonth(new Date(today+'T00:00:00Z'),0),day=null,limit=14;
  const reset=()=>{limit=14;day=null;render();};
  select(controls,'Event view',['Timeline','Upcoming','Historical','Calendar'],mode,v=>{mode=v;reset();});
  if(corporate) select(controls,'Event scope',['All events',symbol,'Economic'],scope,v=>{scope=v;reset();});
  const category=select(controls,'Event category',[impact],impact,v=>{impact=v;reset();});
  select(controls,'Importance',[level,...importance],level,v=>{level=v;reset();});
  const meta=add(host,'div');
  sourcePanel(meta,()=>{host.replaceChildren();mountEvents(host,symbol,asset,true);});
  mountReadings(meta,refresh);
  const content=add(host,'div',null,'inst-timeline');
  let waiting=corporate?2:1;

  function calendar(rows) {
    const header=add(content,'div',null,'inst-month');
    button(header,'‹',()=>{cursor=newMonth(cursor,-1);reset();},'Previous month');
    button(header,monthFormat.format(cursor),()=>{cursor=newMonth(new Date(today+'T00:00:00Z'),0);reset();},'Current month');
    button(header,'›',()=>{cursor=newMonth(cursor,1);reset();},'Next month');
    const grid=add(content,'div',null,'inst-calendar');
    for(const name of ['Su','Mo','Tu','We','Th','Fr','Sa']) add(grid,'small',name);
    const end=newMonth(cursor,1);
    for(let i=0;i<cursor.getUTCDay();i++) add(grid,'span');
    for(const date=new Date(cursor);date<end;date.setUTCDate(date.getUTCDate()+1)) {
      const key=keyOf(date);
      const count=rows.filter(r=>r.date===key).length;
      const control=button(grid,String(date.getUTCDate()),()=>{day=key===day?null:key;render();},key+' · '+count+' events');
      control.setAttribute('aria-pressed',String(day===key));
      if(key===today) control.setAttribute('aria-current','date');
      if(count) control.className='has-event';
    }
    return rows.filter(r=>day?r.date===day:r.date.startsWith(keyOf(cursor).slice(0,7)));
  }

  function render() {
    content.replaceChildren();
    if(waiting && !events.length) return notice(content,'loading');
    const rows=events.filter(e=>
      (scope==='All events'||(scope==='Economic')===(e.type==='Economic')) &&
      (impact==='All categories'||(e.impact||e.type)===impact) &&
      (level==='Any importance'||e.importance===level))
      .sort((a,b)=>(a.time||a.date).localeCompare(b.time||b.date));
    const todayDate=new Date();
    const future=rows.filter(e=>isUpcoming(e,todayDate));
    const past=rows.filter(e=>!isUpcoming(e,todayDate)).reverse();
    const groups=mode==='Calendar'?[['Calendar',calendar(rows)]]:mode==='Timeline'?
      [['Upcoming',future.slice(0,4)],['Historical',past]]:[[mode,mode==='Upcoming'?future:past]];
    if(!groups.some(([,list])=>list.length)){
      if(waiting) return notice(content,'loading');
      notice(content,'empty',events.length?'No events match your filters.':'No events available.');
      button(content,'Reset filters',()=>{
        mode='Timeline';scope='All events';impact='All categories';level='Any importance';
        for(const el of controls.querySelectorAll('select')) el.selectedIndex=0;
        cursor=newMonth(new Date(today+'T00:00:00Z'),0);
        reset();
      });
      return;
    }
    for(const [name,list] of groups) {
      if(!list.length) continue;
      add(content,'h4',name);
      timeline(content,list.slice(0,limit));
      if(list.length>limit) button(content,'Show more',()=>{limit+=14;render();});
    }
  }

  function receive(data,label) {
    waiting--;
    events.push(...(data.rows||[]));
    const seen=new Set([...category.options].map(o=>o.value));
    for(const value of new Set(events.map(e=>e.impact||e.type))) {
      if(!seen.has(value)) add(category,'option',value);
    }
    const source=evidence(add(meta,'div'),{...data,asOf:null},label);
    if(data.rows.some(r=>r.schedule)) link(source,'New York Fed · terms of use ↗','https://www.newyorkfed.org/privacy/termsofuse');
    render();
  }
  render();
  if(corporate) dataset(symbol,'events',{asset,refresh}).then(data=>receive(data,symbol+' events'));
  dataset('','economic',{refresh}).then(data=>receive(data,'US economic calendar'));
}
