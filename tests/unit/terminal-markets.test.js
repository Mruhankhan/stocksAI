import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,sectors,resolveSymbol,instrumentType} from '../../frontend/terminal/instruments.js';
import {sectorWeights,movement} from '../../frontend/terminal/markets.js';

test('market symbols survive URL and input normalization without proxy substitution',()=>{
  for(const {chart,proxy} of Object.values(categories).flat()){
    assert.equal(resolveSymbol(new URLSearchParams({symbol:chart}).get('symbol')),chart);
    assert.notEqual(chart,proxy);
  }
  for(const {display,chart} of [...categories.Commodities,...categories.FX]) assert.equal(resolveSymbol(display),chart);
  for(const s of ['AAPL','NVDA']) assert.equal(instrumentType(s,{instrument_type:'EQUITY'}),'stock');
  for(const s of ['SPY','QQQ',...sectors.map(([id])=>id)]) assert.equal(instrumentType(s),'etf');
});

test('sector sizing needs positive reported weights for every sector',()=>{
  const rows=sectors.map(([,sector],index)=>({sector,weightPercentage:index+1}));
  assert.deepEqual(sectorWeights({rows:[...rows].reverse()}),rows.map(row=>row.weightPercentage));
  assert.equal(sectorWeights({rows:rows.slice(1)}),null);
  assert.equal(sectorWeights({status:'unconfigured'}),null);
  assert.equal(movement({regular_market_price:1}),null);
});
