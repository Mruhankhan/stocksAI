import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server=await preview({preview:{host:'127.0.0.1',port:4615}});
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{}}));
  await page.routeWebSocket('**/ws/**',()=>{});
  const go=path=>page.goto(server.resolvedUrls.local[0]+path);
  const paper='.au-nav a[href="/paper.html"]';
  await go('backtest.html');
  assert.equal(await page.locator('#bt-open-paper,#tab-paper,#panel-paper').count(),0);
  assert.equal(await page.locator('#bt-tabs button').count(),7);
  await page.locator(paper).click();
  await page.locator('#pp-ticket').waitFor();
  assert.equal(await page.locator(paper).getAttribute('aria-current'),'page');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:840});
    await page.locator('#pp-equity').waitFor();
    await page.locator('#pp-ticket').scrollIntoViewIfNeeded();
    const box=await page.locator('#pp-ticket').boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=width+1,JSON.stringify(box));
    await page.screenshot({path:'captures/island/paper-'+width+'.png'});
  }
  await go('backtest.html?tab=paper&symbol=MSFT');
  await page.waitForURL('**/paper.html?symbol=MSFT');
  assert.equal(await page.locator('#pp-ticket input[name=symbol]').inputValue(),'MSFT');
  await go('terminal.html');
  await page.locator(paper).click();
  await page.frameLocator('.workspace-route').locator('#pp-ticket').waitFor();
  await page.locator('.island-toggle').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Paper navigation passed');
} finally {await browser.close();await server.close();}
