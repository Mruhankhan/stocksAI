import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';

// Profile a real drag without screenshots or network traffic during the animation.
const server=await preview({preview:{host:'127.0.0.1',port:4595}});
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
  page.setDefaultTimeout(7000);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{detail:'Offline'}}));
  await page.routeWebSocket('**/ws/**',()=>{});
  await page.goto(server.resolvedUrls.local[0]+'terminal.html');
  await page.locator('.island-toggle').click();
  await page.waitForTimeout(650);
  const grip=await page.locator('.expert-grip').boundingBox();
  const track=await page.locator('.expert-track').boundingBox();
  const y=grip.y+grip.height/2;
  await page.mouse.move(grip.x+grip.width/2,y);
  await page.mouse.down();
  await page.mouse.move(track.x+track.width-80,y,{steps:10});
  await page.waitForTimeout(450);
  await page.evaluate(()=>{
    window.motionReport=new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Expert transition did not finish')),7000);
      const frames=[];
      const tasks=[];
      const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>Math.round(e.duration))));
      observer.observe({type:'longtask'});
      let start,last;
      function sample(now){
        const active=document.querySelector('.expert-arrival');
        if(active) start??=now;
        if(start && last) frames.push(Math.round(now-last));
        last=now;
        if(!start || active) return requestAnimationFrame(sample);
        observer.disconnect();
        clearTimeout(timeout);
        let elapsed=0;
        const stalls=frames.map(ms=>[elapsed+=ms,ms]).filter(([,ms])=>ms>50);
        frames.sort((a,b)=>a-b);
        resolve({ms:Math.round(now-start),frames:frames.length,p95:frames[Math.floor(frames.length*.95)],max:frames.at(-1),tasks,stalls});
      }
      requestAnimationFrame(sample);
    });
  });
  await page.mouse.move(track.x+track.width-5,y);
  await page.mouse.up();
  await page.waitForURL('**/expert.html');
  await page.locator('.expert-arrival').waitFor({state:'detached'});
  const report=await page.evaluate(()=>window.motionReport);
  console.log(report);
  // Frame timings depend on the host. Check lifecycle independently of GPU speed.
  assert.ok(report.frames>1);
  assert.equal(await page.locator('.expert-gold-drops,.expert-impact-active,.island-tension').count(),0);
} finally {
  await browser.close();
  await server.close();
}
