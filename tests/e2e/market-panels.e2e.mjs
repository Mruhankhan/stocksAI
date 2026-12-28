import {preview} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:4521}});
const browser=await chromium.launch({channel:'chrome'});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 p.setDefaultTimeout(5000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 let retries=0;
 await p.routeWebSocket('**/ws/**',()=>{});
 await p.routeWebSocket('wss://ais.openwaters.io/v1/stream',socket=>{
   socket.onMessage(payload=>{
     const request=JSON.parse(payload);
     assert.equal(request.type,'subscribe');
     socket.send(JSON.stringify({type:'ack'}));
     socket.send(JSON.stringify({type:'event',mmsi:123456788,lat:59.91,lon:10.74,
       source:'fixture',license:'CC0-1.0',attribution:'Fixture',message:{},msg_type:'PositionReport',
       time:new Date().toISOString()}));
   });
 });
 await p.route('**/api/**',r=>{
   const url=new URL(r.request().url());
   if(url.searchParams.has('refresh')) retries++;
   if(url.pathname==='/api/ais/status') return r.fulfill({json:{configured:false}});
   if(url.pathname==='/api/ais/regional') return r.fulfill({json:{mode:'regional',positions:[
     {mmsi:'123456789',positions:[{latitude:60.15,longitude:24.96,timestamp:Date.now()/1000}]}
   ]}});
   if(url.pathname==='/api/instrument/dividends' && url.searchParams.get('symbol')==='CADL'){
     return r.fulfill({json:{provider:'Fixture',status:'empty',rows:[]}});
   }
   if(url.pathname==='/api/chart'){
     const timestamp=Array.from({length:50},(_,i)=>1700000000+86400*i);
     const prices=timestamp.map((_,i)=>100+Math.sin(i+url.searchParams.get('symbol').length));
     const quote={open:prices,high:prices,low:prices,close:prices,volume:prices.map(()=>0)};
     return r.fulfill({json:{chart:{result:[{timestamp,indicators:{quote:[quote]}}]}}});
   }
   if(url.pathname==='/api/summary') return r.fulfill({json:{result:{current_price:100,instrument_type:'EQUITY',display_name:'Long company name to check header alignment'},providerMeta:{provider:'Test',delayed:true}}});
   if(url.pathname==='/api/instrument/economic' && url.searchParams.has('refresh')){
     return r.fulfill({json:{status:'ok',provider:'Test calendar',rows:[{type:'Economic',date:'2024-06-10',name:'Fixture event',importance:'High',provider:'Test calendar'}]}});
   }
   if(url.pathname==='/api/instrument/statements' && ['GOLD','CADL'].includes(url.searchParams.get('symbol'))){
     return r.fulfill({json:{status:'ok',provider:'Yahoo Finance',delayed:true,fetched:'2025-07-01T00:00:00Z',
       issues:[{provider:'SEC EDGAR',status:'restricted'}],
       rows:[{date:'2024-12-31',period:url.searchParams.get('period'),revenue:500,reportedCurrency:'USD',provider:'Yahoo Finance'}]}});
   }
   if(url.pathname.startsWith('/api/instrument/')) return r.fulfill({json:{status:'restricted',provider:'Test source',rows:[],delayed:true,fetched:'2025-07-01T00:00:00Z'}});
   return r.fulfill({status:503,json:{detail:'Offline'}});
 });
 const go=path=>p.goto(server.resolvedUrls.local[0]+path,{waitUntil:'domcontentloaded'});
 const el=s=>p.locator(s).first();
 const shot=name=>p.screenshot({path:'captures/island/'+name+'.png'});
 await go('maritime.html');
 await el('#port-activity tbody').waitFor();
 assert.match(await el('#port-activity').innerText(),/Helsinki/);
 assert.equal(await el('#ais-provider').textContent(),'Open Waters AIS');
 await p.waitForFunction(()=>document.querySelector('#ais-mode').textContent==='1 in focus');
 assert.match(await el('#port-activity').innerText(),/Oslo/);
 await el('.sea-marker').waitFor();
 await p.getByText('2012 routes',{exact:false}).waitFor();
 await shot('sea-world');
 const layers=p.locator('#world-map input[type=checkbox]');
 await layers.nth(1).uncheck();
 assert.equal(await p.locator('.sea-marker').count(),0);
 await layers.nth(1).check();
 await el('.sea-marker').click();
 await el('#sea-inspector').waitFor();
 await el('#sea-inspector header button').click();
 await el('.sea-jumps button').click();
 assert.equal(await p.locator('.au-nav > *').count(),8);
 assert.equal(await p.locator('.au-nav [data-desk=workspace]').count(),0);
 await el('.island-toggle').waitFor();
 for(const b of await p.locator('.sea-jumps button').all()){
   await b.click();
   if(await b.textContent()!=='Global') await el('#sea-inspector').waitFor();
 }
 await el('.sea-jumps select').selectOption('Strait of Hormuz');
 assert.match(await el('#sea-inspector').textContent(),/20.7M/);
 await shot('sea-detail');
 await el('#demo-toggle').check();
 await el('#map-banner').waitFor();
 await p.setViewportSize({width:390,height:820});
 await el('.sea-jumps select').selectOption('Houston');
 await shot('sea-phone');
 await p.setViewportSize({width:1440,height:900});
 console.log('Map passed');
 await go('terminal.html');
 await p.waitForFunction(()=>document.querySelector('#quote-price')?.textContent.includes('100'));
 await el('.au-nav [data-desk=events]').click();
 const bar='.inst-data .inst-source-state:visible';
 await el(bar).waitFor();
 assert.equal(await p.locator(bar).count(),1);
 await el(bar+' button').click();
 await el(bar+' button:enabled').waitFor();
 assert(retries>0);
 await el('.inst-event-row').waitFor();
 await el('[aria-label="Importance"]').selectOption('Low');
 await el('.inst-timeline button').click();
 await el('.inst-event-row').waitFor();
 assert.match(await el(bar).textContent(),/Partial coverage/);
 const cells=p.locator('.au-matrix td button');
 assert.equal(await cells.count(),25);
 await cells.nth(1).hover();
 await el('.au-pair').waitFor();
 await el('[aria-label="Matrix display"]').selectOption('triangle');
 assert.equal(await cells.count(),15);
 const download=p.waitForEvent('download');
 await el('[aria-label="Export correlation CSV"]').click();
 assert.equal((await download).suggestedFilename(),'correlation.csv');
 await shot('restricted-events');
 await p.getByRole('button',{name:'Fundamentals',exact:true}).first().click();
 for(const name of ['Reports','Valuation','Dividends','Ownership','Analysts']){
   await el('[aria-label="Fundamentals section"]').selectOption(name);
   await el(bar).waitFor();
   assert.equal(await p.locator(bar).count(),1);
   if(name==='Dividends'){
     await p.getByText(/Dividend records could not be verified/).waitFor();
     assert.equal(await p.locator('.inst-block').filter({hasText:'Dividend history'}).locator('dl').count(),0);
   }
 }
 const windowSize=el('[aria-label="Return period in shared sessions"]');
 await windowSize.selectOption('21');
 for(const symbol of ['GOLD','CADL']){
   await el('.au-find').click();
   await el('#shell-command-input').fill(symbol);
   await p.keyboard.press('Enter');
   await p.locator('.inst-label').filter({hasText:symbol+' · Fundamentals'}).waitFor();
   await p.waitForFunction(id=>document.querySelector('.au-matrix thead th:nth-child(2)')?.textContent===id,symbol);
   assert.equal(await windowSize.inputValue(),'21');
   assert.equal(await cells.count(),15);
   for(const period of ['annual','quarterly','ttm']){
     await el('[aria-label="Reporting period"]').selectOption(period);
     await el('.inst-ledger table').waitFor();
     assert.match(await el(bar).textContent(),/Partial coverage.*SEC EDGAR/);
     assert.equal(await p.locator(bar).count(),1);
   }
   await el(bar+' button').click();
   await el('.inst-ledger table').waitFor();
   assert.equal(await el('[aria-label="Reporting period"]').inputValue(),'ttm');
 }
 console.log('Provider states and linked matrix passed');
 await el('[aria-label="Fundamentals section"]').selectOption('Dividends');
 await p.getByText(/No cash dividends reported for CADL/).waitFor();
 await go('paper.html');
 await el('#pp-ticket input[name=symbol]').fill('AAPL');
 await el('#pp-ticket input[name=qty]').fill('89898');
 await el('#pp-ticket button[type=submit]').click();
 await el('#pp-budget').waitFor();
 await shot('paper-warning');
 assert(!await el('#pp-orders').textContent().then(s=>s.includes('89898')));
 assert.deepEqual(errors,[]);
 console.log('Ticket passed');
}finally{await browser.close();await server.close();}
