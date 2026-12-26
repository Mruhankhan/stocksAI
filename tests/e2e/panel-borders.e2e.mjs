import {preview} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:4486}});
const browser=await chromium.launch({channel:'chrome'});
try{
 const p=await browser.newPage({viewport:{width:1540,height:960}});
 p.setDefaultTimeout(9000);
 const errors=[];
 p.on('pageerror',e=>{console.error(e.stack);errors.push(e.message);});
 await p.route('**/api/**',r=>r.fulfill({status:503,json:{detail:'Offline'}}));
 await p.routeWebSocket('**/ws/**',()=>{});
 await p.addInitScript(()=>{if(!localStorage.getItem('stocksai.tutorial.v1')) localStorage.setItem('stocksai.tutorial.v1',JSON.stringify({positions:{beginner:2},completed:['charts']}));});
 await p.goto(server.resolvedUrls.local[0]+'terminal.html');
 const grp=id=>p.locator('.dv-groupview').filter({has:p.locator('[data-panel="'+id+'"]')}).first();

 const wait=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await grp('chart').waitFor();
 await p.locator('.island-toggle').click();
 await p.locator('[aria-label="Manage layouts"]').click();
 await p.getByRole('button',{name:'AUREON Command Center'}).click();
 await p.locator('.island-toggle').click();
 await wait();await p.locator('.tour-launcher').click();
 const menu=p.locator('.tour-menu');
 await menu.screenshot({path:'captures/island/tutorial-progress.png'});
 assert.equal(await menu.locator('.lesson-tube').count(),22);
 await menu.locator('[data-start=beginner]').click();
 await p.waitForFunction(()=>JSON.parse(sessionStorage.getItem('stocksai.tutorial.active'))?.index===2);
 await p.keyboard.press('Escape');
 await p.reload();await p.locator('.tour-launcher').click();
 await menu.locator('[data-start=navigation]').click();
 await p.locator('[data-tour-next],[data-next]').first().click();
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('stocksai.tutorial.v1'))?.completedLessons?.navigation===1);
 await p.keyboard.press('ArrowLeft');
 await p.keyboard.press('Escape');
 await p.reload();
 await p.locator('.tour-launcher').click();
 assert.equal(await menu.locator('[data-start=navigation] .lesson-tube').getAttribute('aria-valuenow'),'1');
 await p.keyboard.press('Escape');await grp('chart').waitFor();
 const failure=[];
 async function edges(id){
   const group=grp(id);
   await group.waitFor();
   for(const dx of [-1,0,1]) for(const dy of [-1,0,1]){
     if(!dx&&!dy) continue;
     const box=await group.boundingBox();
     const x=box.x+box.width/2+dx*(box.width/2-3);
     const y=box.y+box.height/2+dy*(box.height/2-3);
     await p.mouse.move(x,y);
     const expected=!dx?'ns':!dy?'ew':dx===dy?'nwse':'nesw';
     const cursor=await p.evaluate(([x,y])=>getComputedStyle(document.elementFromPoint(x,y)).cursor,[x,y]);
     if(cursor!==expected+'-resize'){failure.push([id,dx,dy,cursor]);continue;}
     await p.mouse.down();
     await p.mouse.move(x-dx*24,y-dy*24,{steps:2});
     await wait();
     const after=await group.boundingBox();
     if((dx && after.width>=box.width)||(dy && after.height>=box.height)){
       failure.push([id,dx,dy,box.width-after.width,box.height-after.height]);
     }
     await p.mouse.move(x,y);await p.mouse.up();await wait();
   }
   console.log('checked',id);
 }
 for(const id of ['chart','overview','sectors','watchlist','instrument','correlation','allocation','results']) await edges(id);
 const chart=grp('chart');
 const original=await chart.boundingBox();
 await p.mouse.move(original.x+original.width-2,original.y+original.height-2);
 await p.mouse.down();await p.mouse.move(original.x+original.width-56,original.y+original.height-42,{steps:5});
 await p.mouse.up();await p.waitForTimeout(360);
 const resized=await chart.boundingBox();
 await p.reload();await chart.waitFor();await wait();
 const saved=await chart.boundingBox();
 console.log('saved dimensions',resized.width,resized.height,saved.width,saved.height);
 assert(Math.abs(resized.width-saved.width)<5 && Math.abs(resized.height-saved.height)<5);
 await grp('instrument').locator('.dv-active-tab').click({button:'right'});
 await p.getByRole('button',{name:'Float panel'}).click();
 await wait();
 await edges('instrument');
 await p.reload();await chart.waitFor();
 for(const id of ['alerts','compare']){
   if(await p.locator('.island-toggle').getAttribute('aria-expanded')==='false') await p.locator('.island-toggle').click();
   await p.locator('[data-panel-id='+id+']').click();
   await p.locator('.island-toggle').click();
   await wait();
   await edges(id);
 }
 console.log('failures',JSON.stringify(failure));
 assert.deepEqual(failure,[]);
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
