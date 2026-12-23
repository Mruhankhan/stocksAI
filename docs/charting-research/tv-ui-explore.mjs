// Deep exploration of TradingView chart UI controls and their behavior.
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

// Helper: describe an element
async function describe(selector, label) {
  const el = await page.locator(selector).first();
  const count = await page.locator(selector).count();
  if (count === 0) { console.log(`${label}: NOT FOUND (${selector})`); return; }
  const tag = await el.evaluate(e => e.tagName);
  const cls = await el.evaluate(e => e.className);
  const aria = await el.getAttribute('aria-label');
  const title = await el.getAttribute('title');
  const text = await el.textContent().catch(() => '');
  const visible = await el.isVisible();
  console.log(`\n=== ${label} ===`);
  console.log(`  selector: ${selector} (count=${count})`);
  console.log(`  tag: ${tag}, visible: ${visible}`);
  console.log(`  class: ${cls}`);
  if (aria) console.log(`  aria-label: ${aria}`);
  if (title) console.log(`  title: ${title}`);
  if (text && text.trim()) console.log(`  text: "${text.trim().slice(0, 80)}"`);
}

// Explore top toolbar
console.log('\n########## TOP TOOLBAR ##########');
await describe('.toolbar-RaFdWJxD', 'top toolbar');
await describe('.chart-toolbar', 'chart toolbar');
await describe('.drawingToolbar-yXa85odl', 'drawing toolbar');

// Explore indicators
console.log('\n########## INDICATORS ##########');
await describe('.indicators-TVQhGT7T', 'indicators button');
await describe('.tv-toolbar-button--indicators', 'indicators btn alt');

// Explore timeframe
console.log('\n########## TIMEFRAME ##########');
await describe('.timeframe', 'timeframe');

// Explore price scale
console.log('\n########## PRICE SCALE ##########');
await describe('.price-axis', 'price axis');
await describe('.price-axis__modeButtons', 'price axis mode buttons');

// Explore time axis
console.log('\n########## TIME AXIS ##########');
await describe('.time-axis', 'time axis');

// Explore drawing tools
console.log('\n########## DRAWING TOOLS ##########');
await describe('.pane-button-iRhkmFyF', 'pane button');

// Explore chart container
console.log('\n########## CHART CONTAINER ##########');
await describe('.chart-container', 'chart container');
await describe('.pane-lEfwgULl', 'pane');
await describe('.paneWrap-lEfwgULl', 'pane wrap');

// Look at all buttons in the top toolbar area
const buttons = await page.evaluate(() => {
  const result = [];
  document.querySelectorAll('button').forEach((b, i) => {
    if (i > 40) return;
    const r = b.getBoundingClientRect();
    if (r.width < 5 || r.height < 5) return;
    result.push({
      index: i,
      aria: b.getAttribute('aria-label') || b.getAttribute('title') || '',
      class: b.className.slice(0, 120),
      text: b.textContent.trim().slice(0, 40),
      visible: b.offsetParent !== null,
      x: Math.round(r.x), y: Math.round(r.y),
    });
  });
  return result;
});
console.log('\n########## ALL BUTTONS ##########');
buttons.forEach(b => console.log(`  [${b.index}] x=${b.x} y=${b.y} visible=${b.visible} aria="${b.aria}" class="${b.class}" text="${b.text}"`));

await page.screenshot({ path: `${OUT}/tv-ui-explore.png`, fullPage: true });
console.log('\nErrors:', errors.slice(0, 10));
await browser.close();
