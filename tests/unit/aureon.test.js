import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchMarketChart } from '#services/market-data.js';
import { alignedDailyReturns, correlationMatrix } from '#lib/portfolio.js';
import { paneLayout, panes } from '#components/charts/chart-studies.js';

test('provider revisions replace earlier volume before aggregation and malformed ranges are skipped',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({
    providerMeta:{stale:true},
    chart:{result:[{timestamp:[120,60,120,180,240],indicators:{quote:[{
      open:[14,10,14,14,14], close:[16,14,15,16,null], high:[17,15,18,15,16],
      low:[13,9,13,12,13], volume:[100,20,90,1,1]
    }]}}]}
  }));
  const bars=await fetchMarketChart('TEST','5m');
  assert.deepEqual([...bars],[{time:0,open:10,close:15,high:18,low:9,volume:110}]);
  assert.equal(bars.providerMeta.stale,true);
});

test('failed chart requests surface the source error',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({detail:'No history'},{status:404}));
  await assert.rejects(fetchMarketChart('TEST','1m'),{message:'No history',kind:'not_found'});
});

test('daily matrix rejects mismatched return windows, deduplicates, then limits observations',()=>{
  const series=times=>times.map(time=>({time,close:100+time}));
  const prices=new Map([['A',series([6,5,4,3,2,1,3])],['B',series([1,2,4,5,6])]]);
  assert.deepEqual(alignedDailyReturns(prices).times,[2,5,6]);
  const last=alignedDailyReturns(prices,2);
  assert.equal(last.startTime,4);
  assert.deepEqual(last.times,[5,6]);
  assert.equal(last.observations,2);
});

test('matrix preserves negative correlation and represents undefined coefficients with null',()=>{
  const {correlations:c}=correlationMatrix({a:[1,2,3],b:[4,2,0],flat:[0,0,0],short:[0]});
  assert.equal(c.a.b,-1);
  assert.equal(c.a.a,1);
  assert.equal(c.b.a,c.a.b);
  assert.equal(c.flat.a,null);
  assert.equal(c.flat.flat,null);
  assert.equal(c.a.short,null);
});

test('indicator layout leaves at least 30% for price without overlapping on a short display',()=>{
  const enabled=Object.fromEntries(panes.map(k=>[k,true]));
  for(const height of [90,350,800]){
    const rows=paneLayout(height,enabled,{volume:.8,rsi:.6});
    assert.ok(rows[0].top>=height*.3-1e-6);
    for(const [index,row] of rows.entries()){
      assert.ok(row.height>0);
      assert.ok(Math.abs(row.top+row.height-(rows[index+1]?.top??height))<1e-6);
    }
  }
});
