// Failure -> recovery check for the terminal, on its own port pair so it does
// not disturb a running dev setup:
//   1. backend on 4187 with STOCKSAI_OFFLINE=1 (every provider refuses):
//      the terminal must show the error state with a retry button and must
//      not paint any candles (no fabricated fallback data);
//   2. a healthy backend replaces it on the same port; clicking "Try again"
//      on the same page must load real candles and clear the error.
//
//   node tests/e2e/recovery.e2e.mjs
//
// Needs Python with requirements.txt installed, the `playwright` package and a
// Chromium (PLAYWRIGHT_CHROMIUM may point to an existing executable). Starts
// its own Vite server on 4175. Screenshots go to captures/e2e/.
import { spawn } from 'node:child_process';
import { themes } from '../../frontend/components/charts/chart-studies.js';
import { mkdirSync } from 'node:fs';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('The `playwright` package is not installed. Run `npm i -D playwright && npx playwright install chromium`.');
  process.exit(2);
}

const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const API_PORT = 4187;
const WEB_PORT = Number(process.env.RECOVERY_WEB_PORT || 4175);
const OUT = 'captures/e2e';
mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitHealthy(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(url)).ok) return true;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return false;
}

function startBackend(offline) {
  return spawn(PYTHON, ['-m', 'uvicorn', 'backend.server:app', '--host', '127.0.0.1', '--port', String(API_PORT), '--log-level', 'warning'], {
    cwd: process.cwd(),
    env: { ...process.env, STOCKSAI_OFFLINE: offline ? '1' : '0' },
    stdio: 'ignore',
  });
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await new Promise(resolve => child.once('exit', resolve));
}

async function probe(page, label) {
  await page.waitForFunction(() => !document.querySelector('#chart-error')?.hidden || /O\s/.test(document.querySelector('#data-window')?.textContent || '') || document.querySelector('#data-provider')?.textContent !== 'Connecting', null, { timeout: 30000 }).catch(() => {});
  await sleep(3000);
  const state = await page.evaluate(candleTokens => ({
    errorShown: !document.querySelector('#chart-error')?.hidden,
    errorText: (document.querySelector('#chart-error-message')?.textContent || '').slice(0, 220),
    badge: document.querySelector('#data-provider')?.textContent || '',
    candlesPainted: (() => {
      const canvas = document.querySelector('#price-chart');
      if (!canvas) return false;
      // Count pixels in the actual default chart palette.
      // Background, grid and axes are painted even when there is no data.
      const rgb = name => {
        const probe = document.createElement('span');
        probe.style.color = getComputedStyle(document.documentElement).getPropertyValue(name);
        document.body.append(probe);
        const value = getComputedStyle(probe).color.match(/\d+/g).map(Number);
        probe.remove();
        return value;
      };
      const colours = candleTokens.map(key => rgb('--color-' + key));
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let candlePixels = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (colours.some(([r, g, b]) => Math.abs(data[index] - r) + Math.abs(data[index + 1] - g) + Math.abs(data[index + 2] - b) < 40)) candlePixels += 1;
      }
      return candlePixels > 500;
    })(),
  }), themes.Aureon);
  await page.screenshot({ path: `${OUT}/recovery-${label}.png` });
  return state;
}

const failures = [];
let backend = startBackend(true);
let vite;
let browser;
try {
  if (!await waitHealthy(`http://127.0.0.1:${API_PORT}/api/health`)) throw new Error('offline backend never became healthy');
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort', '--bypass-lock'], {
    cwd: process.cwd(),
    env: { ...process.env, STOCKSAI_API_URL: `http://127.0.0.1:${API_PORT}` },
    stdio: ['ignore','ignore','inherit'],
    windowsHide: true,
  });
  if (!await waitHealthy(`http://127.0.0.1:${WEB_PORT}/terminal.html`) || vite.exitCode !== null) throw new Error('Vite never came up');

  browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(`http://127.0.0.1:${WEB_PORT}/terminal.html?symbol=AAPL&interval=1D`, { waitUntil: 'domcontentloaded' });

  const offline = await probe(page, 'offline');
  console.log('offline  ', JSON.stringify(offline));
  if (!offline.errorShown) failures.push('offline: the error state is not shown');
  if (offline.candlesPainted) failures.push('offline: candles were painted although every provider failed');
  if (!/^UNAVAILABLE/.test(offline.badge)) failures.push(`offline: feed badge reads "${offline.badge}", expected UNAVAILABLE`);

  await stop(backend);
  backend = startBackend(false);
  if (!await waitHealthy(`http://127.0.0.1:${API_PORT}/api/health`)) throw new Error('healthy backend never came up');
  await page.click('#retry-chart');
  const recovered = await probe(page, 'recovered');
  console.log('recovered', JSON.stringify(recovered));
  if (recovered.errorShown) failures.push(`recovered: error still shown (${recovered.errorText})`);
  if (!recovered.candlesPainted) failures.push('recovered: no candles painted after retry');
  if (/^UNAVAILABLE/.test(recovered.badge)) failures.push(`recovered: feed badge still reads "${recovered.badge}"`);
  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join(' | ')}`);
} catch (error) {
  failures.push(error.message);
} finally {
  await browser?.close();
  if (vite) await stop(vite);
  await stop(backend);
}

if (failures.length) {
  console.error(`FAIL\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('PASS: error state without fabricated candles, then recovery on retry');
