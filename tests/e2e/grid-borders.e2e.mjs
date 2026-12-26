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

 const failure=[];
 const wait=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
 for(const [route,selector] of [['terminal','.tour-menu,.au-news-drawer'],['portfolio','.pf-grid .pf-panel'],['backtest','#panel-strategy :is(.bt-config,.bt-rules,.lab-box)'],['maritime','.marine-desk .marine-panel']]){
   await p.goto(server.resolvedUrls.local[0]+route+'.html');
   await p.waitForTimeout(500);
   if(route==='terminal'){
     await p.locator('.au-nav [data-desk=news]').click();
     await p.locator('.tour-launcher').click();
   }
   const cards=p.locator(selector+':visible');
   const count=await cards.count();
   console.log(route,count);
   for(let i=0;i<count;i++){
     const group=route==='terminal'?p.locator(i===0?'.tour-menu':'.au-news-drawer'):cards.nth(i);
     if(route==='terminal' && i===1) await p.locator('[data-close][aria-label="Close Tutorials"]').click();
     const name=await group.evaluate(el=>el.className+' '+(el.dataset.box||''));
     for(const dx of [-1,0,1]) for(const dy of [-1,0,1]){
       if(!dx&&!dy)continue;
       await group.evaluate((el,dy)=>el.scrollIntoView({block:dy>0?'end':dy<0?'start':'center',behavior:'instant'}),dy);
       await wait();
       const box=await group.boundingBox();
       const x=box.x+box.width/2+dx*(box.width/2-2);
       const y=box.y+box.height/2+dy*(box.height/2-2);
       await p.mouse.move(x,y);
       const expected=!dx?'ns':!dy?'ew':dx===dy?'nwse':'nesw';
       const cursor=await p.evaluate(([x,y])=>{const el=document.elementFromPoint(x,y);return el?getComputedStyle(el).cursor:'outside';},[x,y]);
       if(cursor!==expected+'-resize'){failure.push([name,dx,dy,cursor]);continue;}
       await p.mouse.down();
       await p.mouse.move(x-dx*14,y-dy*14);
       await wait();
       const after=await group.boundingBox();
       if((dx && after.width>=box.width-.2)||(dy && after.height>=box.height-.2)){
         failure.push([name,dx,dy,box.width-after.width,box.height-after.height]);
       }
       await p.mouse.move(x,y);await p.mouse.up();
     }
   }
   assert(count>0);
 }
 console.log('issues',JSON.stringify(failure));
 assert.deepEqual(failure,[]);
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
