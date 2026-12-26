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
    assert.equal(await island.locator('input[type=checkbox]').count(),0);
    assert.equal(await island.locator('.expert-track span').textContent(),'AUREON EXPERT');
    if(width===1440){
      const {x,y}=await handle.boundingBox();
      await page.mouse.move(x+22,y+22);await page.mouse.down();
      await page.mouse.move(x+65,y+22);
      assert.equal(await page.locator('.expert-gold-drops').count(),0);
      await page.mouse.move(x+120,y+22);
      await page.locator('.expert-gold-drops').waitFor();
      const energy=()=>page.locator('.au-dock').evaluate(el=>Number(el.style.getPropertyValue('--tension')));
      const coverage=async()=>page.locator('.expert-gold-drops').evaluate(canvas=>{
        const ctx=canvas.getContext('2d');
        return [.03,.48,.95].map(fraction=>{
          const pixels=ctx.getImageData(0,Math.floor(canvas.height*fraction),canvas.width,1).data;
          let count=0;
          for(let i=3;i<pixels.length;i+=4) if(pixels[i]>0) count++;
          return count/canvas.width;
        });
      });
      await page.waitForTimeout(900);
      const [top,middle,bottom]=await coverage();
      assert(top>0 && middle<.5 && bottom>.95);
      const light=await energy();
      await page.mouse.move(x+250,y+22);
      assert(light>0 && await energy()>light);
      await page.waitForTimeout(680);
      assert((await coverage())[1]>.95);
      await shot('gold-rain');
      await page.mouse.move(x+120,y+22);
      await page.waitForTimeout(550);
      assert((await coverage())[1]<.5);
      await page.mouse.up();await page.waitForTimeout(560);
    }
    assert.equal(await page.locator('.expert-gold-drops').count(),0);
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
    assert.equal(await page.locator('.dv-groupview').count(),0);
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
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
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
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width);
    await page.close();
  }
} finally {await browser.close();await server.close();}
