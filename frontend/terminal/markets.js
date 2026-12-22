import {fetchMarketChart,fetchSummary} from '#services/market-data.js';

import {categories,sectors,instrumentType} from './instruments.js';
import {dataset,exposures,fundSectors,fundNews,statusText} from '#services/instrument-data.js';
import {renderDataset} from './instrument-panel.js';

function timestamp(value) {
  const date=new Date(typeof value==='number' && value<1e12?value*1000:value);
  return value && Number.isFinite(+date)?date.toLocaleString():'Time unavailable';
}

export function sectorWeights(data) {
  // SPY reports the sector exposures of a float-cap weighted S&P 500 tracker.
  const names=['technology','consumer cyclical','communication services','healthcare','financial services','energy','industrials','utilities','basic materials','real estate','consumer defensive'];
  const weights=new Map(exposures(data).map(([name,w])=>[name.toLowerCase(),w]));
  const result=sectors.map(([,name],i)=>weights.get(name.toLowerCase()) ?? weights.get(names[i]));
  return result.every(w=>Number.isFinite(w) && w>0)?result:null;
}
const shortNames=['Technology','Consumer','Comm.','Health','Financials','Energy','Industrials','Utilities','Materials','Real Estate','Staples'];

// Split the longer axis near half the remaining weight. Each leaf receives
// its share of the area before the fixed gutter is inset.
function layoutSectors(map, weights) {
  const width=map.clientWidth, height=map.clientHeight;
  if(!width || !height || !map.children.length) return;
  function place(index,x,y,w,h) {
    const tile=map.children[index];
    Object.assign(tile.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    const full=w>=110 && h>=74;
    const size=Math.min(14,Math.max(9,Math.min((w-5)/4.7,h/3.6,width/22)));
    const name=full?sectors[index][1]:shortNames[index];
    const tickerOnly=w<name.length*size*.49+6 || h<32;
    tile.firstChild.textContent=tickerOnly?sectors[index][0]:name;
    tile.children[1].hidden=tickerOnly || h<(full?74:52) || w<70;
    tile.lastChild.hidden=h<29;
    tile.style.fontSize=size+'px';
  }
  if(!weights) {
    const columns=Math.min(6,Math.max(2,Math.round(Math.sqrt(sectors.length*width/(1.55*height)))));
    const rows=Math.ceil(sectors.length/columns);
    let i=0;
    for(let row=0;row<rows;row++) {
      const count=Math.round((sectors.length-i)/(rows-row));
      for(let col=0;col<count;col++) place(i++,col*width/count,row*height/rows,width/count,height/rows);
    }
    return;
  }
  function split(ids,x,y,w,h) {
    if(ids.length===1) return place(ids[0],x,y,w,h);
    const total=ids.reduce((sum,i)=>sum+weights[i],0);
    let cut=1, part=weights[ids[0]];
    while(cut<ids.length-1 && Math.abs(total/2-part-weights[ids[cut]])<Math.abs(total/2-part)) {
      part+=weights[ids[cut++]];
    }
    const across=w>h*1.45;
    const dx=across?w*part/total:0, dy=across?0:h*part/total;
    split(ids.slice(0,cut),x,y,across?dx:w,across?h:dy);
    split(ids.slice(cut),x+dx,y+dy,w-dx,h-dy);
  }
  split(weights.map((_,i)=>i).sort((a,b)=>weights[b]-weights[a]),0,0,width,height);
}

const daily = new Map();
export function historyFor(symbol,force=false) {
  const prior = daily.get(symbol);
  if (!force && prior?.expires > Date.now()) return prior.request;
  const request = fetchMarketChart(symbol,'1D').then(bars=>{
    if (!bars.length) throw Error('Daily history unavailable.');
    return bars;
  }).catch(error=>{
    if (daily.get(symbol)?.request===request) daily.delete(symbol);
    throw error;
  });
  daily.set(symbol,{request,expires:Date.now()+300000});
  return request;
}
export const fmt = value => Number.isFinite(value) ? value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—';
const compact = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
export const delta = v => Number.isFinite(v) ? (v>0?'+':'')+v.toFixed(2)+'%' : '—';
const direction = v => v>0?'positive':v<0?'negative':'';
export const quoteValue = s => s?.regular_market_price ?? s?.current_price ?? s?.close;
export function movement(s) {
  const p = s?.regular_market_previous_close ?? s?.previous_close;
  const v = quoteValue(s);
  return p>0 && Number.isFinite(v) ? (v-p)/p*100 : null;
}
export function mountMarkets(overview,tiles,select) {
  let category='Indices', revision=0, period=1, heatRevision=0;
  const snapshots = new Map();
  function summary(symbol) {
    if (!snapshots.has(symbol)) snapshots.set(symbol,fetchSummary(symbol).catch(()=>null));
    return snapshots.get(symbol);
  }
  const list = overview.querySelector('#overview-pills');
  const tabs = overview.querySelector('.overview-label');
  tabs.textContent='';
  function show() {
    const id=++revision;
    list.replaceChildren();
    tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===category)));
    for (const {chart:symbol,label,display} of categories[category]) {
      const button = document.createElement('button');
      button.type='button';
      button.className='overview-pill';
      button.dataset.overview=symbol;
      button.dataset.display=display;
      button.innerHTML=`<span>${label}</span><strong>…</strong><span>—</span>`;
      button.onclick=()=>select('overview',symbol);
      list.append(button);
      summary(symbol).then(data=>{
        if (id!==revision) return;
        const change = movement(data?.summary);
        const value=quoteValue(data?.summary);
        button.children[1].textContent=symbol.endsWith('=X') && Number.isFinite(value)?value.toFixed(5):fmt(value);
        button.lastChild.textContent=delta(change);
        button.lastChild.className=direction(change);
        button.title=display+' · '+symbol+' · '+timestamp(data?.summary?.regular_market_time)+' / '+(data ? (data.meta.provider||'Provider')+' '+(data.meta.stale?'stale':data.meta.freshness||'delayed') : 'Unavailable');
      });
    }
  }
  for (const key of Object.keys(categories)) {
    const button=document.createElement('button');
    button.textContent=key; button.onclick=()=>{category=key;show();};tabs.append(button);
  }
  overview.querySelector('#overview-status').textContent='Latest provider quotes';
  tiles.innerHTML=`<div class="sector-controls"><select aria-label="Sector period"><option value="1">1 day</option><option value="5">5 sessions</option><option value="21">21 sessions</option></select><select aria-label="Sector tile size"><option>Auto</option><option>Equal Size</option><option>Market Cap Weighted</option></select></div><div class="sector-map"></div><footer><span>≤ −3%</span><i></i>0%<i></i><span>≥ +3%</span></footer><small role="status"></small>`;
  const [days,weight]=tiles.querySelectorAll('select');
  const map=tiles.querySelector('.sector-map');
  let sizing=null;
  new ResizeObserver(()=>layoutSectors(map,sizing)).observe(map);
  async function heat() {
    const id=++heatRevision;
    map.setAttribute('aria-busy','true');
    const weightsRequest=weight.selectedIndex!==1?fundSectors("SPY"):null;
    const items=await Promise.all(sectors.map(async ([symbol,label])=>{
      const data = await summary(symbol);
      let change=movement(data?.summary);
      let source=data?.meta;
      if (period>1) {
        const bars=await historyFor(symbol).catch(()=>null);
        source=bars?.providerMeta;
        change=bars?.length>period && bars.at(-1-period).close>0 ? (bars.at(-1).close/bars.at(-1-period).close-1)*100 : null;
      }
      return {symbol,label,change,source,quote:data?.summary};
    }));
    const snapshot=await weightsRequest;
    if (id!==heatRevision) return;
    const weights=sectorWeights(snapshot);
    sizing=weights;
    const note=weights?'S&P 500 weights via SPY · '+snapshot.provider:
      snapshot?'Equal size · '+(statusText[snapshot.status] || 'Incomplete sector weights'):'Equal size';
    weight.title=note;
    tiles.lastChild.textContent=weight.selectedIndex===2 && !weights?note:'';
    map.replaceChildren();
    map.removeAttribute('aria-busy');
    items.forEach(({symbol,label,change,source,quote},index)=>{
      const button=document.createElement('button');
      button.type='button';
      button.dataset.sector=symbol;
      if(Number.isFinite(change) && change!==0) {
        const side=change>0?'green':'red';
        button.style.backgroundColor=`color-mix(in srgb,var(--sector-${side}) ${Math.min(100,Math.sqrt(Math.abs(change)/3)*100)}%,var(--sector-${side}-base))`;
        button.dataset.direction=side;
      }
      button.innerHTML=`<strong>${label}</strong><small>${symbol}</small><span>${delta(change)}</span>`;
      const previous=quote?.regular_market_previous_close ?? quote?.previous_close;
      const latest=quoteValue(quote);
      button.title=[
        label+' · '+symbol, 'Latest '+fmt(latest)+' · Previous close '+fmt(previous),
        'Daily change '+fmt(Number.isFinite(previous)&&Number.isFinite(latest)?latest-previous:null)+' ('+delta(movement(quote))+')',
        timestamp(quote?.regular_market_time),period+' session(s) '+delta(change)+' · '+(source?.provider||'Unavailable')+(source?.stale?' · stale':''),
        weights?'Sector weight '+weights[index]+'%':''
      ].filter(Boolean).join('\n');
      button.setAttribute('aria-label',button.title);
      button.onclick=()=>select('sectors',symbol);
      map.append(button);
    });
    layoutSectors(map,sizing);
  }
  days.onchange=()=>{period=Number(days.value);heat();};
  weight.onchange=heat;
  function refresh() {
    if (document.hidden) return;
    snapshots.clear();show();heat();
  }
  refresh();
  setInterval(refresh,120000);
}

export function mountInstrument(root) {
  let symbol, quote, meta, bars, tab='Overview', summaryOpen=false;
  root.innerHTML='<div class="instrument-tabs"></div><section></section>';
  const panel=root.lastChild;
  for (const name of ['Overview','News','Fundamentals','Events']) {
    const button=document.createElement('button');
    button.textContent=name;
    button.onclick=()=>{tab=name;contentKey=null;render();};
    root.firstChild.append(button);
  }
  let contentKey, revision=0, classification, profile, ratios;
  function render() {
    root.querySelectorAll('.instrument-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===tab)));
    if (!symbol) return;
    const type=classification || instrumentType(symbol,quote);
    const key=[symbol,type,tab,!!quote,!!meta].join('/');
    if (key!==contentKey) {
      contentKey=key;
      const id=++revision;
      const resources=type==='etf' ? {
        Overview:['fund'],News:['news'],Fundamentals:['fund','sectors','holdings'],Events:['dividends','splits']
      } : {
        Overview:['profile','ratios'],News:['news'],Fundamentals:['ratios','income','balance','cash'],Events:['earnings','dividends','splits']
      };
      const host=document.createElement('div');
      host.className='inst-data';
      panel.replaceChildren(document.createElement('div'),host);
      if(type==='unknown' && !quote && !meta) {
        host.textContent='Loading instrument…';
      } else if (!['etf','stock','unknown'].includes(type)) {
        if(tab!=='Overview') host.textContent=statusText.unsupported+' · '+type;
      } else for(const resource of resources[tab]) {
        const slot=document.createElement('article');
        host.append(slot);
        renderDataset(slot,resource,{status:'loading'},type);
        const request=resource==='sectors'?fundSectors(symbol):
          resource==='news' && type==='etf'?fundNews(symbol):dataset(symbol,resource);
        request.then(data=>{
          if(id!==revision) return;
          if(resource==='profile' && type==='unknown' && data.rows?.[0]?.isEtf) {
            classification='etf';
            render();
            return;
          }
          if(resource==='profile') profile=data.rows?.[0];
          if(resource==='ratios') ratios=data.rows?.[0];
          renderDataset(slot,resource,data,type);
          if(tab==='Overview' && (resource==='profile'||resource==='ratios')) render();
        });
      }
    }
    if(tab!=='Overview') {
      panel.firstChild.textContent=symbol+' · '+tab;
      return;
    }
    const change=movement(quote), value=quoteValue(quote);
    const range=bars?.slice(-252) || [];
    const volume=range.filter(b=>b.volume>0);
    const metric=v=>Number.isFinite(v)?compact.format(v):'—';
    const high=range.length?Math.max(...range.map(c=>c.high)):null;
    const low=range.length?Math.min(...range.map(c=>c.low)):null;
    const summary = [
      ...(['stock','unknown'].includes(type)?[['Market cap',metric(profile?.marketCap ?? quote?.market_cap)],['P/E',fmt(ratios?.peTTM ?? ratios?.priceToEarningsRatioTTM ?? quote?.trailing_pe)],['EPS',fmt(ratios?.epsTTM ?? quote?.eps)]]:[]),
      ['Period high',fmt(high)],
      ['Period low',fmt(low)],
      ['Avg. volume',volume.length?metric(volume.reduce((s,c)=>s+c.volume,0)/volume.length):'—']
    ];
    const asOf = quote?.regular_market_time ? new Date(quote.regular_market_time) : null;
    panel.firstChild.innerHTML=`<header><b></b><div><strong></strong> <span></span><small></small></div></header>
      <div class="inst-price">${fmt(value)} <span class="${direction(change)}">${delta(change)}</span></div>
      <p></p><dl>${summary.map(([key,v])=>`<div><dt>${key}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <details ${tab==='Fundamentals' || summaryOpen?'open':''}><summary>${type==='etf'?'Fund':'Instrument'} summary</summary><p></p></details>`;
    const details=panel.querySelector('details');
    if (high>low && Number.isFinite(value)) {
      const track=document.createElement('div');
      track.className='inst-range';
      track.innerHTML='<span></span><i></i>';
      track.firstChild.textContent='Price within '+range.length+' daily bars';
      track.title='Low '+fmt(low)+' / Quote '+fmt(value)+' / High '+fmt(high);
      const position=(value-low)/(high-low);
      track.style.setProperty('--position',Math.max(0,Math.min(1,position))*100+'%');
      if(position<0 || position>1) track.firstChild.textContent='Quote outside the loaded range';
      details.before(track);
    }
    details.ontoggle=()=>{if (tab==='Overview' && details.isConnected) summaryOpen=details.open;};
    panel.querySelector('b').textContent=symbol.slice(0,2);
    panel.querySelector('strong').textContent=symbol;
    panel.querySelector('header span').textContent=quote?.display_name || '';
    panel.querySelector('small').textContent=[quote?.full_exchange_name,quote?.instrument_type || type,quote?.currency].filter(Boolean).join(' / ');
    panel.querySelector('p').textContent=[meta?.provider,meta?.stale?'stale':meta?.delayed?'delayed':meta?.freshness,asOf && isFinite(asOf)?asOf.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):null].filter(Boolean).join(' / ') || 'Quote unavailable';
    panel.querySelector('details p').textContent=(quote?.description || '')+' Range covers '+range.length+' daily bars. Dashes indicate unavailable fields.';
  }
  return {
    select(name){tab=name;render();},
    set(ticker, data) {
      if (symbol!==ticker) {
        symbol=ticker;bars=null;summaryOpen=false;
        classification=profile=ratios=undefined;
        historyFor(ticker).then(result=>{if(symbol===ticker){bars=result;render();}}).catch(()=>{});
      }
      quote=data?.summary;meta=data?.meta;
      if(quote?.instrument_type) classification=instrumentType(ticker,quote);
      render();
    }
  };
}
