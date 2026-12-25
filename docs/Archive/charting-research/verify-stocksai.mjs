// Verify StocksAI terminal loads with new chart controls.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const browser = await playwright.chromium.launch({ executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/stocksai-after-changes.png`, fullPage: true });
console.log('Title:', await page.title());
console.log('Errors:', errors.slice(0, 10));

// Check new controls exist
const chartTypeCount = await page.locator('[data-chart-type]').count();
const scaleModeCount = await page.locator('[data-scale-mode]').count();
console.log('Chart type buttons:', chartTypeCount);
console.log('Scale mode buttons:', scaleModeCount);
console.log('Context menu present:', await page.locator('.chart-context-menu').count() > 0);

// Check price label on axis
const priceLabel = await page.locator('#price-chart').evaluate(el => {
  const ctx = el.getContext('2d');
  return el.width + 'x' + el.height;
});
console.log('Canvas size:', priceLabel);

await browser.close();
