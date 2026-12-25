import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4296';
const dir = 'captures/aureon';
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const routes=process.argv[2]?.split(',') || ['terminal','backtest','portfolio','maritime'];
const sizes=process.argv[3]?.split(',') || ['1440x900','768x1024','390x844'];
try {
  for(const route of routes) {
    const errors=new Set();
    for (const size of sizes) {
      const [width,height]=size.split('x').map(Number);
      const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',hasTouch:width<=1024});
      page.on('pageerror',error=>{errors.add(error.stack?.slice(0,430)||error.message);});
      await page.goto(base+'/'+route+'.html',{waitUntil:'domcontentloaded',timeout:60000});
      await page.waitForSelector('.au-header',{timeout:10000});
      if(route==='terminal') {
        await page.waitForFunction(()=>document.querySelector('#watchlist')?.ariaBusy==='false' && document.querySelector('.au-stats') && document.querySelector('.sector-map button') && document.querySelector('#chart-loading')?.hidden,null,{timeout:15000}).catch(()=>{});
      }
      if(route==='portfolio') await page.waitForSelector('.au-matrix button',{timeout:12000}).catch(()=>{});
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
      const info=await page.evaluate(()=>({
        width:document.documentElement.scrollWidth,
        chart:document.querySelector('#price-chart')?.width,
        panels:[...document.querySelectorAll('.desk-panel')].map(n=>[n.dataset.panel,n.clientWidth,n.clientHeight,n.scrollWidth,n.scrollHeight]),
        text:document.body.innerText.slice(0,180)
      }));
      if (info.width>width || !info.text || (route==='terminal' && !info.chart)) errors.add('Invalid layout at '+size);
      console.log(route,size,info.width,info.chart||'',Array.from(errors).slice(0,3));
      await page.screenshot({path:dir+'/'+route+'-'+size+'.png',timeout:20000});
      await page.close();
    }
    if(errors.size) process.exitCode=1;
  }
} finally { await browser.close(); }
