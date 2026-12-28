import assert from 'node:assert/strict';
import {preview} from 'vite';
import {chromium} from 'playwright';

// Isolated browser account and deterministic quote fixtures only.
const server=await preview({preview:{host:'127.0.0.1',port:4618}});
const browser=await chromium.launch({channel:'chrome'});
try {
  const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  p.setDefaultTimeout(5000);
  let quote=100;
  await p.route('**/api/**',r=>new URL(r.request().url()).pathname==='/api/summary'?
    r.fulfill({json:{result:{current_price:quote,delayed:true,regular_market_time:new Date().toISOString()},
      providerMeta:{provider:'Fixture',freshness:'delayed'}}}):r.fulfill({status:503,json:{}}));
  await p.goto(server.resolvedUrls.local[0]+'paper.html');
  const find=s=>p.locator(s);
  const account=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('stocksai.paper.v1')));
  const ready=()=>p.waitForFunction(()=>document.querySelector('#pp-last')?.textContent.includes('100'));
  await ready();
  const panes=find('.pp-pane');
  assert.equal(await panes.count(),6);
  for(const [width,height] of [[1024,768],[1280,800],[1920,1080],[1440,900]]){
    await p.setViewportSize({width,height});
    await p.waitForFunction(()=>{
      const root=document.querySelector('.pp-workspace').getBoundingClientRect();
      const last=document.querySelector('.pp-settings').getBoundingClientRect();
      return Math.abs(document.querySelector('#paper-workspace').getBoundingClientRect().bottom-innerHeight)<1 &&
        Math.abs(last.right-root.right)<1 && Math.abs(last.bottom-root.bottom)<1;
    });
    const sizes=await panes.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    assert(sizes.every(box=>box.bottom<=height), 'Panels should fit the desktop viewport');
    for(const a of sizes) {
      assert(a.width>=329 && a.height>=83 && a.x>=0 && a.right<=width,JSON.stringify(a));
      for(const b of sizes) if(a!==b) assert(a.left>=b.right || a.right<=b.left || a.top>=b.bottom || a.bottom<=b.top);
    }
    console.log('Layout passed',width,height);
  }
  const directions=['left','right','top','bottom','topleft','topright','bottomleft','bottomright'];
  for(let i=0;i<6;i++){
    const pane=panes.nth(i);
    for(const dir of directions){
      const before=await pane.boundingBox();
      const dx=dir.includes('left')?1:dir.includes('right')?-1:0;
      const dy=dir.includes('top')?1:dir.includes('bottom')?-1:0;
      const x=before.x+before.width/2-dx*(before.width/2-2);
      const y=before.y+before.height/2-dy*(before.height/2-2);
      await p.mouse.move(x,y);
      const expected=dx && dy ? dx===dy?'nwse':'nesw':dx?'ew':'ns';
      assert.equal(await p.evaluate(([x,y])=>getComputedStyle(document.elementFromPoint(x,y)).cursor,[x,y]),expected+'-resize',i+' '+dir);
      await p.mouse.down();
      await p.mouse.move(x+dx*9,y+dy*9);
      const after=await pane.boundingBox();
      if(dx) assert(after.width<before.width-7,i+' '+dir+' width');
      if(dy) assert(after.height<before.height-7,i+' '+dir+' height');
      await p.mouse.move(x,y);
      await p.mouse.up();
    }
  }
  console.log('48 resize directions passed');
  const chart=panes.first();
  const rect=await chart.boundingBox();
  await p.mouse.move(rect.x+rect.width-2,rect.y+rect.height-2);
  await p.mouse.down();
  await p.mouse.move(rect.x+rect.width-48,rect.y+rect.height-42);
  await p.mouse.up();
  const resized=await chart.boundingBox();
  await p.reload();
  await ready();
  const restored=await chart.boundingBox();
  assert(Math.abs(resized.width-restored.width)<1 && Math.abs(resized.height-restored.height)<1);
  const field=name=>find('#pp-ticket [name='+name+']');
  const submit=()=>find('#pp-ticket button[type=submit]').click();
  await find('#pp-outside').check();
  await field('qty').fill('999999');
  await submit();
  await find('#pp-budget').waitFor();
  assert.equal((await account()).book.orders.length,0);
  for(const type of ['limit','stop','stop-limit']){
    await field('type').selectOption(type);
    await field('qty').fill('1');
    if(type.includes('limit')) await field('limitPrice').fill('90');
    if(type.includes('stop')) await field('stopPrice').fill('110');
    await submit();
    await find('[data-cancel]').click();
    await find('[data-cancel]').waitFor({state:'detached'});
  }
  assert.equal((await account()).book.orders.length,3);
  await field('type').selectOption('market');
  const position=find('#pp-positions tbody tr');
  for(const exit of ['sell','stop','target']){
    await find('[data-side=buy]').click();
    await field('qty').fill('2');
    await field('stopLoss').fill('95');
    await field('takeProfit').fill('105');
    await submit();
    await position.waitFor();
    const open=await account();
    assert.equal(open.book.positions.AAPL.qty,2);
    assert(Math.abs(open.history.at(-1).equity-open.book.cash-2*quote)<.01);
    if(exit==='sell'){
      await find('[data-side=sell]').click();
      for(const fieldName of ['stopLoss','takeProfit']) await field(fieldName).fill('');
      await field('qty').fill('2');
      await submit();
    }else{
      quote=exit==='stop'?94:106;
      await p.reload();
      await p.waitForFunction(()=>JSON.parse(localStorage.getItem('stocksai.paper.v1')).book.positions.AAPL==null);
    }
    await position.waitFor({state:'detached'});
    const closed=await account();
    assert(Math.abs(closed.history.at(-1).equity-closed.book.cash)<.01);
    quote=100;
    await p.reload();await ready();
  }
  assert.equal((await account()).book.trades.length,3);
  // Reset only this isolated browser's layout to check automatic row sizing.
  await p.evaluate(()=>localStorage.removeItem('stocksai.grid.paper.v1'));
  await p.reload();
  await ready();
  assert((await panes.nth(3).boundingBox()).height>(await panes.nth(1).boundingBox()).height);
  await find('#pp-fills table').first().waitFor();
  await find('.pp-periods [data-days="1"]').click();
  assert.equal(await find('.pp-periods [aria-pressed=true]').innerText(),'1D');
  await find('#pp-equity').hover();
  await p.screenshot({path:'captures/island/paper-activity.png'});
  assert.deepEqual(errors,[]);
  console.log('Account persistence, simulated orders, protective exits, equity and history passed');
} finally {await browser.close();await server.close();}
