// Test TradingView chart interactions to understand exact behavior.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const browser = await playwright.chromium.launch({ executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.goto('https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(12000);

async function click(selector, label) {
  try {
    await page.locator(selector).first().click();
    await page.waitForTimeout(1000);
    console.log(`Clicked: ${label}`);
    await page.screenshot({ path: `${OUT}/tv-${label.replace(/\s+/g, '-')}.png`, fullPage: true });
  } catch (e) { console.log(`Failed to click ${label}: ${e.message}`); }
}

async function drag(fromSelector, toSelector, label) {
  try {
    const from = page.locator(fromSelector).first();
    const to = page.locator(toSelector).first();
    const fbox = await from.boundingBox();
    const tbox = await to.boundingBox();
    if (!fbox || !tbox) { console.log(`Cannot drag ${label}: missing boxes`); return; }
    await page.mouse.move(fbox.x + fbox.width / 2, fbox.y + fbox.height / 2);
    await page.mouse.down();
    await page.mouse.move(tbox.x + tbox.width / 2, tbox.y + tbox.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    console.log(`Dragged: ${label}`);
    await page.screenshot({ path: `${OUT}/tv-drag-${label.replace(/\s+/g, '-')}.png`, fullPage: true });
  } catch (e) { console.log(`Failed to drag ${label}: ${e.message}`); }
}

// Test 1: Click on Indicators
await click('.indicators-TVQhGT7T', 'indicators-button');

// Test 2: Click on chart type (candles button)
await click('.menu-tBSqohxx', 'chart-type-candles');

// Test 3: Click on timeframe (D button)
await click('.menuBtn-HNxWMF1j', 'timeframe-button');

// Test 4: Drag on chart to pan
// Find chart pane area
const pane = await page.locator('.pane-lEfwgULl').first();
const box = await pane.boundingBox();
if (box) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(1000);
  console.log('Panned chart');
  await page.screenshot({ path: `${OUT}/tv-pan.png`, fullPage: true });
}

// Test 5: Scroll wheel on chart to zoom
if (box) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.wheel({ deltaY: -500 });
  await page.waitForTimeout(1000);
  console.log('Zoomed in');
  await page.screenshot({ path: `${OUT}/tv-zoom-in.png`, fullPage: true });
}

await page.screenshot({ path: `${OUT}/tv-interaction-final.png`, fullPage: true });
console.log('Errors:', errors.slice(0, 10));
await browser.close();
