import { chromium } from 'playwright';
import {preview} from 'vite';
import assert from 'node:assert/strict';

const server=await preview({preview:{host:'127.0.0.1',port:4385}});
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const width of [1440,390,360,430,768,1920]){
    const touch=width<=768;
    const page=await browser.newPage({viewport:{width,height:touch?800:900},hasTouch:touch,
      reducedMotion:width===1440?'no-preference':'reduce'});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
    await page.route('**/api/**',r=>r.fulfill({status:503,json:{detail:'Unavailable'}}));
    await page.routeWebSocket('**/ws/**',()=>{});
    await page.goto(server.resolvedUrls.local[0]+'terminal.html');
    const island=page.locator('.workspace-island');
    const toggle=island.locator('.island-toggle');
    const handle=island.locator('.expert-grip');
    const shot=(name,locator=page)=>locator.screenshot({path:'captures/island/'+width+'-'+name+'.png',timeout:3500});
    await toggle.waitFor();
    await page.waitForTimeout(400);
    await shot('compact',island);
    const before=await page.locator('.dv-groupview').count();
    if(touch) await toggle.tap(); else await toggle.click();
    await handle.waitFor();
    await page.waitForTimeout(width===1440?620:70);
    await shot('expanded',island);
    assert.equal(await island.locator('[data-panel-id=chart]').isVisible(),false);
    assert.equal(await page.locator('.shell-status').isVisible(),false);
    const search=await page.locator('.au-find').boundingBox();
    if(width>640) assert(Math.abs(search.x+search.width/2-width/2)<2);
    const bounds=await island.boundingBox();
    assert(bounds.x>=0 && bounds.x+bounds.width<=width && bounds.y>0);
    const drag=async distance=>{
      const {x,y}=await handle.boundingBox();
      await page.mouse.move(x+22,y+22);
      await page.mouse.down();
      await page.mouse.move(x+22+distance,y+22,{steps:8});
      await page.mouse.up();
    };
    await drag(100);
    assert.equal(await handle.getAttribute('aria-valuenow'),'0');
    if(width===1440){
      await page.waitForTimeout(520);
      await page.evaluate(()=>{
        window.offsets=[];
        const sample=()=>{
          window.offsets.push(getComputedStyle(document.querySelector(".au-dock")).translate);
          if (window.offsets.length<90) requestAnimationFrame(sample);
        };
        sample();
      });
      await drag(302);
      await page.waitForTimeout(720);
      await shot('terrain');
      const impact=await page.evaluate(()=>window.offsets.filter(value=>value!=='none'));
      assert(impact.length>0);
      for(const value of impact) assert(Math.hypot(...value.split(' ').map(parseFloat))<=5.01);
      await page.locator('.expert-arrival').waitFor({state:'detached'});
    } else if(width===390){
      await page.waitForTimeout(200);
      const touch=await page.context().newCDPSession(page);
      const {x,y}=await handle.boundingBox();
      for(const [type,dx] of [['touchStart',0],['touchMove',125],['touchMove',300],['touchEnd',0]]){
        await page.waitForTimeout(48);
        await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+22+dx,y:y+22}]});
      }
    } else {
      await handle.press('End');
      assert.equal(await page.locator('.expert-arrival').count(),0);
    }
    await page.waitForURL('**/expert.html*');
    assert.equal(await page.title(),'stocksAI AUREON EXPERT');
    await shot('expert');
    await page.reload();
    await toggle.click();
    await island.locator('.island-return').click();
    await page.waitForURL('**/terminal.html*');
    assert.equal(await page.locator('.dv-groupview').count(),before);

    if(width===1440){
      await page.waitForTimeout(430);
      const sector=page.locator('.dv-tab').filter({hasText:'Sector heatmap'}).first();
      await sector.dragTo(toggle);
      await sector.waitFor({state:'detached'});
      await page.waitForTimeout(450);
      await page.reload();
      await toggle.click();
      assert.equal(await sector.count(),0);
      const tile=island.locator('[data-panel-id=sectors]');
      await page.waitForTimeout(560);
      const pos=await tile.boundingBox();
      await page.mouse.move(pos.x+20,pos.y+15);
      await page.mouse.down();
      await page.mouse.move(820,330,{steps:12});
      await page.mouse.up();
      await sector.waitFor();
      await page.waitForTimeout(450);
      await toggle.click();
      assert.equal(await tile.isVisible(),false);
      await island.locator('input').uncheck();
      await page.evaluate(()=>{
        window.shaken=false;
        new MutationObserver(()=>{if(document.querySelector(".au-dock").style.translate) window.shaken=true;})
          .observe(document.querySelector(".au-dock"),{attributes:true,attributeFilter:['style']});
      });
      await handle.press('End');
      await page.waitForURL('**/expert.html*');
      await page.locator('.expert-arrival').waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>window.shaken),false);
      assert.equal(await page.evaluate(()=>localStorage.getItem('aureon.impact')),'off');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width);
    await page.close();
  }
} finally {await browser.close();await server.close();}
