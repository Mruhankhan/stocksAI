// Capture comprehensive screenshots of StocksAI for the final QA report.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const browser = await playwright.chromium.launch({ executablePath: CHROME });

async function capture(page, name, url, actions = [], waitMs = 3000) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(waitMs);
  for (const action of actions) {
    if (action.type === 'click') await page.locator(action.selector).click();
    if (action.type === 'wait') await page.waitForTimeout(action.ms);
    if (action.type === 'keyboard') await page.keyboard.press(action.key);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log(`Captured ${name}`);
}

// Desktop - default candle chart
const p1 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p1, 'report-stocksai-candle', 'http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m');
await p1.close();

// Desktop - line chart
const p2 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p2, 'report-stocksai-line', 'http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', [{ type: 'click', selector: '#chart-type-line' }]);
await p2.close();

// Desktop - log scale
const p3 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p3, 'report-stocksai-log', 'http://127.0.0.1:4173/terminal.html?symbol=NVDA&interval=1D', [{ type: 'click', selector: '#scale-mode-log' }]);
await p3.close();

// Desktop - percentage scale
const p4 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p4, 'report-stocksai-pct', 'http://127.0.0.1:4173/terminal.html?symbol=AMD&interval=1D', [{ type: 'click', selector: '#scale-mode-percentage' }]);
await p4.close();

// Desktop - area chart
const p5 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p5, 'report-stocksai-area', 'http://127.0.0.1:4173/terminal.html?symbol=MSFT&interval=1h', [{ type: 'click', selector: '#chart-type-area' }]);
await p5.close();

// Desktop - bars chart
const p6 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p6, 'report-stocksai-bars', 'http://127.0.0.1:4173/terminal.html?symbol=ALAB&interval=15m', [{ type: 'click', selector: '#chart-type-bars' }]);
await p6.close();

// Desktop - dual chart
const p7 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await capture(p7, 'report-stocksai-dual', 'http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', [{ type: 'click', selector: '#layout-toggle' }]);
await p7.close();

// Mobile view
const p8 = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await capture(p8, 'report-stocksai-mobile', 'http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m');
await p8.close();

// Tablet view
const p9 = await browser.newPage({ viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1 });
await capture(p9, 'report-stocksai-tablet', 'http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m');
await p9.close();

// TradingView reference - desktop
const p10 = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
await p10.goto('https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p10.waitForTimeout(12000);
await p10.screenshot({ path: `${OUT}/report-tradingview-desktop.png`, fullPage: true });
console.log('Captured report-tradingview-desktop');
await p10.close();

// TradingView reference - mobile
const p11 = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await p11.goto('https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p11.waitForTimeout(12000);
await p11.screenshot({ path: `${OUT}/report-tradingview-mobile.png`, fullPage: true });
console.log('Captured report-tradingview-mobile');
await p11.close();

await browser.close();
console.log('All final screenshots captured.');
