import { alignedDailyReturns, covarianceMatrix, returnsByTime } from '#lib/portfolio.js';
import { drawdownSeries, MIN_DAILY_RETURNS } from '#lib/quant/analytics.js';
import { sma, ema, rsi, macd, atr } from '#lib/quant/indicators.js';

const day = 86400;
const finite = Number.isFinite;
const last = items => items.at(-1);
const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
const change = (price,base) => finite(price) && finite(base) && base>0 ? (price/base-1)*100 : null;

function monthEnd(time, count) {
  const date=new Date(time*1000);
  const d=date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth()-count);
  const finalDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(d,finalDay));
  return date.getTime()/1000;
}

// Anchor every return to a real session on or before the calendar boundary.
// A missing ten-year baseline must not become a listing-to-date return.
export function performance(bars,archive=[]) {
  const latest=last(bars);
  if(!latest) return [];
  const {time,close}=latest;
  const year=new Date(time*1000).getUTCFullYear();
  const baseline=(target)=>{
    const acceptable=bar=>Math.floor(bar.time/day)<=Math.floor(target/day) && bar.time>=target-7*day;
    return bars.findLast(acceptable) ?? archive.findLast(acceptable);
  };
  return [['1D',null],['1W',time-7*day],['1M',1],['3M',3],['6M',6],
    ['YTD',Date.UTC(year,0,1)/1000-day],['1Y',12],['3Y',36],['5Y',60],['10Y',120]]
    .map(([label,limit])=>{
      const start=limit===null?bars.at(-2):baseline(limit<=120 ? monthEnd(time,limit) : limit);
      return {label,value:change(close,start?.close),start:start?.time,end:time};
    });
}

export function dailyMetrics(bars,benchmark=[],crypto=false) {
  if(!bars.length) return null;
  const {time,close}=last(bars);
  const range=bars.filter(b=>b.time>time-364*day);
  const year=bars.filter(b=>b.time>=time-365*day);
  const hasYear=bars[0].time<=time-364*day;
  const high=hasYear?Math.max(...range.map(b=>b.high)):null;
  const low=hasYear?Math.min(...range.map(b=>b.low)):null;
  const observations=[...returnsByTime(year).values()];
  const dispersion=values=>values.length>=MIN_DAILY_RETURNS
    ?Math.sqrt(covarianceMatrix({returns:values}).covariances.returns.returns)*100:null;
  const deviation=dispersion(observations);
  const volume=bars.slice(-21,-1).map(b=>b.volume).filter(v=>finite(v) && v>0);
  const average=volume.length===20?mean(volume):null;
  const aligned=alignedDailyReturns(new Map([['asset',year],['benchmark',benchmark]]));
  let beta=null;
  if(aligned.observations>=MIN_DAILY_RETURNS) {
    const {covariances}=covarianceMatrix(aligned.bySymbol);
    if(covariances.benchmark.benchmark>0) beta=covariances.asset.benchmark/covariances.benchmark.benchmark;
  }
  const closes=bars.map(b=>b.close);
  const moving=[[sma,'SMA',[20,50,100,200]],[ema,'EMA',[9,21,50,200]]].flatMap(([fn,name,periods])=>
    periods.map(period=>{
      const value=last(fn(closes,period));
      return {label:name+' '+period,value,distance:change(close,value)};
    }));
  const convergence=macd(closes);
  const drawdowns=drawdownSeries(year,'close');
  return {average, high, low, beta, observations:observations.length, betaCount:aligned.observations,
    annual:deviation==null?null:deviation*Math.sqrt(crypto?365:252), deviation,
    historical:observations.length>=30?dispersion(observations.slice(-30))*Math.sqrt(crypto?365:252):null,
    drawdown:year.length>1 && year.every(b=>b.close>0)?Math.min(...drawdowns.map(p=>p.value))*100:null,
    rsi:last(rsi(closes)),atr:last(atr(bars)),macd:last(convergence.macd),signal:last(convergence.signal),
    moving,time,close,begin:year[0].time};
}

export function distributionStats(actions,price,asOf,currency) {
  if(!finite(asOf)) return {};
  const date=new Date(asOf*1000).toISOString().slice(0,10);
  const payments=actions.filter(r=>r.type==='dividends' && r.date<=date && finite(r.amount)
    && r.currency && r.currency===currency);
  const start=months=>new Date(monthEnd(asOf,months)*1000).toISOString().slice(0,10);
  function total(from,to) {
    const rows=payments.filter(p=>p.date>from && p.date<=to);
    return rows.length?rows.reduce((sum,row)=>sum+row.amount,0):null;
  }
  const annual=total(start(12),date), prior=total(start(24),start(12));
  return {annual,quarter:total(start(3),date),growth:change(annual,prior),
    yieldPct:annual!==null && price>0?annual/price*100:null,exDate:payments[0]?.date};
}
