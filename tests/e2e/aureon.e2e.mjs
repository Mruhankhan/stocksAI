import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const url=process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4296';
const browser=await chromium.launch({channel:'chrome'});
const dir='captures/aureon';
await mkdir(dir,{recursive:true});
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
page.setDefaultTimeout(8000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const one=selector=>page.locator(selector).first();
const wait=async()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const ready=async()=>page.waitForFunction(()=>document.querySelector('#price-chart')?.hasAttribute('aria-description') && document.querySelector('#chart-loading')?.hidden,null,{timeout:30000});
const drawings=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stocksai.drawings')||'[]'));
async function drag(x,y,endX,endY) {
  await page.mouse.move(x,y); await page.mouse.down();
  await page.mouse.move(endX,endY,{steps:12}); await page.mouse.up(); await wait();
}
async function check(label,body) {
  try { await body(); console.log('PASS',label); }
  catch (e) { process.exitCode=1; console.error('FAIL',label,e.message.slice(0,450)); await page.keyboard.press('Escape'); }
}
try {
  await page.goto(url+'/terminal.html');
  await ready();
  await check('Keyboard commands',async()=>{
    await page.keyboard.press('/'); await one('#shell-command-input').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await one('.sector-map button').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    await page.keyboard.press('Control+k'); await one('#shell-command-input').fill('Show Allocation');
    await page.keyboard.press('Enter'); await one('#shell-command').waitFor({state:'hidden'});
  });
  await check('Allocation and coefficient inspection',async()=>{
    await one('.au-key button').hover(); await one('.au-ring circle.au-lit').waitFor();
    await one('.au-tip').waitFor({state:'visible'});
    await one('.au-key button').click();
    await one('.au-matrix td button').hover(); await one('.au-matrix .au-pair').waitFor({state:'visible'});
    assert.match(await one('.au-matrix .au-pair').innerText(),/1\.0000\s+\(n=\d+\)/);
    await one('.au-matrix td button').click();
    for(const [name,selector] of [['allocation','.au-ring'],['correlation matrix','.au-matrix table']]){
      const small=await one(selector).boundingBox();
      await one('[aria-label="Expand '+name+'"]').click();
      const large=one('dialog[open] '+selector);
      await large.waitFor(); await wait();
      assert((await large.boundingBox()).width>small.width);
      await page.keyboard.press('Escape');
    }
  });
  await check('Create, edit, move, delete and undo a drawing',async()=>{
    const {x,y}=await one('#price-chart').boundingBox();
    await one('[data-tool=trend]').click();
    await drag(x+160,y+140,x+350,y+90);
    const [initial]=await drawings(); assert.equal(initial.type,'trend');
    await one('.ac-properties [aria-label=Thickness]').selectOption('3');
    assert.equal((await drawings())[0].width,3);
    await drag(x+350,y+90,x+390,y+115);
    const [resized]=await drawings();assert.notDeepEqual(resized.points[1],initial.points[1]);
    await drag(x+275,y+128,x+300,y+152);
    assert.notDeepEqual((await drawings())[0].points[0],resized.points[0]);
    await one('.ac-properties [aria-label=Delete]').click();
    assert.equal((await drawings()).length,0);
    await one('.ac-tools [aria-label=Undo]').click();assert.equal((await drawings()).length,1);
  });
  await check('Refresh persisted drawing and switch chart theme',async()=>{
    await page.reload();await ready();
    await one('.island-toggle').click();
    if(!await one('[data-panel-id=settings]').isVisible()) await one('.island-page').click();
    await one('[data-panel-id=settings]').click();
    await one('.ac-dialog [aria-label=Theme]').selectOption('Arctic Blue');
    await page.getByRole('button',{name:'Drawings',exact:true}).click();
    await one('.ac-row button[aria-label=Delete]').waitFor();
    await page.keyboard.press('Escape');
  });
  await check('Watchlist resize and persistence',async()=>{
    const panel=one('[data-panel=watchlist]');
    const rect=await panel.boundingBox();
    await drag(rect.x+rect.width+3,rect.y+80,rect.x+rect.width+50,rect.y+80);
    const changed=await panel.boundingBox();
    assert(changed.width>rect.width+20,JSON.stringify(changed));
    await page.reload();await ready();
    assert(Math.abs((await panel.boundingBox()).width-changed.width)<6);
  });
  await check('Maximize and restore price chart',async()=>{
    const chart=one('#price-chart'),before=await chart.boundingBox();
    await one('.dv-groupview:has([data-panel=chart]) [aria-label="Maximize or restore"]').click();await wait();
    await page.waitForFunction(width=>document.querySelector('#price-chart').clientWidth>width+50,before.width);
    await one('.dv-groupview:has([data-panel=chart]) [aria-label="Maximize or restore"]').click();await wait();
    await page.waitForFunction(width=>Math.abs(document.querySelector('#price-chart').clientWidth-width)<5,before.width);
    await one('[data-panel=watchlist]').waitFor({state:'visible'});
  });
  await check('Linked watchlist updates chart and instrument',async()=>{
    await one('[data-watch-symbol=MSFT]').click();await ready();
    await page.waitForFunction(()=>document.querySelector('.au-instrument strong')?.textContent==='MSFT');
    assert.equal(await one('#quote-symbol').innerText(),'MSFT');
  });
  await check('Independent instrument stays on the prior symbol',async()=>{
    await one('.dv-groupview:has([data-panel=instrument]) .dv-active-tab').click({button:'right'});
    await page.getByRole('button',{name:'Independent',exact:true}).click();
    await one('[data-watch-symbol=SPY]').click();await ready();
    assert.equal(await one('.au-instrument strong').innerText(),'MSFT');
  });
  await check('Sector ETF chart selection',async()=>{
    await one('.sector-map button').click();await ready();assert.equal(await one('#quote-symbol').innerText(),'XLK');
  });
  await check('Candles, wheel zoom, drag pan, pane resizing and series selector',async()=>{
    const chart=one('#price-chart'), box=await chart.boundingBox();
    const desc=()=>chart.getAttribute('aria-description');
    const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stocksai-chart:/terminal.html')));
    const x=box.x+90,y=box.y+85;
    assert.match(await desc(),/O .+H .+L .+C .+Vol/);
    assert.match(await one('#shell-feed').innerText(),/Delayed|Live|Cached/);
    await page.mouse.move(x,y);await wait();
    const before=await desc();
    await page.mouse.wheel(0,-320);await wait();
    await page.mouse.move(x+100,y);await wait();
    const afterZoom=await desc();
    await drag(x+100,y,x+200,y);await page.mouse.move(x+100,y);await wait();
    assert.notEqual(await desc(),afterZoom);
    assert((await stored()).spacing>10,before);
    const divider=box.y+(box.height-24)*.565;
    await drag(x,divider,x,divider-18);
    assert((await stored()).prefs.sizes.volume>.14);
    await one('.island-toggle').click();
    if(!await one('[data-panel-id=settings]').isVisible()) await one('.island-page').click();
    await one('[data-panel-id=settings]').click();
    await page.getByRole('button',{name:'Chart',exact:true}).last().click();
    for(const type of ['line','area','bars','baseline','hollow','candle']){
      await one('.ac-dialog [aria-label="Price series"]').selectOption(type);
      assert.equal((await stored()).chartType,type);
    }
    await page.keyboard.press('Escape');
  });
  await check('Dock a tab, reload it and switch workspace templates',async()=>{
    const groups=page.locator('.dv-groupview');
    const count=await groups.count();
    const tab=page.locator('.dv-tab').filter({hasText:'Sector heatmap'}).first();
    await tab.dragTo(one('[data-panel=overview]'));
    await page.waitForFunction(n=>document.querySelectorAll('.dv-groupview').length===n-1,count);
    await page.reload();await ready();
    assert.equal(await groups.count(),count-1);
    for(const name of ['Minimal Chart','AUREON Command Center']){
      await one('.island-toggle').click();
      await one('.island-heading [aria-label="Manage layouts"]').click();
      await page.getByRole('button',{name,exact:true}).click();
      await wait();
      assert.equal(await groups.count(),name==='Minimal Chart'?1:count-1);
    }
  });
  await check('Phone navigation, full screen, touch gestures and rotation',async()=>{
    const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    phone.setDefaultTimeout(10000);
    phone.on('pageerror',e=>errors.push(e.message));
    try {
      await phone.goto(url+'/terminal.html');
      const chart=phone.locator('#price-chart');
      await phone.locator('#price-chart[aria-description]').waitFor();
      const height=(await chart.boundingBox()).height;
      const expand=phone.locator('.desk-actions [title^=Maximize]').first();
      await expand.tap();
      await phone.waitForFunction(h=>document.querySelector('#price-chart').clientHeight>h+30,height);
      assert(!await phone.locator('.au-header').isVisible());
      const box=await chart.boundingBox();
      const session=await phone.context().newCDPSession(phone);
      const gesture=(type,...xs)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:xs.map((x,id)=>({id,x:box.x+x,y:box.y+112}))});
      await gesture('touchStart',65,155);
      await gesture('touchMove',35,215);
      await gesture('touchEnd');
      await gesture('touchStart',65);
      await gesture('touchMove',175);
      await gesture('touchEnd');
      await phone.waitForFunction(()=>JSON.parse(localStorage.getItem('stocksai-chart:/terminal.html'))?.spacing>10);
      await expand.tap();
      await phone.locator('.au-header').waitFor();
      await phone.setViewportSize({width:844,height:390});
      await phone.waitForFunction(()=>document.querySelector('#price-chart').clientWidth>650);
      await phone.locator('.island-toggle').tap();
      await phone.locator('.island-page').tap();
      await phone.locator('[data-panel-id=portfolio]').tap();
      await phone.locator('#portfolio-run').waitFor({state:'attached'});
    } finally {await phone.close();}
  });
  await check('Failed chart source shows a retry state without fabricated quotes',async()=>{
    await page.route('**/api/chart?**',route=>route.fulfill({status:503,json:{detail:'History temporarily unavailable'}}));
    try {
      await page.goto(url+'/terminal.html');
      await one('#chart-error').waitFor();
      assert.equal(await one('#quote-price').innerText(),'—');
      assert.match(await one('#shell-feed').innerText(),/Unavailable/);
      assert.equal(await one('#price-chart').getAttribute('aria-description'),null);
    } finally {await page.unroute('**/api/chart?**');}
  });
  await check('Historical strategy report',async()=>{
    await page.goto(url+'/backtest.html');
    await one('#bt-run').click();
    await one('#bt-run-status[data-state=done]').waitFor({timeout:45000});await wait();
    await page.screenshot({path:dir+'/backtest-results.png'});
  });
  await check('Portfolio research report',async()=>{
    await page.goto(url+'/portfolio.html');
    await one('#portfolio-run').click();
    await page.waitForFunction(()=>document.querySelector('#portfolio-status')?.textContent.includes('Report built'),null,{timeout:30000});
    assert(await one('.au-matrix td button').isVisible());
  });
  await check('Scroll to each settings field without obstruction',async()=>{
    for (const [width,height] of [[1440,900],[375,800]]){
      await page.setViewportSize({width,height});
      await page.goto(url+'/backtest.html');
      for (const path of ['risk.stopLossPct','risk.takeProfitPct']){
        const input=one('[data-path="'+path+'"]');
        await input.evaluate(el=>el.scrollIntoView({block:'center'}));
        await input.click({trial:true});
      }
    }
  });
  await check('Portfolio panel swap and restore',async()=>{
    await page.setViewportSize({width:1440,height:900});
    await page.goto(url+'/portfolio.html');
    const panel=one('.pf-panel'),swap=one('.pf-swap select');
    const initial=await panel.locator('h2').innerText();
    const other=await swap.locator('option').nth(1).innerText();
    await swap.selectOption({label:other});
    assert.equal(await panel.locator('h2').innerText(),other);
    await swap.selectOption({label:initial});
    assert.equal(await panel.locator('h2').innerText(),initial);
  });
  await check('Sticky headers occupy separate visible regions',async()=>{
    await page.setViewportSize({width:1280,height:800});
    for (const route of ['terminal','portfolio','backtest']){
      await page.goto(url+'/'+route+'.html');
      if (route==='terminal') await ready();
      if (route==='portfolio') await one('.au-matrix td button').waitFor();
      await wait();
      const overlaps=await page.evaluate(()=>{
        const found=[];
        const sticky=[...document.querySelectorAll('thead,th,header')].filter(el=>{
          const style=getComputedStyle(el);
          return style.position==='sticky' && style.top==='0px' && el.clientWidth;
        });
        const region=el=>{
          const r=el.getBoundingClientRect();
          let {left,right,top,bottom}=r;
          for(let p=el.parentElement;p;p=p.parentElement){
            if(getComputedStyle(p).overflow==='visible')continue;
            const box=p.getBoundingClientRect();
            left=Math.max(left,box.left);right=Math.min(right,box.right);
            top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);
          }
          return {left,right,top,bottom};
        };
        for (let i=0;i<sticky.length;i++) for(const other of sticky.slice(i+1)){
          if(sticky[i].contains(other))continue;
          const a=region(sticky[i]),b=region(other);
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)
            found.push([sticky[i].innerText.slice(0,30),other.innerText.slice(0,30)]);
        }
        return found;
      });
      assert.deepEqual(overlaps,[],route);
    }
  });
  await check('No uncaught errors',async()=>assert.deepEqual(errors,[]));
} finally { await browser.close(); }
