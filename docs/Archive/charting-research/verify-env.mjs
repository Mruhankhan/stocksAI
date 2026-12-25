// Verify both StocksAI and TradingView load in real browser contexts.
import { mkdirSync } from 'node:fs';

let playwright;
try {
  playwright = await import('playwright');
} catch {
  console.error('playwright not installed');
  process.exit(2);
}

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const browser = await playwright.chromium.launch({ executablePath: CHROME });

async function takeScreenshot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

// ---- StocksAI terminal ----
const stocksPage = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
const errors = [];
stocksPage.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
stocksPage.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
await stocksPage.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await stocksPage.waitForTimeout(3000);
await takeScreenshot(stocksPage, 'stocksai-terminal-initial');
console.log('StocksAI title:', await stocksPage.title());
console.log('StocksAI errors:', errors.slice(0, 5));
const price = await stocksPage.locator('#quote-price').textContent().catch(() => '—');
console.log('StocksAI price:', price?.trim());

// ---- TradingView ----
const tvPage = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
const tvErrors = [];
tvPage.on('pageerror', e => tvErrors.push(`pageerror: ${e.message}`));
tvPage.on('console', m => { if (m.type() === 'error') tvErrors.push(`console: ${m.text()}`); });
await tvPage.goto('https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL', { waitUntil: 'domcontentloaded', timeout: 60000 });
await tvPage.waitForTimeout(8000);
await takeScreenshot(tvPage, 'tradingview-initial');
console.log('TradingView title:', await tvPage.title());
console.log('TradingView URL:', tvPage.url());
console.log('TradingView errors:', tvErrors.slice(0, 5));

await browser.close();
console.log('Verification complete.');
