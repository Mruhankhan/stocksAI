import {dataset} from '#services/instrument-data.js';
import {dailyMetrics,performance} from './instrument-metrics.js';
import {add,dateOf,evidence,facts,finite,format,image,link,localTime,missing,notice,num,pct,section,table,tone} from './instrument-ui.js';

const types={stock:'Equity',etf:'ETF',index:'Index',forex:'Foreign exchange',future:'Futures',commodity:'Commodity',crypto:'Cryptocurrency'};
export const lastPrice=q=>q?.regular_market_price??q?.current_price??q?.close;
const price=(v,asset)=>num(v,asset==='forex'?5:Math.abs(v)<1?4:2);

export function profileFields(data) {
  return Object.assign({},...(data?.rows || []).map(row=>Object.fromEntries(Object.entries(row).filter(([,v])=>v!=null && v!==''))));
}

function technical(host,bars,benchmark,archive,stats) {
  const returns=section(host,'Price performance');
  const grid=add(returns,'div',null,'inst-returns');
  for(const point of performance(bars,archive.rows?.[0]?.prices)) {
    if(!finite(point.value)) continue;
    const cell=add(grid,'div');
    add(cell,'small',point.label);
    add(cell,'strong',pct(point.value,true),tone(point.value));
    cell.title=point.start?dateOf(point.start)+' – '+dateOf(point.end):'Insufficient price history';
  }
  add(returns,'small','Close to close · excludes cash distributions');
  evidence(returns,{...bars.providerMeta,asOf:dateOf(stats.time)},'Daily bars · '+(bars.providerMeta?.provider||'Source unavailable'));
  if(archive.rows?.length) evidence(returns,archive,'Long history · '+archive.provider);
  else notice(returns,archive.status,'Long history unavailable. Shorter periods use daily bars.');
  const risk=section(host,'Risk & volatility');
  facts(risk,[['Beta vs S&P 500',num(stats.beta)],['Maximum drawdown',pct(stats.drawdown)],
    ['30D historical vol.',pct(stats.historical)],['Annualized vol.',pct(stats.annual)],
    ['Daily standard deviation',pct(stats.deviation)],['ATR (14)',num(stats.atr,4)]]);
  add(risk,'small',[dateOf(stats.begin)+' – '+dateOf(stats.time),stats.observations+' returns',stats.betaCount+' matched for beta'].join(' · '));
  if(benchmark.providerMeta) evidence(risk,{...benchmark.providerMeta,asOf:dateOf(benchmark.at(-1)?.time)},'Beta benchmark · ^GSPC');
  const studies=section(host,'Daily technicals');
  facts(studies,[['RSI (14)',num(stats.rsi)],['MACD (12, 26)',num(stats.macd,4)],['Signal (9)',num(stats.signal,4)]]);
  const valid=stats.moving.filter(m=>finite(m.distance));
  if(valid.length) add(studies,'p','The last close was above '+valid.filter(m=>m.distance>0).length+' of '+valid.length+' available moving averages.');
  table(studies,['Average','Value','Close vs. MA'],stats.moving.map(m=>[m.label,num(m.value,4),pct(m.distance,true)]));
}

export function mountOverview(host,ctx,historyFor) {
  const {symbol,asset}=ctx;
  let stats,profile,statement,ratios,about,reported=[],loading=false,revision=0;
  async function loadCompany(refresh=false){
    const id=++revision;
    loading=true;
    update();
    const get=period=>dataset(symbol,'statements',{asset,period,refresh});
    const [company,metrics,trailing]=await Promise.all([
      dataset(symbol,'profile',{asset,refresh}),dataset(symbol,'ratios',{asset,refresh}),get('ttm')
    ]);
    if(id!==revision) return;
    profile=company;
    ratios=metrics.rows[0];
    statement=trailing.rows[0];
    reported=[];
    update();
    if(!finite(statement?.sharesOutstanding) || !finite(statement?.epsDiluted)){
      const quarterly=await get('quarterly');
      if(id!==revision) return;
      reported=quarterly.rows.slice(0,4);
      if(!finite(reported[0]?.epsDiluted) || !reported.some(r=>r.sharesOutstanding>0)){
        const annual=await get('annual');
        if(id!==revision) return;
        reported.push(...annual.rows.slice(0,1));
      }
    }
    loading=false;
    update();
  }
  const top=add(host,'div',null,'inst-top');
  const more=add(host,'details');
  add(more,'summary',asset==='etf'?'Fund summary':'Instrument summary');
  const identity=add(more,'div');
  more.ontoggle=async()=>{
    if(!more.open || asset!=='stock' || about || profileFields(profile).description) return;
    about={status:'loading'};
    update();
    about=await dataset(symbol,'about');
    update();
  };
  const metrics=add(host,'div');
  const details=add(host,'div');
  notice(details,'loading');
  function update(){
    const {quote:q,meta}=ctx;
    const current=lastPrice(q);
    const previous=q?.regular_market_previous_close??q?.previous_close;
    const change=finite(current) && previous>0?current-previous:null;
    const changePct=finite(change)?change/previous*100:null;
    const info=profileFields(profile);
    const name=q?.display_name && q.display_name!==symbol?q.display_name:info.companyName||info.name||symbol;
    const currency=q?.currency || info.currency;
    const high=q?.fifty_two_week_high ?? stats?.high;
    const low=q?.fifty_two_week_low ?? stats?.low;
    const volume=q?.regular_market_volume;
    top.replaceChildren();
    const header=add(top,'header');
    add(header,'b',symbol.replace(/^\^/,'').slice(0,2));
    const nameplate=add(header,'div');
    add(nameplate,'strong',symbol);
    add(nameplate,'span',' '+name);
    add(nameplate,'small',[q?.full_exchange_name||info.exchange,types[asset]||q?.instrument_type,currency].filter(Boolean).join(' / '));
    const mark=add(top,'div',price(current,asset)+' ', 'inst-price');
    add(mark,'span',finite(change)?(change>0?'+':'')+num(change,asset==='forex'?5:current<1?4:2)+' ('+pct(changePct,true)+')':missing,tone(change));
    const stamp=add(top,'small',[meta?.provider,meta?.stale?'Stale':meta?.delayed?'Delayed':meta?.freshness,
      q?.regular_market_time && localTime(q.regular_market_time)].filter(Boolean).join(' · ') || (meta?'Quote unavailable':'Loading quote…'));
    stamp.title=meta?.fetchedAt?'Retrieved '+localTime(meta.fetchedAt):'Retrieval time unavailable';
    const balance=[statement,...reported].filter(r=>r?.sharesOutstanding>0)
      .sort((a,b)=>b.date.localeCompare(a.date))[0];
    const shares=balance?.sharesOutstanding ?? info.sharesOutstanding;
    const cap=info.marketCap??q?.market_cap;
    const estimate=!finite(cap)&&finite(shares)&&finite(current)&&currency &&
      (!balance?.reportedCurrency||balance.reportedCurrency===currency)?current*shares:null;
    const capLabel=finite(estimate)?'Market cap (est.)':'Market cap';
    const summary=[
      ['Open',price(q?.regular_market_open,asset)],['Prev. close',price(previous,asset)],
      ['Day high',price(q?.regular_market_day_high,asset)],['Day low',price(q?.regular_market_day_low,asset)],
      ['52W high',price(high,asset)],['52W low',price(low,asset)]
    ];
    facts(top,summary);
    if(finite(current)&&finite(low)&&finite(high)&&high>low) {
      const position=(current-low)/(high-low);
      const range=add(top,'div',null,'inst-range');
      add(range,'span','52-week position · '+pct(position*100));add(range,'i');
      range.style.setProperty('--position',Math.max(0,Math.min(100,position*100))+'%');
    }
    identity.replaceChildren();
    image(identity,info.logo || info.image);
    add(identity,'strong',name);
    const extra=about?.rows?.[0];
    add(identity,'p',info.description || q?.description || extra?.description || (info.trackingIndex?'Tracks the '+info.trackingIndex+'.':
      about?.status==='loading'?'Loading description…':'Description unavailable.'));
    facts(identity,[['Country',info.country||extra?.country],['Currency',currency],['Time zone',q?.exchange_timezone],
      ...(asset==='stock'?[['Sector',info.sector],['Industry',info.industry||info.finnhubIndustry]]:[]),
      ...(asset==='etf'?[['Issuer',info.etfCompany||info.fundFamily],['Benchmark',info.trackingIndex]]:[])]);
    link(identity,'Open source ↗',info.url||info.website);
    if(profile) evidence(identity,profile);
    if(extra) evidence(identity,{...about,sourceUrl:extra.url});
    metrics.replaceChildren();
    const activity=section(metrics,'Trading activity');
    const reportedVolume=volume>0 ? volume : null;
    facts(activity,[['Current volume',reportedVolume],['20D average',stats?.average],
      ['Relative volume',reportedVolume && stats?.average>0?num(volume/stats.average)+'×':null]]);
    if(asset==='stock') {
      const company=section(metrics,'Company metrics');
      const epsReport=reported.filter(r=>finite(r.epsDiluted)).sort((a,b)=>b.date.localeCompare(a.date))[0];
      const trailing=statement?.epsDiluted??ratios?.epsTTM??q?.eps;
      const pe=ratios?.peTTM??ratios?.priceToEarningsRatioTTM??q?.trailing_pe;
      const rows=[[capLabel,cap??estimate],['Shares outstanding',shares],
        finite(pe)?['Trailing P/E',pe]:['Period-end P/E',statement?.pe],
        finite(trailing)?[finite(statement?.epsDiluted)?'Diluted EPS (TTM)':'EPS (TTM)',trailing]:
          ['Diluted EPS ('+(epsReport?.period==='annual'?'FY':'quarter')+')',epsReport?.epsDiluted]
      ].filter(([,value])=>finite(value));
      if(rows.length) facts(company,rows);
      else if(loading) notice(company,'loading');
      else {
        add(company,'p','No company figures returned by the connected sources.');
        link(company,'Search SEC filings ↗','https://www.sec.gov/edgar/browse/?CIK='+encodeURIComponent(symbol));
        add(company,'button','Retry').onclick=()=>loadCompany(true);
      }
      if(finite(estimate)) add(company,'small','Estimate uses the current quote and reported share count'+(balance?.date?' from '+balance.date:'')+'.');
      for(const report of new Set([statement,balance,!finite(trailing)&&epsReport])){
        if(report) evidence(company,report,'Reported period · '+report.provider);
      }
    }
    if(asset==='future'||asset==='commodity') facts(activity,[['Settlement',q?.settlement],['Expiration',q?.expiration?dateOf(q.expiration):null]]);
  }
  update();
  if(asset==='stock') loadCompany();
  if(asset==='etf') dataset(symbol,'fund').then(data=>{profile=data;update();});
  Promise.all([historyFor(symbol).catch(()=>[]),historyFor('^GSPC').catch(()=>[]),dataset(symbol,'archive')])
    .then(([bars,benchmark,archive])=>{
      details.replaceChildren();
      stats=dailyMetrics(bars,benchmark,asset==='crypto');
      update();
      if(stats) technical(details,bars,benchmark,archive,stats);
      else notice(details,'unavailable','Daily history unavailable. Performance and technical studies need daily prices.');
    });
  return update;
}
