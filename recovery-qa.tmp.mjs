// End-to-end failure -> recovery QA on an isolated port pair:
//   backend 4187 with STOCKSAI_OFFLINE=1  -> terminal must show error + retry, never fake candles
//   backend 4187 healthy again            -> clicking "Try again" restores real candles
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitHealthy(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return false;
}

function startBackend(offline) {
  const child = spawn('python', ['server.py'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: '4187', STOCKSAI_OFFLINE: offline ? '1' : '0' },
    stdio: 'ignore',
    shell: false,
  });
  return child;
}

async function probe(page, label) {
  await sleep(6000);
  const state = await page.evaluate(() => ({
    errorShown: !document.querySelector('#chart-error')?.hidden,
    errorText: (document.querySelector('#chart-error-message')?.textContent || '').slice(0, 220),
    status: (document.querySelector('#status')?.textContent || '').slice(0, 160),
    badge: document.querySelector('#data-provider')?.textContent || '',
    headerPrice: document.querySelector('#quote-price')?.textContent || '',
    candleCount: document.querySelector('#data-window')?.textContent?.includes('O ') ? 'crosshair' : 'n/a',
    canvasPainted: (() => {
      const canvas = document.querySelector('#price-chart');
      if (!canvas) return false;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) painted += 1;
      return painted > 5000;
    })(),
  }));
  await page.screenshot({ path: `captures/market-qa/recovery-${label}.png` });
  return state;
}

async function main() {
  let backend = startBackend(true);
  if (!await waitHealthy('http://127.0.0.1:4187/api/health')) { console.error('offline backend never became healthy'); process.exit(1); }
  const vite = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '4175', '--strictPort', '--bypass-lock'], {
    cwd: process.cwd(),
    env: { ...process.env, STOCKSAI_API_URL: 'http://127.0.0.1:4187' },
    stdio: 'ignore',
    shell: true,
  });
  await waitHealthy('http://127.0.0.1:4175/', 20000).catch(() => {});

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--window-size=1600,950'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 950 });
  await page.goto('http://127.0.0.1:4175/terminal.html?symbol=AAPL&interval=1m', { waitUntil: 'domcontentloaded' });
  console.log('--- OFFLINE (all providers refused) ---');
  console.log(JSON.stringify(await probe(page, 'offline'), null, 2));

  // Recover: swap in a healthy backend, then click the in-UI retry button.
  backend.kill();
  backend = startBackend(false);
  if (!await waitHealthy('http://127.0.0.1:4187/api/health')) { console.error('healthy backend never came up'); process.exit(1); }
  await page.click('#retry-chart');
  console.log('--- RECOVERED (retry clicked, same page) ---');
  console.log(JSON.stringify(await probe(page, 'recovered'), null, 2));

  await browser.close();
  vite.kill();
  backend.kill();
  process.exit(0);
}

main().catch(error => { console.error('QA failed:', error); process.exit(1); });
