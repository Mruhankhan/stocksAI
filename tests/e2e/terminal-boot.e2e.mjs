import {preview} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:4497}});
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 page.setDefaultTimeout(6500);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{detail:'Offline'}}));
 await page.routeWebSocket('**/ws/**',()=>{});
 // The parent must handle the rail before remote basemap tiles finish.
 await page.route('https://tile.openstreetmap.org/**',async route=>{
   await new Promise(resolve=>setTimeout(resolve,1200));
   await route.abort().catch(()=>{});
 });
 const el=s=>page.locator(s).first();
 const toggle=el('.island-toggle');
 const shot=(name,loc=page)=>loc.screenshot({path:'captures/island/'+name+'.png'});
 const groups=page.locator('.dv-groupview');
 const wait=()=>page.waitForTimeout(300);
 const key='stocksai.aureon.workspace.v3';
 await page.goto(server.resolvedUrls.local[0]+'terminal.html');
 await toggle.waitFor();await wait();
 assert.equal(await groups.count(),6);
 await shot('multi');
 for(const value of ['{',JSON.stringify({version:3,layouts:[{name:'empty',mode:'desktop',layout:{grid:{root:{}},panels:{}}}],current:{desktop:'empty'}})]){
   await page.evaluate(([key,value])=>localStorage.setItem(key,value),[key,value]);await page.reload();await toggle.waitFor();
   assert.equal(await groups.count(),6);
 }
 console.log('boot ok');
 await page.keyboard.press('Alt+i');
 const original=await el('.workspace-island').elementHandle();
 for(const path of ['backtest','portfolio','maritime','terminal']){
   const scope=path==='backtest'?page:page.frameLocator('.workspace-route');
   await scope.locator('.au-nav a[href="/'+path+'.html"]').click();
   await page.waitForURL('**/'+path+'.html');
   assert(await original.evaluate(node=>node.isConnected && node.querySelector(".island-toggle").ariaExpanded==='true'));
 }
 await el('.au-nav [data-desk=events]').click();
 await el('.au-nav [data-desk=news]').click();
 await el('.au-news-drawer').waitFor();
 assert(await original.evaluate(node=>node.isConnected && node.querySelector(".island-toggle").ariaExpanded==='true'));
 await el('[aria-label="Close news panel"]').click();
 console.log('navigation ok');
 await toggle.click();
 await el('.au-find').click();
 await shot('palette',el('.shell-command-dialog'));
 await page.keyboard.press('Escape');
 const dock=el('.au-dock');
 const edge=await dock.boundingBox();
 await page.mouse.move(edge.x+edge.width-3,edge.y+100);
 await page.mouse.down();
 await page.mouse.move(edge.x+edge.width-184,edge.y+100,{steps:8});
 await page.mouse.up();await wait();
 assert((await dock.boundingBox()).width<edge.width-100);
 await page.locator('.dv-tab').filter({hasText:'Sector heatmap'}).first().dragTo(el('.panel-frame'),{targetPosition:{x:edge.width-40,y:450}});
 await el('.dv-resize-container [data-panel=sectors]').waitFor();
 console.log('native gutter ok');
 await el('.dv-resize-container [aria-label="Close panel group"]').click();
 for(let i=0;i<5;i++) await el('[aria-label="Close panel group"]').click();
 await el('.restore-terminal').waitFor();
 await shot('fallback',el('.terminal-recovery>div'));
 await el('.terminal-recovery nav button').click();await wait();
 assert.equal(await groups.count(),1);
 await el('[aria-label="Close panel group"]').click();await wait();
 const drag=async(id,x,y)=>{
   const tile=el('[data-panel-id='+id+']');await tile.waitFor();
   const box=await tile.boundingBox();
   await page.mouse.move(box.x+16,box.y+18);await page.mouse.down();
   await page.mouse.move(x,y,{steps:9});await wait();
   const rect=await el('.island-drop-zone').boundingBox();
   await page.mouse.up();await wait();return rect;
 };
 await toggle.click();
 await drag('watchlist',1080,470);
 await el('[data-panel=watchlist]').waitFor();
 await el('[aria-label="Close panel group"]').click();
 await el('.restore-terminal').click();await wait();
 assert.equal(await groups.count(),6);
 await toggle.click();
 await drag('alerts',48,32);
 await el('.terminal-drop-toast').waitFor();
 const previewBox=await drag('alerts',1390,850);
 const floating=await el('.dv-resize-container').boundingBox();
 console.log('corner',previewBox,floating);
 assert(floating && floating.x+floating.width<=1440 && floating.y+floating.height<=900);
 await toggle.click();
 const left=await drag('compare',98,400);
 console.log('split',left,await el('[data-panel=compare]').boundingBox());
 await page.reload();await toggle.waitFor();
 await page.setViewportSize({width:390,height:740});await wait();
 if(await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
 for(const [width,height] of [[390,740],[844,390],[360,640],[1280,720]]){
   await page.setViewportSize({width,height});await wait();
   const rect=await el('.expert-track').boundingBox();
   assert(rect && rect.x>=0 && rect.y>0 && rect.x+rect.width<=width && rect.y+rect.height<height,JSON.stringify(rect));
 }
 assert.deepEqual(errors,[]);console.log('PASS recovery, drops, bounds');
}finally{await browser.close();await server.close();}
