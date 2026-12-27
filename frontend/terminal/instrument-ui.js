import { statusText } from '#services/instrument-data.js';

export function add(parent,tag,text,className) {
  const el=document.createElement(tag);
  if(text!=null) el.textContent=text;
  if(className) el.className=className;
  parent.append(el);
  return el;
}

export function button(parent,text,handler,label=text) {
  const control=add(parent,'button',text);
  control.type='button';
  control.setAttribute('aria-label',label);
  control.title=label;
  control.onclick=handler;
  return control;
}

export function select(parent,name,values,value,onchange) {
  const el=add(parent,'select');
  el.setAttribute('aria-label',name);
  el.title=name;
  for(const item of values) {
    const [id,label]=Array.isArray(item)?item:[item,item];
    add(el,'option',label).value=id;
  }
  el.value=value;
  el.onchange=()=>onchange(el.value);
  return el;
}

export function safeUrl(raw) {
  try {
    const url=new URL(raw);
    if(url.protocol==='https:' && !url.username && !url.password) return url.href;
  } catch {}
  return null;
}

export function link(parent,text,raw) {
  const url=safeUrl(raw);
  if(!url) return null;
  const a=add(parent,'a',text);
  a.href=url;
  a.target='_blank';
  a.rel='noopener noreferrer';
  return a;
}

export function image(parent,raw) {
  const url=safeUrl(raw);
  if(!url) return;
  const img=add(parent,'img');
  img.loading='lazy';
  img.alt='';
  img.referrerPolicy='no-referrer';
  img.onerror=()=>img.remove();
  img.src=url;
}

export const finite=Number.isFinite;
export const missing='—';
const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
export function num(value,digits=2) {
  if(!finite(value)) return missing;
  return value.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
}
export function format(value) {
  if(value==null || value==='') return missing;
  if(typeof value==='string') return value;
  if(!finite(value)) return missing;
  return Math.abs(value)>=1e5 ? compact.format(value) : num(value,Number.isInteger(value)?0:Math.abs(value)<1?4:2);
}
export const pct=(v,signed=false)=>finite(v)?(signed&&v>0?'+':'')+num(v)+'%':missing;
export const tone=v=>!finite(v)||!v?'':v>0?'positive':'negative';
export const dateOf=stamp=>finite(stamp)?new Date(stamp*1000).toISOString().slice(0,10):missing;

export function localTime(value) {
  if(!value) return 'Time unavailable';
  if(typeof value==='string' && value.length===10) return value;
  const time=new Date(typeof value==='number' && value<1e12?value*1000:value);
  return finite(+time)?time.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',
    hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'Time unavailable';
}

export function notice(slot,status,detail) {
  const line=add(slot,'p',detail || statusText[status] || statusText.unavailable,'inst-state');
  line.dataset.status=status;
  line.setAttribute('role','status');
  return line;
}

const states=new WeakMap();
export function sourcePanel(host,retry,annotate=()=>{}){
  const bar=add(host,'div',null,'inst-source-state');
  bar.hidden=true;
  host.classList.add('inst-source-panel');
  const parts=new Map();
  states.set(host,(key,data)=>{
    parts.set(key,data);
    const feeds=[...parts.values()];
    const problems=feeds.flatMap(d=>[d,...(d.issues||[])]).filter(d=>d.status && !['ok','empty','unsupported'].includes(d.status));
    bar.hidden=!problems.length;
    bar.replaceChildren();
    annotate(problems.length?'Limited provider coverage':'');
    if(!problems.length) return;
    const names=[...new Set(problems.flatMap(d=>(d.provider||'Data feed').split(' / ')))];
    const labels={restricted:'Restricted',unconfigured:'Key required',rate_limited:'Rate limited',timeout:'Timed out'};
    const status=feeds.some(d=>d.rows?.length)?'Partial coverage':labels[problems[0].status]||'Unavailable';
    const stamp=feeds.map(d=>d.fetched||d.fetchedAt).filter(Boolean).sort().at(-1);
    const text=add(bar,'span',status+' · '+names.slice(0,2).join(' / ')+(names.length>2?' +'+(names.length-2):''));
    text.title=[...new Set(problems.map(p=>(p.provider||'Data feed')+' · '+(labels[p.status]||'Unavailable')))].join(', ');
    text.setAttribute('role','status');
    button(bar,'Retry',e=>{e.currentTarget.disabled=true;retry();});
    add(bar,'small',[feeds.some(d=>d.stale)?'Stale':feeds.some(d=>d.delayed)?'Delayed':'',
      stamp?'Checked '+localTime(stamp):'Time unavailable'].filter(Boolean).join(' · '));
  });
}

export function evidence(parent,data,label) {
  if(!data) return;
  const report=states.get(parent.closest('.inst-source-panel'));
  report?.(parent,data);
  if(report && data.status && !['ok','empty','unsupported'].includes(data.status) && !data.rows?.length)
    return document.createElement('details');
  const issues=report?[]:(data.issues || []).filter(i=>i.status!=='empty');
  const details=add(parent,'details',null,'inst-evidence');
  const asOf=finite(data.asOf)?dateOf(data.asOf):data.asOf && String(data.asOf).slice(0,10);
  const text=[label || data.provider, asOf, data.stale?'Stale':data.delayed?'Delayed':null,
    data.proxy?'ETF proxy':null,data.estimate?'Includes estimates':null,issues.length && data.rows?.length?'Partial coverage':null].filter(Boolean);
  add(details,'summary',text.join(' · ') || 'Source details');
  if(data.fetched || data.fetchedAt) add(details,'small','Retrieved '+localTime(data.fetched || data.fetchedAt));
  const providers=new Set();
  for(const row of data.rows || []) {
    if(row.provider && !providers.has(row.provider)) {
      providers.add(row.provider);
      add(details,'small',[row.provider, row.fetched && localTime(row.fetched)].filter(Boolean).join(' · '));
    }
  }
  link(details,'View source ↗',data.sourceUrl);
  if(data.classified) link(details,'Sector classification from iShares ITOT ↗',data.classificationUrl);
  for(const status of new Set(issues.map(i=>i.status))){
    const names=new Set(issues.filter(i=>i.status===status).map(i=>i.provider));
    add(details,'small',[...names].join(', ')+' · '+(statusText[status] || 'Data unavailable'));
  }
  return details;
}

export function section(parent,label) {
  const el=add(parent,'article',null,'inst-block');
  add(el,'h4',label);
  return el;
}

export function facts(parent,rows) {
  const list=add(parent,'dl',null,'inst-facts');
  for(const [key,value,description] of rows) {
    const pair=add(list,'div');
    add(pair,'dt',key);
    const dd=add(pair,'dd',format(value));
    if(dd.textContent===missing) {
      dd.title='Unavailable from the current sources';
      dd.setAttribute('aria-label','Unavailable');
    }
    if(description) pair.title=description;
  }
  return list;
}

export function table(parent,headings,rows) {
  const wrapper=add(parent,'div',null,'inst-table');
  const grid=add(wrapper,'table');
  if(headings) {
    const row=grid.createTHead().insertRow();
    for(const label of headings) add(row,'th',label).scope='col';
  }
  const body=grid.createTBody();
  for(const values of rows) {
    const row=body.insertRow();
    for(const value of values) row.insertCell().textContent=format(value);
  }
  return grid;
}

// Skip missing observations, retaining the time slots and any gaps in the line.
export function trend(parent,values,label,small=false) {
  const available=values.filter(finite);
  if(available.length<2) return null;
  const low=Math.min(...available),high=Math.max(...available);
  const width=small?56:300, height=small?18:94;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 '+width+' '+height);
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',label);
  svg.classList.add(small?'inst-spark':'inst-trend');
  let path='';
  values.forEach((value,i)=>{
    if(!finite(value)) return;
    const x=4+(width-8)*i/(values.length-1);
    const y=high===low?height/2:4+(height-8)*(high-value)/(high-low);
    path+=(finite(values[i-1])?' L':' M')+x+' '+y;
    if(!small) {
      const point=document.createElementNS(svg.namespaceURI,'circle');
      point.setAttribute('cx',x);point.setAttribute('cy',y);point.setAttribute('r',3);
      const title=document.createElementNS(svg.namespaceURI,'title');
      title.textContent=format(value);
      point.append(title);svg.append(point);
    }
  });
  const line=document.createElementNS(svg.namespaceURI,'path');
  line.setAttribute('d',path);
  svg.prepend(line);
  parent.append(svg);
  return svg;
}
