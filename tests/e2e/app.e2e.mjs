// End-to-end check of the running app against REAL provider data.
//
// Prerequisites: backend on 4185 (`npm run backend`) and Vite on 4173
// (`npm run dev`), or set E2E_BASE to a server that serves both (`python
// backend/server.py` after `npm run build`). Requires the `playwright` package and a
// Chromium build (`npx playwright install chromium`), or set
// PLAYWRIGHT_CHROMIUM to an existing Chromium/Chrome executable.
//
//   node tests/e2e/app.e2e.mjs
//
// The script fails (exit 1) on page errors, on any fabricated/illustrative
// label in the terminal, on a feed badge stuck at "Connecting", and when a
// valid symbol does not render real candles. Screenshots go to captures/e2e/.
import { mkdirSync } from 'node:fs';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('The `playwright` package is not installed. Run `npm i -D playwright && npx playwright install chromium`.');
  process.exit(2);
}

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:4173';
const OUT = 'captures/e2e';
mkdirSync(OUT, { recursive: true });
const results = [];
const record = (page, name, ok, note = '') => { results.push({ page, name, ok, note }); };

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});

async function open(path, viewport = { width: 1600, height: 950 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text().slice(0, 240));
  });
  const sockets = [];
  page.on('websocket', socket => sockets.push(socket));
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return { page, errors, sockets };
}

// ------------------------------------------------------------------ terminal
{
  const { page, errors, sockets } = await open('/terminal.html?symbol=AAPL&interval=5m');
  await page.waitForFunction(() => document.querySelector('#chart-loading')?.hidden === true, null, { timeout: 60000 }).catch(() => {});
  const errorVisible = await page.locator('#chart-error').isVisible();
  record('terminal', 'AAPL 5m chart loads without error', !errorVisible, errorVisible ? await page.locator('#chart-error-message').textContent() : '');
  const price = (await page.locator('#quote-price').textContent())?.trim();
  record('terminal', 'quote price is a number', /\d/.test(price || ''), price);
  const badge = (await page.locator('#data-provider').textContent())?.trim();
  record('terminal', 'feed badge shows a real provider state', /^(LIVE|DELAYED|END-OF-DAY|STALE) · \w+/.test(badge || ''), badge);
  record('terminal', 'no illustrative/simulated data label', !/illustrative|simulated/i.test(await page.locator('body').innerText()), '');
  const connection = await page.locator('#shell-connection').getAttribute('data-state').catch(() => null);
  record('terminal', 'shell connection not stuck on connecting', connection && connection !== 'connecting', connection);
  await page.waitForFunction(() => {
    const quotes = [...document.querySelectorAll('#overview-pills .overview-pill strong')];
    return quotes.length === 5 && quotes.every(q => q.textContent !== '…');
  }, null, { timeout: 45000 }).catch(() => {});
  const overview = await page.locator('#overview-status').textContent();
  const expected = ['^GSPC','^NDX','^DJI','^RUT','^VIX'];
  const pills = await page.locator('#overview-pills .overview-pill').evaluateAll(nodes =>
    nodes.map(n => ({symbol:n.dataset.overview, price:n.querySelector('strong').textContent})));
  const priced = pills.filter((p,i) => expected[i] === p.symbol && Number(p.price.replaceAll(',', '')) > 0).length;
  record('terminal', 'all index rows have matching symbols and quotes', pills.length === expected.length && priced === expected.length,
    priced + '/' + expected.length + ' priced · ' + overview);
  await page.waitForTimeout(1500);
  record('terminal', 'live quote WebSocket connected through the proxy', sockets.some(socket => socket.url().includes('/ws/quotes') && !socket.isClosed()), sockets.map(socket => socket.url()).join(','));
  await page.screenshot({ path: `${OUT}/terminal-aapl-5m.png` });

  // Interval switch to daily and an invalid ticker.
  await page.goto(`${BASE}/terminal.html?symbol=SPY&interval=1D`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#chart-loading')?.hidden === true, null, { timeout: 60000 }).catch(() => {});
  record('terminal', 'SPY 1D loads', !(await page.locator('#chart-error').isVisible()), '');
  const invalidResponse = page.waitForResponse(r => {
    const u = new URL(r.url());
    return u.pathname === '/api/chart' && u.searchParams.get('symbol') === 'ZZZZQ';
  });
  await page.goto(`${BASE}/terminal.html?symbol=ZZZZQ&interval=1D`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chart-error').waitFor({ state: 'visible', timeout: 60000 }).catch(() => {});
  const invalid = await page.locator('#chart-error-message').textContent().catch(() => '');
  // An exchange lookup may report 404 while another provider is down. The manager
  // correctly reports aggregate unavailability in that case, never a confirmed delisting.
  const response = await invalidResponse;
  const matchesError = response.status() === 404 ? /not found|no market data exists/i.test(invalid || '')
    : response.status() === 502 && /unavailable/i.test(invalid || '');
  record('terminal', 'unknown ticker reflects provider failure and clears price',
    matchesError && await page.locator('#chart-error').isVisible() && !/\d/.test(await page.locator('#quote-price').innerText()),
    response.status() + ' ' + invalid?.slice(0, 120));
  record('terminal', 'no page errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ----------------------------------------------------------------- portfolio
{
  const { page, errors } = await open('/portfolio.html');
  await page.locator('#portfolio-run').click().catch(() => {});
  await page.waitForFunction(() => /Report built from/i.test(document.body.innerText), null, { timeout: 90000 }).catch(() => {});
  const text = await page.locator('body').innerText();
  const match = text.match(/Report built from (\d+) shared daily closes/);
  record('portfolio', 'SPY/QQQ/GLD report built from shared daily closes', Boolean(match) && Number(match[1]) > 200, match ? match[0] : text.slice(0, 160));
  record('portfolio', 'no page errors', errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: `${OUT}/portfolio.png` });
  await page.close();
}

// ------------------------------------------------------------ maritime/home
for (const [name, path] of [['maritime', '/maritime.html'], ['home', '/']]) {
  const { page, errors } = await open(path);
  await page.waitForTimeout(5000);
  record(name, 'page renders without page errors', errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await page.close();
}

await browser.close();
for (const item of results) console.log(`${item.ok ? 'PASS' : 'FAIL'}  [${item.page}] ${item.name}${item.note ? `  — ${item.note}` : ''}`);
const failed = results.filter(item => !item.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
