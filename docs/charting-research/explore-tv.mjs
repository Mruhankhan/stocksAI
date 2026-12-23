// Explore TradingView chart DOM structure to understand UI layout and controls.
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
await page.waitForTimeout(10000);

// Wait for chart container to appear
try {
  await page.waitForSelector('[data-name="chart-widget"]', { timeout: 30000 });
} catch { console.log('chart-widget selector not found'); }

// List key structural elements by class name patterns
const classes = await page.evaluate(() => {
  const seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  let node;
  while (node = walk.nextNode()) {
    const cls = node.className;
    if (typeof cls === 'string' && cls) {
      cls.split(/\s+/).forEach(c => { if (c) seen.add(c); });
    }
  }
  return [...seen].sort();
});
console.log(`Found ${classes.length} unique classes`);
console.log(classes.filter(c => /chart|toolbar|crosshair|scale|pane|drawing|indicator|timeframe|axis|grid|candle|volume/.test(c)).join('\n'));

await page.screenshot({ path: `${OUT}/tv-explore-full.png`, fullPage: true });
console.log('Errors:', errors.slice(0, 10));
await browser.close();
