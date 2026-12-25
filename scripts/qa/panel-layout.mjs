import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const dir='captures/panel-layout';
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1536,height:960},reducedMotion:'reduce'});
  page.on('pageerror',error=>{ console.error(error.message); process.exitCode=1; });
  await page.goto((process.env.STOCKSAI_QA_URL || 'http://127.0.0.1:4337')+'/terminal.html');
  await page.locator('.sector-map button').first().waitFor();
  await page.locator('.au-matrix td button').first().waitFor();
  for (const [width,height] of [[1536,960],[1280,760],[1920,1080]]) {
    await page.setViewportSize({width,height});
    await page.mouse.move(1,1);
    for(const name of ['sectors','matrix']) {
      const root=page.locator('.au-'+name);
      await root.screenshot({path:dir+'/'+name+width+'.png'});
      const overflow=await root.evaluate(el=>[el,...el.querySelectorAll('.sector-map,.au-scroll,footer,.au-scale')].map(node=>[node.className,node.clientWidth,node.clientHeight,node.scrollWidth-node.clientWidth,node.scrollHeight-node.clientHeight]));
      console.log(width,overflow);
      for (const [node,,,dx,dy] of overflow) {
        assert.ok(dx<=1 && dy<=1, width+'px overflow in '+node);
      }
      if (name==='matrix') {
        assert.ok(await root.locator('td button').evaluateAll(cells=>
          cells.every(cell=>getComputedStyle(cell).color==='rgb(255, 255, 255)')));
      } else {
        assert.equal(await root.locator('[data-sector]').count(),11);
      }
    }
  }
  await page.locator('.au-matrix td button').nth(2).click();
  await page.locator('.au-matrix').screenshot({path:dir+'/selected.png'});
  await page.getByLabel('Expand correlation matrix').click();
  await page.locator('.au-matrix').screenshot({path:dir+'/expanded.png'});
} finally {await browser.close();}
