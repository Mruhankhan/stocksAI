/** Live terminal checks. No article/price fixtures. Start the built FastAPI site first. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolveSymbol} from '../../frontend/terminal/instruments.js';

const url=process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4185';
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width:1536,height:960},reducedMotion:'reduce'});
const dir='captures/instrument';
await mkdir(dir,{recursive:true});
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message);});
page.setDefaultTimeout(32000);
const dock=page.locator('.au-instrument');
const drawer=page.locator('.au-news-drawer');
const tab=label=>dock.locator('.instrument-tabs').getByText(label,{exact:true}).click();
const shot=name=>page.screenshot({path:dir+'/'+name+'.png'});
const waitContent=async el=>{
  await el.locator('.inst-data').first().waitFor();
  await el.locator('[data-status=loading]').first().waitFor({state:'detached'});
};
const chart=()=>page.locator('#price-chart').boundingBox();
const activate=async raw=>{
  // Exercise the terminal form used by the symbol picker, including FX aliases.
  await page.locator('#symbol-input').evaluate((input,symbol)=>{
    input.value=symbol;input.form.requestSubmit();
  },raw);
  const ticker=resolveSymbol(raw);
  await page.waitForFunction(s=>document.querySelector('#quote-symbol')?.textContent===s &&
    document.querySelector('.au-instrument header strong')?.textContent===s,ticker);
  await page.waitForFunction(()=>document.querySelector('#chart-loading')?.hidden);
  assert.ok(await page.locator('#chart-error').isHidden(),ticker+' chart unavailable');
};
const cases={
  stock:['AAPL','NVDA','AMD','MU','MRVL','ALAB'],etf:['SPY','QQQ','SMH'],index:['^GSPC','^NDX','^DJI','^RUT'],
  future:['GC=F','SI=F','CL=F','NG=F'],forex:['EURUSD','JPY=X'],crypto:['BTC-USD','ETH-USD']
};
const proxy={'^GSPC':'SPY','^NDX':'QQQ','^DJI':'DIA','^RUT':'IWM'};
const overflow=async el=>assert.ok(await el.evaluate(n=>n.scrollWidth<=n.clientWidth+2),
  'Unexpected horizontal scrolling in '+await el.getAttribute('class'));
const bad=/(?:unsupported instrument|\bNaN\b|\bundefined\b|\bInfinity\b)/i;
try {
  await page.goto(url+'/terminal.html?symbol=AAPL&interval=1D');
  await dock.locator('.inst-returns').waitFor();
  await page.locator('.sector-map button').first().waitFor();
  await shot('overview');
  const summary=dock.getByText('Instrument summary',{exact:true});
  await summary.click();
  await page.waitForFunction(()=>!document.querySelector('.au-instrument details[open]')?.textContent.includes('Loading description'));
  assert.match(await dock.innerText(),/Country/);
  await summary.click();
  const original=await chart();
  await page.getByRole('button',{name:'Toggle news panel'}).click();
  await drawer.locator('.inst-news').first().waitFor();
  assert.deepEqual(await chart(),original);
  assert.ok((await drawer.boundingBox()).x >= original.x+original.width,'Drawer covers the price axis');
  await drawer.locator('.inst-news summary').first().click();
  assert.match(await drawer.locator('.inst-news[open] a').first().getAttribute('href'),/^https:\/\//);
  await drawer.getByLabel('Sort news').selectOption('Relevance');
  await drawer.getByLabel('Search news').fill('AAPL');
  assert.ok(await drawer.locator('.inst-news').count());
  await drawer.getByLabel('Search news').clear();
  await drawer.getByRole('button',{name:'Refresh news'}).click();
  await waitContent(drawer);
  await shot('drawer');
  await drawer.getByRole('button',{name:'Markets',exact:true}).click();
  await drawer.getByLabel('Market topic').selectOption('ai');
  await drawer.locator('.inst-news').first().waitFor();
  await drawer.getByLabel('News category').selectOption('Industry');
  await drawer.getByLabel('News category').selectOption('All categories');
  const more=drawer.getByLabel('Show more headlines');
  if(await more.count()){
    await more.click();
    assert.ok(await drawer.locator('.inst-news').count()>10);
  }
  await drawer.getByRole('button',{name:'Watchlist',exact:true}).click();
  await drawer.locator('.inst-watch-row').nth(1).click();
  await drawer.locator('.inst-news').first().waitFor();
  assert.equal(await page.locator('#quote-symbol').innerText(),'AAPL');
  await drawer.getByRole('button',{name:'Events',exact:true}).click();
  await drawer.locator('.inst-event-row').first().waitFor();
  await drawer.getByLabel('Event view').selectOption('Calendar');
  await drawer.locator('.inst-calendar').waitFor();
  await drawer.getByLabel('Next month').click();
  await drawer.getByLabel('Current month').click();
  await drawer.locator('.inst-calendar button.has-event').first().click();
  await drawer.locator('.inst-event-row').first().waitFor();
  await drawer.getByLabel('Current month').click();
  await shot('calendar');
  const readings=drawer.locator('.inst-readings');
  await readings.locator('summary').first().click();
  await readings.locator('tbody tr, [data-status]:not([data-status=loading])').first().waitFor();
  const observations=await readings.locator('tbody tr').count();
  if(observations) {
    assert.match(await readings.innerText(),/CPI|Nonfarm payrolls|Unemployment rate/);
    assert.equal(await readings.locator('tbody a[href^="https://data.bls.gov/"]').count(),observations);
  }
  console.log('Economic readings',observations);
  await drawer.getByRole('button',{name:'Symbol',exact:true}).click();
  await activate('NVDA');
  await page.waitForFunction(()=>document.querySelector('.inst-drawer-title span')?.textContent==='NVDA');
  await drawer.locator('.inst-news').first().waitFor();
  await drawer.getByLabel('Close news panel').click();
  await activate('AAPL');
  console.log('PASS drawer, dimensions, articles, filters, refresh, watchlist, events and symbol sync');
  await tab('Fundamentals');
  await dock.locator('.inst-ledger').first().waitFor();
  await dock.getByLabel('Reporting period').selectOption('quarterly');
  await waitContent(dock);
  await dock.getByLabel('Search financial metrics').fill('Revenue');
  await dock.getByRole('button',{name:'Chart Revenue',exact:true}).first().click();
  await dock.locator('.inst-trend').first().waitFor();
  await shot('quarterly');
  await dock.getByLabel('Reporting period').selectOption('ttm');
  await waitContent(dock);
  assert.match(await dock.innerText(),/Trailing 12 months/);
  for(const s of ['Ownership','Analysts','Dividends','Valuation','Reports']){
    await dock.getByLabel('Fundamentals section').selectOption(s);
    await waitContent(dock);
    if(s==='Ownership') assert.match(await dock.innerText(),/Reported shares/);
    if(s==='Dividends') assert.match(await dock.innerText(),/Annual payout history/);
    assert.doesNotMatch(await dock.innerText(),bad);
  }
  await tab('Overview');
  console.log('PASS reporting periods, search, chart selection, ownership, dividends and estimates');
  for(const [type,symbols] of Object.entries(cases)){
    for(const symbol of symbols) {
      if(symbol!=='AAPL') await activate(symbol);
      await dock.locator('.inst-returns').waitFor();
      await overflow(dock);
      assert.equal(await dock.locator('.inst-returns strong').count(),10);
      await tab('News');
      await waitContent(dock);
      const count=await dock.locator('.inst-news').count();
      assert.ok(count>0 || await dock.locator('.inst-state').count()>0,'No news or source explanation for '+symbol);
      await tab('Fundamentals');
      await waitContent(dock);
      const text=await dock.innerText();
      assert.doesNotMatch(text,bad,symbol);
      if(type==='stock') assert.match(text,/Income statement/);
      if(type==='index') {
        assert.ok(text.includes(proxy[symbol]+' · ETF proxy'));
        assert.match(text,/Valuation & earnings/);
        assert.match(text,/Market breadth/);
        assert.equal(await page.locator('#quote-symbol').innerText(),symbol);
      }
      if(type==='etf') assert.match(text,/Top holdings/);
      if(type==='forex') assert.match(text,/Central bank rates/);
      if(type==='crypto') assert.match(text,/Network supply/);
      if(type==='future') assert.match(text,/Futures market/);
      await overflow(dock);
      if(['AAPL','SPY','^GSPC','EURUSD','GC=F','BTC-USD'].includes(symbol)){
        await shot('fundamentals-'+symbol.replace(/[^\w]/g,''));
      }
      await tab('Events');
      await waitContent(dock);
      await dock.locator('.inst-event-row').first().waitFor();
      await dock.getByLabel('Event view').selectOption('Historical');
      await dock.locator('.inst-event-row summary').first().click();
      assert.match(await dock.locator('.inst-event-row[open] a').first().getAttribute('href'),/^https:\/\//);
      await tab('Overview');
      console.log('PASS',symbol,type,count+' news groups displayed');
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Toggle news panel').click();
  await drawer.locator('.inst-news').first().waitFor();
  await overflow(drawer);await shot('mobile');
  await drawer.getByLabel('Close news panel').click();
  await page.route('**/api/instrument/news?*',route=>route.abort('failed'));
  await page.getByLabel('Toggle news panel').click();
  await drawer.getByLabel('Refresh news').click();
  await drawer.locator('[data-status=unavailable]').waitFor();
  await page.unroute('**/api/instrument/news?*');
  await drawer.getByLabel('Refresh news').click();
  await drawer.locator('.inst-news').first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS mobile, missing-provider state and recovery');
} catch(error){
  console.error((await dock.allInnerTexts()).join(' ').slice(0,550));
  await shot('failure');
  throw error;
} finally { await browser.close(); }
