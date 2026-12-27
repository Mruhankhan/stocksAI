import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderedBars} from '../../frontend/components/charts/chart-studies.js';
import {PORTS} from '../../frontend/maritime/reference.js';
import {describePort} from '../../frontend/maritime/corridors.js';

test('dojis survive malformed revisions, duplicate timestamps and invalid volume',()=>{
  const flat={time:1700000000,open:10,high:10,low:10,close:10,volume:0};
  const next={...flat,time:flat.time+60,low:9,high:12,close:11};
  const input=[next,{...flat,volume:1},flat,{...flat,volume:-1},{...next,high:10},
    {...next,low:12},{...next,high:Infinity},{...next,time:NaN},null];
  assert.deepEqual(orderedBars(input),[flat,next]);
});

test('location metadata keeps separate units and does not invent throughput',()=>{
  const locations=PORTS.map(describePort);
  for(const p of locations){
    assert(p.name && p.types && p.overview);
    assert(p.weight>=0 && p.weight<=1);
    if(!p.source) assert.equal(p.weight,0);
    if(p.locode) assert.match(p.locode,/^[A-Z0-9]{5}$/);
  }
  assert.match(locations.find(p=>p.name==='Strait of Hormuz').volume,/maritime oil trade/);
  assert.match(locations.find(p=>p.name==='Shanghai').volume,/TEU/);
});
