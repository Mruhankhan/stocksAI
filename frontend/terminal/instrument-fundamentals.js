import {dataset,exposures,fundSectors} from '#services/instrument-data.js';
import {mountStatements} from './financial-statements.js';
import {lastPrice} from './instrument-overview.js';
import {distributionStats} from './instrument-metrics.js';
import {add,select,sourcePanel,section,notice,evidence,finite,facts,pct,table,link,num,localTime,trend} from './instrument-ui.js';

function present(el,data,render) {
  if(data.status==='ok') render(data.rows[0],data.rows);
  else if(el.closest('.inst-source-panel') && !['empty','unsupported'].includes(data.status)){
    el.hidden=!el.querySelector('.inst-facts, .inst-table, strong');
  }
  else notice(el,data.status);
  evidence(el,data);
}

function allocation(el,data) {
  const slices=exposures(data);
  if(!slices.length) return notice(el,'unavailable');
  const key=add(el,'div',null,'inst-allocation');
  const ring=add(key,'div',null,'inst-donut');
  const legend=add(key,'div');
  const palette=['#F5C451','#57C8F5','#11C79B','#F47758','#879BCD','#E85D75','#9ECE86','#E89852','#579FBE','#AFBFD3','#C79D4B','#56775B'];
  let edge=0;
  const stops=slices.map(([name,weight],i)=>{
    const color=palette[i%palette.length];
    const row=add(legend,'div');
    row.style.setProperty('--slice',color);
    add(row,'span',name);
    add(row,'strong',pct(weight));
    const start=edge; edge+=weight;
    return color+' '+start+'% '+edge+'%';
  });
  ring.style.background='conic-gradient('+stops.join(',')+',var(--color-rule) '+edge+'% 100%)';
  if(data.classified || data.rows[0]?.classified) add(el,'small','Matched '+pct(data.coverage??data.rows[0].coverage)+
    ' of the fund by ticker to same-day iShares ITOT sector labels. Unmatched weight stays unclassified.');
}

function holdings(el,rows) {
  const ranked=rows.filter(row=>finite(parseFloat(row.weightPercentage??row.weight)));
  if(!ranked.length) return notice(el,'unavailable','No reported holding weights.');
  const weight=r=>parseFloat(r.weightPercentage??r.weight);
  const sum=count=>ranked.length>=count?pct(ranked.slice(0,count).reduce((v,r)=>v+weight(r),0)):null;
  facts(el,[['Top 5',sum(5)],['Top 10',sum(10)]]);
  table(el,['Ticker','Holding','Weight'],ranked.map(row=>[row.asset||row.symbol,row.name,pct(weight(row))]));
}

async function fund(host,ctx) {
  const {symbol}=ctx;
  const info=section(host,'Fund overview');
  const sectors=section(host,'Sector allocation');
  const top=section(host,'Top holdings');
  const dist=section(host,'Distributions');
  for(const el of [info,sectors,top,dist]) notice(el,'loading');
  function complete(slot,data,render) {
    slot.querySelector('.inst-state')?.remove();
    present(slot,data,render);
  }
  dataset(symbol,'fund',{refresh:host.dataset.refresh==='true'}).then(data=>complete(info,data,item=>{
    if(item.name) add(info,'strong',item.name);
    if(item.description) add(info,'p',item.description);
    facts(info,[['Issuer',item.etfCompany||item.fundFamily],['Tracks',item.trackingIndex||item.benchmark],
      ['AUM',item.assetsUnderManagement??item.aum],['NAV',item.nav],
      [item.expenseBasis?'Gross expense ratio':'Expense ratio',finite(parseFloat(item.expenseRatio))
        ?parseFloat(item.expenseRatio).toLocaleString('en-US',{maximumFractionDigits:4})+'%':null],
      ['Currency',item.navCurrency||item.currency||ctx.quote?.currency],
      ['Distribution frequency',item.distributionFrequency]]);
    link(info,'Issuer disclosure ↗',item.url||item.website);
    add(info,'small','Dashes indicate fields the issuer or data provider did not supply.');
  }));
  fundSectors(symbol,host.dataset.refresh==='true').then(data=>complete(sectors,data,()=>allocation(sectors,data)));
  dataset(symbol,'holdings',{refresh:host.dataset.refresh==='true'}).then(data=>complete(top,data,(_,rows)=>holdings(top,rows)));
  distributions(dist,ctx);
}

async function distributions(slot,ctx){
  const options={asset:ctx.asset,refresh:slot.parentElement.dataset.refresh==='true'};
  const [history,dates]=await Promise.all([dataset(ctx.symbol,'archive',options),dataset(ctx.symbol,'dividends',options)]);
  slot.querySelector('.inst-state')?.remove();
  const data=history.rows?.[0];
  if(!dates.rows.length){
    if(dates.status==='empty'){
      const start=data?.prices?.[0]?.time;
      const range=start && data.asOf?' from '+new Date(start*1000).toISOString().slice(0,10)+' through '+data.asOf:'';
      add(slot,'p','No cash dividends reported for '+ctx.symbol+range+'.');
    } else {
      add(slot,'p','Dividend records could not be verified for '+ctx.symbol+'.');
      if(ctx.asset==='stock') link(slot,'Search SEC filings ↗','https://www.sec.gov/edgar/browse/?CIK='+encodeURIComponent(ctx.symbol));
    }
    return evidence(slot,dates);
  }
  if(data && dates.provider!==history.provider) evidence(slot.parentElement,history);
  const info=distributionStats(data?.actions||[],lastPrice(ctx.quote),data?.prices?.at(-1)?.time,data?.currency);
  const latest=dates.rows?.find(r=>r.paymentDate);
  const fields=[['12M per share',info.annual],['3M per share',info.quarter],
    ['Trailing yield',finite(info.yieldPct)?pct(info.yieldPct):null],
    ['12M growth',finite(info.growth)?pct(info.growth,true):null],['Last ex-date',info.exDate],['Payment date',latest?.paymentDate]]
    .filter(([,value])=>value!=null);
  if(fields.length) facts(slot,fields);
  if(data) add(slot,'small','Trailing amounts use Yahoo Finance ex-dates through '+data.asOf+' · '+(data.currency||'Currency unavailable'));
  const paid=dates.rows.some(r=>r.paymentDate);
  present(slot,dates,(_,rows)=>table(slot,paid?['Ex-date','Amount','Paid']:['Ex-date','Amount'],
    rows.slice(0,24).map(r=>[r.exDate||r.date,r.amount??r.dividend,...(paid?[r.paymentDate]:[])])));
}

async function indexMeasures(slot,symbol,overview) {
  const pending=notice(slot,'loading');
  const data=await dataset(symbol,'index-stats',{refresh:slot.parentElement.dataset.refresh==='true'});
  pending.remove();
  const values=data.rows.filter(r=>r.symbol===symbol && !r.proxy && r.section==='valuation');
  const breadth=data.rows.find(r=>r.symbol===symbol && !r.proxy && r.section==='breadth');
  const latest=values[0] || {};
  const percent=v=>finite(v)?pct(v*100):null;
  const income=data.rows.find(r=>r.symbol===symbol && !r.proxy && r.section==='indexYield');
  if(income){
    facts(overview,[['Index dividend yield',percent(income.dividendYield)]]);
    evidence(overview,{...income,sourceUrl:income.url},income.provider+' · Index dividend yield');
  }
  const fields=add(slot,'details');
  fields.open=!!values.length;
  add(fields,'summary','Valuation & earnings · '+(latest.asOf||'unavailable'));
  if(!values.length) notice(fields,data.valuationStatus||data.status,'No verified index-level valuation series for '+symbol+'.');
  facts(fields,[['Trailing P/E',latest.pe],['Forward P/E (est.)',latest.forwardPe],
    ['Earnings yield',percent(latest.earningsYield)],...(!income?[['Dividend yield',percent(latest.dividendYield)]]:[]),
    ['Aggregate earnings · USD',latest.earnings],['Earnings growth YoY',percent(latest.earningsGrowth)],
    ['Revenue growth YoY',percent(latest.revenueGrowth)],['Market cap · USD',latest.marketCap]]);
  if(values.length>1){
    add(fields,'h4','Historical valuation');
    trend(fields,values.map(r=>r.pe).reverse(),'Trailing index P/E');
    table(fields,['Period','P/E','Fwd. P/E (est.)'],values.map(r=>[r.asOf,r.pe,r.forwardPe]));
  }
  const market=add(slot,'details');
  market.open=!!breadth;
  add(market,'summary','Market breadth · '+(breadth?.asOf||'unavailable'));
  if(!breadth) notice(market,data.breadthStatus||data.status,'Breadth requires a complete index membership list and same-session quotes for every member.');
  facts(market,[['Advances',breadth?.advances],['Declines',breadth?.declines],['Unchanged',breadth?.flat],
    ['52W highs',breadth?.newHighs],['52W lows',breadth?.newLows]]);
  evidence(slot,data);
}

async function indexView(host,ctx) {
  const {symbol,quote}=ctx;
  const overview=section(host,'Index fundamentals');
  add(overview,'strong',symbol+' · '+(quote?.display_name||'Index'));
  facts(overview,[['Index level',lastPrice(quote)],['52W high',quote?.fifty_two_week_high],['52W low',quote?.fifty_two_week_low]]);
  if(ctx.meta) evidence(overview,{...ctx.meta,asOf:quote?.regular_market_time});
  const exposure=section(host,'Composition');
  indexMeasures(section(host,'Index-level coverage'),symbol,overview);
  notice(exposure,'loading');
  const data=await dataset(symbol,'index',{refresh:host.dataset.refresh==='true'});
  exposure.querySelector('.inst-state')?.remove();
  if(data.proxySymbol) {
    add(exposure,'strong',data.proxySymbol+' · ETF proxy','inst-proxy');
    add(exposure,'p','Holdings, concentration and sector weights below belong to '+data.proxySymbol+'. The chart stays on '+symbol+'.');
  }
  if(data.status==='ok'){
    const slices=data.rows.filter(r=>r.section==='sectors');
    const stocks=data.rows.filter(r=>r.section==='holdings');
    if(slices.length) allocation(exposure,{rows:slices});
    else notice(exposure,'unavailable','Sector weights unavailable.');
    add(exposure,'h4','Largest holdings · '+data.proxySymbol);
    holdings(exposure,stocks);
    link(exposure,'Fund holdings source ↗',stocks[0]?.url);
  } else notice(exposure,data.status,'No verified constituent weights from the available feeds.');
  evidence(exposure,data);
}

async function context(host,ctx){
  const {asset,symbol,quote}=ctx;
  const slot=section(host,({forex:'Central bank rates',crypto:'Network supply',future:'Futures market',commodity:'Commodity market'})[asset]||'Instrument details');
  if(asset==='future'||asset==='commodity') {
    facts(slot,[['Contract',quote?.display_name||symbol],['Exchange',quote?.full_exchange_name],
      ['Expiration',quote?.expiration?localTime(quote.expiration):null],['Settlement',quote?.settlement],
      ['Trading volume',quote?.regular_market_volume]]);
    add(slot,'small','The rolling symbol may change contract. Settlement and expiration require explicit exchange fields.');
  }
  if(asset==='forex'){
    const ticker=symbol.split('=')[0];
    const pair=ticker.length===3?'USD'+ticker:ticker;
    facts(slot,[['Base currency',pair.slice(0,3)],['Quote currency',pair.slice(3)],['Exchange rate',num(lastPrice(quote),5)]]);
  }
  notice(slot,'loading');
  const data=await dataset(symbol,'context',{asset,refresh:host.dataset.refresh==='true'});
  slot.querySelector('.inst-state')?.remove();
  present(slot,data,(item,rows)=>{
    if(asset==='crypto'){
      facts(slot,[['Market cap · USD',item.marketCap],['Market cap rank',item.rank],['24h volume · USD',item.volume],
        ['Circulating supply',item.circulating],['Total supply',item.supply],['Maximum supply',item.maxSupply]]);
      link(slot,'Data provided by CoinGecko ↗',item.url);
    } else if(asset==='forex'){
      for(const row of rows){
        add(slot,'h4',row.currency+' · '+pct(row.rate));
        add(slot,'small',row.name+' · '+row.asOf);
        link(slot,row.provider+' ↗',row.url);
      }
    } else {
      add(slot,'strong',item.market);
      facts(slot,[['Contract units',item.units],['CFTC code',item.code],['Open interest',item.openInterest],
        ['Prior week',rows[1]?.openInterest]]);
      add(slot,'small','Weekly market-wide futures open interest covers all maturities.');
    }
  });
}

function estimates(host,symbol) {
  for(const [resource,name,render] of [
    ['ratings','Analyst consensus',(el,r)=>facts(el,[['Consensus',r.consensus],['Buy',r.buy??r.buyRatingsCount],
      ['Strong buy',r.strongBuy],['Hold',r.hold??r.holdRatingsCount],['Sell',r.sell??r.sellRatingsCount],['Strong sell',r.strongSell]])],
    ['targets','Price targets',(el,r)=>facts(el,[['Low',r.targetLow],['Consensus',r.targetConsensus??r.targetMean],
      ['Median',r.targetMedian],['High',r.targetHigh]])],
    ['estimates','Forecasts',(el,_,rows)=>table(el,['Period','EPS','Revenue','EPS analysts','Revenue analysts','EPS revision'],
      rows.map(r=>[r.date||r.period,r.epsAvg??r.epsMean,r.revenueAvg??r.revenueMean,r.numAnalystsEps??r.numberAnalysts,
        r.numAnalystsRevenue,r.epsRevision]))],
    ['surprises','Historical estimate accuracy',(el,_,rows)=>table(el,['Period','Actual EPS','Estimate','Surprise'],
      rows.map(r=>[r.period,r.actual,r.forecast,pct(r.surprisePercent)]))]
  ]) loadOptional(host,symbol,resource,name,render);
}

function loadOptional(host,symbol,key,name,render,{supplement=false}={}) {
  const slot=section(host,name);
  notice(slot,'loading');
  dataset(symbol,key,{refresh:host.dataset.refresh==='true'}).then(data=>{
    slot.querySelector('.inst-state')?.remove();
    if(supplement && data.status==='unconfigured'){
      slot.hidden=true;
      return;
    }
    if(supplement && data.rows.length){
      render(slot,data.rows[0],data.rows);
      if(!slot.hidden) evidence(slot,data);
    } else present(slot,data,(r,rows)=>render(slot,r,rows));
  });
}

function ownership(host,symbol){
  loadOptional(host,symbol,'statements','Reported shares',(slot,_,rows)=>{
    const report=rows.find(r=>finite(r.sharesOutstanding));
    if(report) facts(slot,[['Shares outstanding',report.sharesOutstanding],['Period end',report.date]]);
    else notice(slot,'unavailable');
  });
  loadOptional(host,symbol,'short-interest','Short interest',(slot,_,rows)=>
    table(slot,['Settlement date','Shares short','Days to cover'],rows.map(r=>[r.asOf,r.shares,r.daysToCover])));
  loadOptional(host,symbol,'positions','Institutional ownership',(slot,r)=>facts(slot,[
    ['Reported',r.date],['Ownership',pct(r.ownershipPercent)],['Institutions',r.investorsHolding],
    ['Shares held',r.numberOf13Fshares]]));
  loadOptional(host,symbol,'float','Shares & float',(slot,r)=>facts(slot,[['Shares outstanding',r.outstandingShares],
    ['Float',r.floatShares],['Free float',pct(r.freeFloat)],
    ['Insider ownership',pct(r.insiderOwnershipPercent)]]));
  loadOptional(host,symbol,'holders','Institutional holders',(slot,_,rows)=>table(slot,['Name','Shares','Reported'],
    rows.map(r=>[r.name,r.share??r.shares,r.filingDate??r.reportDate])));
  loadOptional(host,symbol,'insiders','Insider transactions',(slot,_,rows)=>table(slot,['Date','Name','Shares','Price'],
    rows.map(r=>[r.transactionDate,r.name||r.reportingName,r.change??r.securitiesTransacted,r.transactionPrice??r.price])));
  loadOptional(host,symbol,'filings','Ownership filings',(slot,_,rows)=>{
    const filings=rows.filter(r=>r.form.startsWith('4'));
    if(!filings.length) notice(slot,'empty');
    for(const row of filings.slice(0,12)) link(slot,row.date+' · Form '+row.form+' ↗',row.url);
  });
}

export function mountFundamentals(host,ctx) {
  const {asset,symbol}=ctx;
  if(asset!=='stock'){
    const slot=add(host,'div');
    function load(refresh=false){
      const content=document.createElement('div');
      content.dataset.refresh=String(refresh);
      slot.replaceChildren(content);
      sourcePanel(content,()=>load(true));
      const render=asset==='etf'?fund:asset==='index'?indexView:context;
      render(content,ctx);
    }
    return load();
  }
  const sections=add(host,'div',null,'inst-controls');
  const pane=add(host,'div');
  function show(name,refresh=false){
    const content=document.createElement('div');
    pane.replaceChildren(content);
    content.dataset.refresh=String(refresh);
    let retry=()=>show(name,true);
    sourcePanel(content,()=>retry(),message=>{
      if(content.parentElement!==pane) return;
      const option=Array.from(picker.options).find(o=>o.value===name);
      option.title=message;
      option.textContent=name+(message?' · Limited':'');
      picker.title=message || 'Fundamentals section';
    });
    if(name==='Reports') retry=mountStatements(content,symbol,refresh);
    if(name==='Dividends') {
      const slot=section(content,'Dividend history');
      notice(slot,'loading');
      distributions(slot,ctx);
      loadOptional(content,symbol,'statements','Annual payout history',(el,_,rows)=>{
        const actual=rows.filter(r=>finite(r.payoutRatio));
        if(!actual.length) {el.hidden=true;return;}
        table(el,['Period end','Payout ratio'],actual.map(r=>[r.date,pct(r.payoutRatio*100)]));
        add(el,'small','Calculated from cash dividends paid and positive net income.');
      },{supplement:true});
      loadOptional(content,symbol,'ratios','Reported ratios',(el,r)=>{
        const ratio=r.dividendPayoutRatioTTM??r.payoutRatioTTM;
        const yieldPct=finite(r.dividendYieldTTM)?r.dividendYieldTTM*100:r.dividendYieldIndicatedAnnual;
        if(!finite(ratio) && !finite(yieldPct)) {el.hidden=true;return;}
        facts(el,[...(finite(ratio)?[['Payout ratio',pct(ratio*100)]]:[]),...(finite(yieldPct)?[['Dividend yield',pct(yieldPct)]]:[])]);
      },{supplement:true});
    }
    if(name==='Analysts'){
      add(content,'p','Consensus and target prices are analyst estimates. Actual EPS is reported separately.');
      estimates(content,symbol);
    }
    if(name==='Ownership') ownership(content,symbol);
    if(name==='Valuation'){
      loadOptional(content,symbol,'ratios','Latest trailing ratios',(el,r)=>facts(el,[['P/E',r.peTTM??r.priceToEarningsRatioTTM],
        ['P/B',r.pbQuarterly??r.priceToBookRatioTTM],['P/S',r.psTTM??r.priceToSalesRatioTTM],['EPS',r.epsTTM],
        ['Price / FCF',r.priceToFreeCashFlowRatioTTM],['EV / EBITDA',r.enterpriseValueMultipleTTM]]));
      mountStatements(content,symbol,refresh);
      const search=content.querySelector('input');
      search.value='Valuation';search.oninput();
    }
  }
  const picker=select(sections,'Fundamentals section',['Reports','Valuation','Dividends','Ownership','Analysts'],'Reports',show);
  show('Reports');
}
