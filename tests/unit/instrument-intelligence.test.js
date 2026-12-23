import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyMetrics,performance,distributionStats} from '../../frontend/terminal/instrument-metrics.js';
import {instrumentType} from '../../frontend/terminal/instruments.js';
import {groupNews,newsSelection} from '../../frontend/terminal/instrument-news.js';
import {describe} from '../../frontend/terminal/financial-statements.js';
import {isUpcoming} from '../../frontend/terminal/instrument-events.js';
import {safeUrl,format} from '../../frontend/terminal/instrument-ui.js';
import {dataset} from '../../frontend/services/instrument-data.js';

const time=s=>Date.parse(s+'T12:00:00Z')/1000;
const series=Array.from({length:380},(_,i)=>({time:time('2024-01-01')+i*86400,close:50+i,high:51+i,low:49+i,volume:i===379?50:100}));

test('asset routing handles aliases, funds and provider-specific crypto labels',()=>{
  for(const [type,ids] of Object.entries({crypto:['BTC-USD','ETH-USD'],forex:['EURUSD','JPY=X'],
    future:['GC=F','CL1!','SI=F','NG=F'],index:['^NDX','^GSPC','^DJI','^RUT'],etf:['SMH','SPY','QQQ']})) {
    for(const id of ids) assert.equal(instrumentType(id),type);
  }
  assert.equal(instrumentType('XYZ',{instrument_type:'ETF'}),'etf');
  assert.equal(instrumentType('ABC',{instrument_type:'CRYPTOCURRENCY'}),'crypto');
});

test('daily indicators share existing warmups and matched return conventions',()=>{
  const result=dailyMetrics(series,series);
  assert.equal(result.average,100);
  assert.equal(result.moving.length,8);
  assert.equal(result.moving[0].value,419.5);
  assert.equal(result.beta,1);
  assert.equal(result.atr,2);
  assert.equal(result.rsi,100);
  assert.equal(result.drawdown,0);
  assert.equal(result.annual,result.deviation*Math.sqrt(252));
  const short=dailyMetrics(series.slice(0,5));
  for(const field of ['rsi','macd','annual','deviation','historical','beta','average','high','low']) assert.equal(short[field],null,field);
  assert.ok(short.moving.every(m=>m.value===null && m.distance===null));
});

test('calendar returns do not substitute inception or out-of-window prices',()=>{
  const bars=[{time:time('2025-02-28'),close:40},{time:time('2025-03-28'),close:45},{time:time('2025-03-31'),close:50}];
  const points=Object.fromEntries(performance(bars,[{time:time('2015-03-31'),close:20}]).map(p=>[p.label,p.value]));
  assert.equal(points['1M'],25);
  assert.equal(points['1Y'],null);
  assert.equal(points['1W'],null);
  assert.equal(points['10Y'],150);
  assert.equal(points.YTD,null);
});

test('distribution sums use real ex-dates and matching currency only',()=>{
  const stats=distributionStats([
    {type:'dividends',currency:'USD',amount:10,date:'2026-01-01'},
    {type:'dividends',currency:'USD',amount:2,date:'2025-10-01'},
    {type:'dividends',currency:'EUR',amount:5,date:'2025-09-01'},
    {type:'dividends',currency:'USD',amount:1,date:'2024-10-01'},
  ],50,time('2025-12-01'),'USD');
  assert.equal(stats.annual,2);
  assert.equal(stats.growth,100);
  assert.equal(stats.yieldPct,4);
  assert.equal(distributionStats([],50,time('2025-12-01'),'USD').annual,null);
});

test('financial metric descriptions handle zero and separate growth fields',()=>{
  assert.equal(describe('grossMargin').display(0),'0.00%');
  assert.equal(describe('yoy.epsDiluted').read({epsDiluted:2,yoy:{epsDiluted:.3}}),.3);
  assert.equal(describe('eps').display(null),'—');
  assert.equal(format(NaN),'—');
});

test('headline group requires nearby dates and phrase overlap, preserves both links',()=>{
  const a={published:'2026-01-01',category:'Earnings',ticker:'XYZ',title:'Company announces quarterly earnings results',url:'https://example.org/a'};
  const b={...a,published:'2026-01-02',title:'Company announces quarterly earnings growth',url:'https://example.org/b'};
  const c={...a,category:'Industry',published:'2026-02-01'};
  const groups=groupNews([a,b,c]);
  assert.equal(groups.length,2);
  assert.equal(groups[0].related[0].url,b.url);
  assert.deepEqual(newsSelection([a,b,c],{query:'XYZ quarterly',category:'Earnings'}),[b,a]);
  assert.equal(safeUrl('javascript:void(0)'),null);
  assert.equal(safeUrl('https://x:secret@example.org/'),null);
  assert.equal(safeUrl('https://example.org/'),'https://example.org/');
});

test('date-only events remain upcoming throughout their Eastern calendar day',()=>{
  const now=new Date('2025-05-06T01:00:00Z');
  assert.ok(isUpcoming({date:'2025-05-05'},now));
  assert.ok(!isUpcoming({date:'2025-05-05',time:'2025-05-05T12:00:00-04:00'},now));
});

test('client deduplicates requests and handles empty-success and network failures',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async ()=>{
    calls++;
    if(calls===3) throw Error('offline');
    return {ok:true,json:async()=>({status:'ok',rows:calls===1?[{name:'test'}]:[]})};
  });
  const [first,second]=await Promise.all([dataset('XYZ','news'),dataset('XYZ','news')]);
  assert.equal(calls,1);assert.equal(first,second);
  assert.equal((await dataset('XYZ','news',{refresh:true})).status,'unavailable');
  assert.equal((await dataset('XYZ','news',{topic:'ai'})).status,'unavailable');
});
