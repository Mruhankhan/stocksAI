import assert from 'node:assert/strict';
import {categories} from '../../frontend/terminal/instruments.js';

const url=process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4337';
const queue=Object.values(categories).flat();
async function verify() {
  while(queue.length){
    const {chart}=queue.shift();
    try {
      const query=new URLSearchParams({symbol:chart,interval:'5m'});
      const [history,quote]=await Promise.all(['chart','summary'].map(async path=>{
        const response=await fetch(url+'/api/'+path+'?'+query,{signal:AbortSignal.timeout(35000)});
        assert.ok(response.ok,path+' HTTP '+response.status);
        return response.json();
      }));
      const result=history.chart.result[0];
      assert.equal(result.meta.symbol,chart);
      assert.ok(result.timestamp.length);
      assert.equal(quote.result.symbol,chart);
      assert.ok(Number.isFinite(quote.result.current_price));
      console.log('PASS',chart,history.providerMeta.provider,quote.providerMeta.provider);
    } catch(error) {
      process.exitCode=1;
      console.error('FAIL',chart,error.message);
    }
  }
}
await Promise.all([verify(),verify()]);
