import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const url=process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4337';
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width:1536,height:960},reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(25000);
const sectors='XLK XLY XLC XLV XLF XLE XLI XLU XLB XLRE XLP'.split(' ');
const groups={Indices:['^GSPC','^NDX','^DJI','^RUT','^VIX'],Sectors:sectors,
  Commodities:['GC=F','SI=F','CL=F','NG=F'],FX:['DX-Y.NYB','EURUSD=X','JPY=X','GBPUSD=X']};
const first=s=>page.locator(s).first();
async function check(button,symbol) {
  const pending=page.waitForRequest(req=>{
    const u=new URL(req.url());
    return u.pathname==='/api/chart' && u.searchParams.get('symbol')===symbol && u.searchParams.get('interval')==='5m';
  });
  await button.click();
  await pending;
  assert.equal(await first('#quote-symbol').innerText(),symbol);
}
try {
  await page.goto(url+'/terminal.html?interval=5m');
  await first('.sector-map button').waitFor({timeout:60000});
  for(const [category,symbols] of Object.entries(groups)){
    await page.locator('.overview-label').getByText(category,{exact:true}).click();
    const rows=page.locator('[data-overview]');
    assert.equal(await rows.count(),symbols.length);
    for(const [i,symbol] of symbols.entries()) await check(rows.nth(i),symbol);
    console.log('PASS',category,symbols.length);
  }
  await page.locator('.overview-label').getByText('Sectors',{exact:true}).click();
  for(const symbol of sectors){
    const tile=first('[data-sector="'+symbol+'"]');
    assert.equal(await tile.locator('span').textContent(),await first('[data-overview="'+symbol+'"] span:last-child').textContent());
    await check(tile,symbol);
  }
  console.log('PASS 11 sector tiles');
  for(const symbol of ['AAPL','NVDA','SPY','QQQ','XLY']){
    await page.goto(url+'/terminal.html?symbol='+symbol+'&interval=1D');
    await first('.au-instrument header strong').waitFor();
    assert.equal(await first('.au-instrument header strong').innerText(),symbol);
    for(const tab of ['News','Fundamentals','Events','Overview']){
      await page.locator('.instrument-tabs').getByText(tab,{exact:true}).click();
      await page.waitForFunction(()=>!document.querySelector('.inst-data').textContent.includes('Loading'));
      assert.ok(await first('.inst-data').innerText());
      if(tab==='Fundamentals') assert.match(await first('.inst-data').innerText(),['AAPL','NVDA'].includes(symbol)?/Income statement/i:/Top holdings/i);
    }
    console.log('PASS instrument tabs',symbol);
  }
  const matrix=first('.au-matrix');
  await matrix.locator('td button').first().waitFor({timeout:60000});
  const size=await matrix.locator('td button').first().boundingBox();
  assert.equal(size.width,size.height);
  await matrix.locator('[aria-label="Matrix display"]').selectOption('triangle');
  const n=await matrix.locator('tbody tr').count();
  assert.equal(await matrix.locator('td button').count(),n*(n+1)/2);
  await matrix.locator('td button').nth(1).click();
  await matrix.locator('[aria-label="Expand correlation matrix"]').click();
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:850});
    await matrix.locator('figure svg').last().waitFor();
    assert.equal(await matrix.locator('figure svg').count(),2);
    assert(await matrix.locator('.au-scale').isVisible());
  }
  const download=page.waitForEvent('download');
  await matrix.locator('[aria-label="Export correlation CSV"]').click();
  assert.equal((await download).suggestedFilename(),'correlation.csv');
  assert.deepEqual(errors,[]);
  console.log('PASS matrix modes, plots, resize, CSV');
} finally {await browser.close();}
