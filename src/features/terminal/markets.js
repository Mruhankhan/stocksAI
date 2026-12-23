import {fetchMarketChart,fetchSummary} from '#services/market-data.js';

export const sectors = [
  ['XLK','Technology'],['XLY','Discretionary'],['XLC','Comm.'],['XLV','Health care'],
  ['XLF','Financials'],['XLE','Energy'],['XLI','Industrials'],['XLU','Utilities'],
  ['XLB','Materials'],['XLRE','Real estate'],['XLP','Staples']
];
const categories = {
  Indices:[['SPY','S&P 500'],['QQQ','Nasdaq 100'],['DIA','Dow 30'],['IWM','Russell 2K'],['VIXY','VIX futures']],
  Sectors:sectors, Commodities:[['GLD','Gold'],['SLV','Silver'],['USO','Oil'],['UNG','Natural gas']],
  FX:[['UUP','US dollar'],['FXE','Euro'],['FXY','Yen'],['FXB','Pound']]
};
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
    for (const [symbol,label] of categories[category]) {
      const button = document.createElement('button');
      button.type='button';
      button.className='overview-pill';
      button.dataset.overview=symbol;
      button.innerHTML=`<span>${label}</span><strong>…</strong><span>—</span>`;
      button.onclick=()=>select('overview',symbol);
      list.append(button);
      summary(symbol).then(data=>{
        if (id!==revision) return;
        const change = movement(data?.summary);
        button.children[1].textContent=fmt(quoteValue(data?.summary));
        button.lastChild.textContent=delta(change);
        button.lastChild.className=direction(change);
        button.title=symbol+' / '+(data ? (data.meta.provider||'Provider')+' '+(data.meta.stale?'stale':data.meta.freshness||'delayed') : 'Unavailable');
      });
    }
  }
  for (const key of Object.keys(categories)) {
    const button=document.createElement('button');
    button.textContent=key; button.onclick=()=>{category=key;show();};tabs.append(button);
  }
  overview.querySelector('#overview-status').textContent='ETF proxies / latest provider quotes';
  tiles.innerHTML=`<div class="sector-controls"><select aria-label="Sector period"><option value="1">1 day</option><option value="5">5 sessions</option><option value="21">21 sessions</option></select><select aria-label="Sector tile size"><option>Equal size</option><option>Volume</option></select></div><div class="sector-map"></div><footer>ETF proxies <span class="negative">− Loss</span> <span class="positive">+ Gain</span> <span>— Missing</span></footer>`;
  const [days,weight]=tiles.querySelectorAll('select');
  const map=tiles.querySelector('.sector-map');
  async function heat() {
    const id=++heatRevision;
    map.setAttribute('aria-busy','true');
    const items=await Promise.all(sectors.map(async ([symbol,label])=>{
      const data = await summary(symbol);
      let change=movement(data?.summary);
      let source=data?.meta;
      if (period>1) {
        const bars=await historyFor(symbol).catch(()=>null);
        source=bars?.providerMeta;
        change=bars?.length>period && bars.at(-1-period).close>0 ? (bars.at(-1).close/bars.at(-1-period).close-1)*100 : null;
      }
      return {symbol,label,change,source,volume:data?.summary.regular_market_volume};
    }));
    if (id!==heatRevision) return;
    map.replaceChildren();
    map.removeAttribute('aria-busy');
    const weighted=weight.selectedIndex===1;
    const size = item => weighted ? Math.max(0,item.volume||0) : 1;
    const shown=items.filter(item=>size(item)>0);
    if (weighted) shown.sort((a,b)=>b.volume-a.volume);
    const total=shown.reduce((sum,item)=>sum+size(item),0);
    tiles.querySelector('footer').firstChild.textContent = 'ETF proxies '+shown.length+'/11 ';
    if (!total) { map.textContent='No reported volumes. Choose equal size.'; return; }
    for (let i=0;i<shown.length;) {
      const row = document.createElement('div');
      const group=shown.slice(i,i+(i===0?3:4));
      row.style.flexGrow=group.reduce((sum,item)=>sum+size(item),0)/total*100;
      for (const item of group) {
        const {symbol,label,change,source,volume}=item;
        const button=document.createElement('button');
        button.style.flexGrow=size(item);
        const hue=change>0?'--sector-green':'--sector-red';
        if (change) button.style.backgroundColor=`color-mix(in srgb,var(${hue}) ${Math.min(100,25+Math.abs(change)*24)}%,var(--color-paper))`;
        const short = {XLV:'Health',XLF:'Finance',XLI:'Industry',XLRE:'Realty',XLY:'Discret.'};
        button.innerHTML=`<strong>${short[symbol] || label}</strong><span>${delta(change)}</span>`;
        button.title=label+' ('+symbol+') '+delta(change)+' / '+(source?.provider||'Unavailable')+' '+(source?.stale?'stale':source?.freshness||'')+(volume?' / Volume '+compact.format(volume):'')+'. Open the ETF chart. Constituent data unavailable.';
        button.setAttribute('aria-label',button.title);
        button.onclick=()=>select('sectors',symbol);
        row.append(button);
      }
      map.append(row); i+=group.length;
    }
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
    button.onclick=()=>{tab=name;render();};
    root.firstChild.append(button);
  }
  function render() {
    root.querySelectorAll('.instrument-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===tab)));
    if (!symbol) return;
    if (tab==='News'||tab==='Events') {
      panel.innerHTML='<p class="au-empty"></p>';
      panel.firstChild.textContent=tab+' for '+symbol+' are unavailable. No '+(tab==='News'?'news':'earnings calendar')+' feed is connected.';
      return;
    }
    const change=movement(quote), value=quoteValue(quote);
    const range=bars?.slice(-252) || [];
    const volume=range.filter(b=>b.volume>0);
    const metric=v=>Number.isFinite(v)?compact.format(v):'—';
    const high=range.length?Math.max(...range.map(c=>c.high)):null;
    const low=range.length?Math.min(...range.map(c=>c.low)):null;
    const summary = [
      ['Market cap',metric(quote?.market_cap)],['P/E',fmt(quote?.trailing_pe)],['EPS',fmt(quote?.eps)],
      ['Period high',fmt(high)],
      ['Period low',fmt(low)],
      ['Avg. volume',volume.length?metric(volume.reduce((s,c)=>s+c.volume,0)/volume.length):'—']
    ];
    const asOf = quote?.regular_market_time ? new Date(quote.regular_market_time) : null;
    panel.innerHTML=`<header><b></b><div><strong></strong> <span></span><small></small></div></header>
      <div class="inst-price">${fmt(value)} <span class="${direction(change)}">${delta(change)}</span></div>
      <p></p><dl>${summary.map(([key,v])=>`<div><dt>${key}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <details ${tab==='Fundamentals' || summaryOpen?'open':''}><summary>Company summary</summary><p></p></details>`;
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
    panel.querySelector('small').textContent=[quote?.full_exchange_name,quote?.instrument_type,quote?.currency].filter(Boolean).join(' / ');
    panel.querySelector('p').textContent=[meta?.provider,meta?.stale?'stale':meta?.delayed?'delayed':meta?.freshness,asOf && isFinite(asOf)?asOf.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):null].filter(Boolean).join(' / ') || 'Quote unavailable';
    panel.querySelector('details p').textContent=(quote?.description || 'No company profile supplied.')+' Range covers '+range.length+' daily bars. Dashes indicate unavailable fields.';
  }
  return {
    select(name){tab=name;render();},
    set(ticker, data) {
      if (symbol!==ticker) {
        symbol=ticker;bars=null;summaryOpen=false;
        historyFor(ticker).then(result=>{if(symbol===ticker){bars=result;render();}}).catch(()=>{});
      }
      quote=data?.summary;meta=data?.meta;render();
    }
  };
}
