// Phase 1 step 8: Take initial screenshots at matching viewport dimensions
// for StocksAI and TradingView, side by side comparison.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop', width: 1600, height: 950 },
  { name: 'desktop-wide', width: 1920, height: 1080 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];

const browser = await playwright.chromium.launch({ executablePath: CHROME });

for (const vp of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  // StocksAI
  await page.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/stocksai-${vp.name}.png`, fullPage: true });
  console.log(`StocksAI ${vp.name}: title="${await page.title()}" errors=${errors.length}`);

  // TradingView
  const page2 = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const tvErrors = [];
  page2.on('pageerror', e => tvErrors.push(`pageerror: ${e.message}`));
  page2.on('console', m => { if (m.type() === 'error') tvErrors.push(`console: ${m.text()}`); });
  await page2.goto('https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page2.waitForTimeout(10000);
  await page2.screenshot({ path: `${OUT}/tradingview-${vp.name}.png`, fullPage: true });
  console.log(`TradingView ${vp.name}: title="${await page2.title()}" errors=${tvErrors.length}`);

  await page.close();
  await page2.close();
}

await browser.close();
console.log('Phase 1 screenshots complete.');
