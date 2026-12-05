// Market-data QA: open the real terminal, verify candles across symbols and
// intervals, inspect console/network, and capture screenshots.
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QA_BASE || 'http://127.0.0.1:4173';
const OUT = 'captures/market-qa';
import { mkdirSync } from 'node:fs';
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForCandles(page, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const count = await page.evaluate(() => {
      const badge = document.querySelector('#data-provider')?.textContent || '';
      const loading = document.querySelector('#chart-loading');
      const error = document.querySelector('#chart-error');
      const hidden = el => el && el.hidden;
      return {
        badge,
        loading: !hidden(loading),
        error: !hidden(error),
        errorText: error?.hidden ? '' : document.querySelector('#chart-error-message')?.textContent || '',
        ws: !!window.WebSocket && badge !== 'CONNECTING…',
      };
    });
    if (!count.loading && !count.error) return count;
    if (count.error) return count;
    await sleep(400);
  }
  return page.evaluate(() => ({ badge: document.querySelector('#data-provider')?.textContent, loading: !document.querySelector('#chart-loading')?.hidden, error: !document.querySelector('#chart-error')?.hidden, errorText: '' }));
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--window-size=1600,950', '--disable-features=Translate'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 950 });

  const consoleErrors = [];
  const failedRequests = [];
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type())) consoleErrors.push(`${message.type()}: ${message.text()}`);
  });
  page.on('requestfailed', request => failedRequests.push(`${request.failure()?.errorText} ${request.url()}`));
  page.on('response', response => { if (response.status() >= 500) failedRequests.push(`HTTP ${response.status()} ${response.url()}`); });

  const report = { consoleErrors, failedRequests, symbols: {}, intervals: {}, ws: {} };

  for (const symbol of ['AAPL', 'NVDA', 'MSFT', 'TSLA']) {
    await page.goto(`${BASE}/terminal.html?symbol=${symbol}&interval=1m`, { waitUntil: 'domcontentloaded' });
    const state = await waitForCandles(page);
    await sleep(2500); // allow WS ticks + render
    const probe = await page.evaluate(() => ({
      badge: document.querySelector('#data-provider')?.textContent || '',
      marketState: document.querySelector('#market-state')?.textContent || '',
      price: document.querySelector('#quote-price')?.textContent || '',
      status: document.querySelector('#status')?.textContent?.slice(0, 120) || '',
      name: document.querySelector('#quote-name')?.textContent || '',
      volume: document.querySelector('#volume-value')?.textContent || '',
    }));
    report.symbols[symbol] = { ...state, ...probe };
    await page.screenshot({ path: `${OUT}/${symbol}-1m.png` });
  }

  // Every timeframe on AAPL
  for (const interval of ['5m', '10m', '15m', '30m', '1h']) {
    await page.goto(`${BASE}/terminal.html?symbol=AAPL&interval=${interval}`, { waitUntil: 'domcontentloaded' });
    const state = await waitForCandles(page);
    await sleep(1200);
    const badge = await page.evaluate(() => document.querySelector('#data-provider')?.textContent || '');
    report.intervals[interval] = { ...state, badge };
    await page.screenshot({ path: `${OUT}/AAPL-${interval}.png` });
  }

  // WS live-ness probe: quote messages should update the header price
  const priceA = await page.evaluate(() => document.querySelector('#quote-price')?.textContent);
  await sleep(7000);
  const priceB = await page.evaluate(() => document.querySelector('#quote-price')?.textContent);
  const badge = await page.evaluate(() => document.querySelector('#data-provider')?.textContent);
  report.ws = { priceA, priceB, badge, changed: priceA !== priceB };

  // Canvas actually painted candles?
  report.canvas = await page.evaluate(() => {
    const canvas = document.querySelector('#price-chart');
    if (!canvas) return { painted: false, reason: 'no canvas' };
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let nonBackground = 0;
    for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) nonBackground += 1;
    return { painted: nonBackground > 1000, nonBackgroundPixels: nonBackground };
  });
  await page.screenshot({ path: `${OUT}/final.png` });

  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch(error => { console.error('QA failed:', error); process.exit(1); });
