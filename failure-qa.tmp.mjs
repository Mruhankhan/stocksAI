// Failure-path QA: with STOCKSAI_OFFLINE=1 the backend refuses all providers.
// The terminal must show an explicit error + retry — never fake candles — and
// must recover automatically once the backend is healthy again.
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QA_BASE || 'http://127.0.0.1:4174';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function probe(browser, label) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 950 });
  const errors = [];
  page.on('response', response => { if (response.url().includes('/api/chart') && response.status() >= 400) errors.push(`HTTP ${response.status()} chart`); });
  await page.goto(`${BASE}/terminal.html?symbol=AAPL&interval=1m`, { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  const state = await page.evaluate(() => ({
    errorShown: !document.querySelector('#chart-error')?.hidden,
    errorText: document.querySelector('#chart-error-message')?.textContent?.slice(0, 200) || '',
    retryButton: !!document.querySelector('#retry-chart'),
    status: document.querySelector('#status')?.textContent?.slice(0, 140) || '',
    badge: document.querySelector('#data-provider')?.textContent || '',
    headerPrice: document.querySelector('#quote-price')?.textContent || '',
    canvasPainted: (() => {
      const canvas = document.querySelector('#price-chart');
      if (!canvas) return false;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) painted += 1;
      return painted > 5000;
    })(),
  }));
  await page.screenshot({ path: `captures/market-qa/offline-${label}.png` });
  await page.close();
  return { ...state, chartApiErrors: errors };
}

async function main() {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--window-size=1600,950'] });
  console.log('--- OFFLINE backend (STOCKSAI_OFFLINE=1) ---');
  console.log(JSON.stringify(await probe(browser, 'offline'), null, 2));
  await browser.close();
}

main().catch(error => { console.error('QA failed:', error); process.exit(1); });
