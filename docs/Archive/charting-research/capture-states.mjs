// Capture StocksAI chart in various states for visual inspection.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const browser = await playwright.chromium.launch({ executablePath: CHROME });

async function capture(page, name, waitMs = 3000) {
  await page.waitForTimeout(waitMs);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log(`Captured ${name}`);
}

// 1. Default candle chart
const p1 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p1.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await capture(p1, 'stocksai-candle');
await p1.close();

// 2. Line chart
const p2 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p2.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p2.waitForTimeout(3000);
await p2.locator('#chart-type-line').click();
await capture(p2, 'stocksai-line', 1000);
await p2.close();

// 3. Log scale
const p3 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p3.goto('http://127.0.0.1:4173/terminal.html?symbol=NVDA&interval=1D', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p3.waitForTimeout(3000);
await p3.locator('#scale-mode-log').click();
await capture(p3, 'stocksai-log', 1000);
await p3.close();

// 4. Percentage scale
const p4 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p4.goto('http://127.0.0.1:4173/terminal.html?symbol=AMD&interval=1D', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p4.waitForTimeout(3000);
await p4.locator('#scale-mode-percentage').click();
await capture(p4, 'stocksai-pct', 1000);
await p4.close();

// 5. Area chart
const p5 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p5.goto('http://127.0.0.1:4173/terminal.html?symbol=MSFT&interval=1h', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p5.waitForTimeout(3000);
await p5.locator('#chart-type-area').click();
await capture(p5, 'stocksai-area', 1000);
await p5.close();

// 6. Bars chart
const p6 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p6.goto('http://127.0.0.1:4173/terminal.html?symbol=ALAB&interval=15m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p6.waitForTimeout(3000);
await p6.locator('#chart-type-bars').click();
await capture(p6, 'stocksai-bars', 1000);
await p6.close();

await browser.close();
console.log('All state captures complete.');
