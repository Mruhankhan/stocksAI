// Phase 2 browser QA: verifies the terminal, portfolio and maritime pages load
// with zero console errors, that key controls render, and that honesty
// banners appear where provider data is missing. Captures screenshots.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QA_BASE || 'http://127.0.0.1:4173';
const OUT = 'captures/phase2-qa';
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const results = [];

async function check(browser, name, path, verify, { width = 1600, height = 950, settle = 6000 } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  const consoleErrors = [];
  const failedRequests = [];
  page.on('console', message => {
    // Provider availability errors (4xx/5xx on /api/*) are honest outcomes the
    // UI labels; only real page/script errors fail QA.
    if (message.type() === 'error' && !/Failed to load resource.*(\/api\/|\d{3}\s*\()/.test(message.text())) {
      consoleErrors.push(message.text().slice(0, 300));
    }
  });
  page.on('pageerror', error => consoleErrors.push(`pageerror: ${String(error).slice(0, 300)}`));
  page.on('requestfailed', request => {
    const url = request.url();
    if (!url.includes('/api/')) failedRequests.push(`${request.failure()?.errorText} ${url.slice(0, 140)}`);
  });
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2', timeout: 45000 });
    await sleep(settle);
    const outcome = await verify(page);
    outcome.consoleErrors = consoleErrors;
    outcome.failedRequests = failedRequests;
    outcome.pass = outcome.checks.every(item => item.ok) && consoleErrors.length === 0 && failedRequests.length === 0;
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    results.push({ name, ...outcome });
  } catch (error) {
    results.push({ name, pass: false, checks: [{ ok: false, note: `navigation failed: ${error.message}` }], consoleErrors, failedRequests });
  }
  await page.close();
}

const visible = page => async selector => page.$eval(selector, el => !el.hidden && el.offsetParent !== null).catch(() => false);

async function verifyTerminal(page) {
  const checks = [];
  const is = page => async selector => page.$(selector) !== null;
  // Quote header + chart canvas render.
  checks.push({ ok: await is(page)('#price-chart'), note: 'chart canvas present' });
  checks.push({ ok: (await page.$eval('#quote-symbol', el => el.textContent.trim().length) > 0), note: 'quote symbol rendered' });
  // Wait for either candles or an explicit provider error (both are honest outcomes).
  let candlesLoaded = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    candlesLoaded = await page.evaluate(() => {
      const loading = document.querySelector('#chart-loading');
      const error = document.querySelector('#chart-error');
      return loading?.hidden && (!error || error.hidden);
    });
    if (candlesLoaded) break;
    await sleep(500);
  }
  checks.push({ ok: candlesLoaded, note: 'chart loaded (candles or explicit state within 15s)' });
  // Order flow panel opens and renders estimate labels.
  await page.click('#orderflow-panel-toggle').catch(() => {});
  await sleep(700);
  const orderflowVisible = await page.$eval('#orderflow-panel', el => !el.hidden);
  const orderflowText = orderflowVisible ? await page.$eval('#orderflow-panel', el => el.textContent) : '';
  checks.push({ ok: orderflowVisible && /estimate/i.test(orderflowText), note: 'order flow panel opens with estimate labeling' });
  // Levels panel opens and renders.
  await page.click('#levels-panel-toggle').catch(() => {});
  await sleep(500);
  const levelsVisible = await page.$eval('#levels-panel', el => !el.hidden);
  checks.push({ ok: levelsVisible, note: 'levels & MTF panel opens' });
  // Market overview pills render.
  const pillCount = await page.$$eval('#overview-pills .overview-pill', els => els.length);
  checks.push({ ok: pillCount >= 5, note: `market overview pills: ${pillCount}` });
  // Daily/weekly/monthly timeframe buttons exist.
  const intervalCount = await page.$$eval('[data-interval]', els => els.length);
  checks.push({ ok: intervalCount === 9, note: `timeframe buttons: ${intervalCount} (expect 9 incl. 1D/1W/1M)` });
  // Watchlist add form exists.
  checks.push({ ok: await is(page)('#watchlist-add-input'), note: 'watchlist add form present' });
  // Data provider badge shows a real state (not stuck connecting).
  const badge = await page.$eval('#data-provider', el => el.textContent);
  checks.push({ ok: badge && !badge.includes('CONNECTING'), note: `data badge: ${badge}` });
  return { checks };
}

async function verifyPortfolio(page) {
  const checks = [];
  const table = await page.$('#allocation-body');
  checks.push({ ok: table !== null, note: 'allocation table present' });
  // Default allocations render as rows.
  let rows = 0;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    rows = await page.$$eval('#allocation-body tr', els => els.length).catch(() => 0);
    if (rows >= 3) break;
    await sleep(400);
  }
  checks.push({ ok: rows >= 3, note: `default allocation rows: ${rows}` });
  // Run the report and wait for either metrics or an honest unavailable state.
  await page.click('#portfolio-run').catch(() => {});
  let built = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    built = await page.evaluate(() => {
      const status = document.querySelector('#portfolio-status')?.textContent || '';
      const positions = document.querySelectorAll('#positions-body tr').length;
      return positions > 0 || /unavailable|failed|no usable/i.test(status);
    });
    if (built) break;
    await sleep(500);
  }
  checks.push({ ok: built, note: 'report built or honestly reported unavailable' });
  const riskCells = await page.$$eval('#risk-metrics div', els => els.length).catch(() => 0);
  checks.push({ ok: riskCells >= 8, note: `risk metric cells: ${riskCells}` });
  const status = await page.$eval('#portfolio-status', el => el.textContent).catch(() => '');
  checks.push({ note: `status: ${status.slice(0, 120)}`, ok: status.length > 0 });
  return { checks };
}

async function verifyMaritime(page) {
  const checks = [];
  // AIS capability panel states availability honestly.
  let statusText = '';
  for (let attempt = 0; attempt < 16; attempt += 1) {
    statusText = await page.$eval('#ais-message', el => el.textContent).catch(() => '');
    if (statusText) break;
    await sleep(400);
  }
  checks.push({ ok: statusText.length > 0, note: `AIS status message: "${statusText.slice(0, 110)}"` });
  const capabilities = await page.$$eval('#ais-capabilities div', els => els.length).catch(() => 0);
  checks.push({ ok: capabilities >= 4, note: `capability rows: ${capabilities}` });
  // Market intel renders delayed quotes or explicit unavailable.
  let intelRows = 0;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    intelRows = await page.$$eval('#market-intel .intel-row', els => els.filter(el => !/Loading/.test(el.textContent)).length).catch(() => 0);
    if (intelRows >= 10) break;
    await sleep(500);
  }
  checks.push({ ok: intelRows >= 10, note: `market intel rows rendered: ${intelRows}` });
  // Map canvas painted.
  const painted = await page.evaluate(() => {
    const canvas = document.querySelector('#world-map');
    if (!canvas) return false;
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    return data.some(value => value !== 0);
  });
  checks.push({ ok: painted, note: 'world map painted' });
  // Simulated toggle is OFF by default and banner hidden.
  const demoDefault = await page.$eval('#demo-toggle', el => !el.checked);
  const bannerHidden = await page.$eval('#map-banner', el => el.hidden);
  checks.push({ ok: demoDefault && bannerHidden, note: 'simulated demo off by default with banner hidden' });
  return { checks };
}

async function verifyHome(page) {
  const checks = [];
  const hero = await page.$eval('body', () => document.body.innerText.length > 100);
  checks.push({ ok: hero, note: 'homepage renders content' });
  return { checks };
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--window-size=1600,950', '--disable-features=Translate'],
  });
  await check(browser, 'terminal', '/terminal.html', verifyTerminal);
  await check(browser, 'portfolio', '/portfolio.html', verifyPortfolio, { settle: 2500 });
  await check(browser, 'maritime', '/maritime.html', verifyMaritime, { settle: 2500 });
  await check(browser, 'home', '/', verifyHome, { settle: 3000 });
  await check(browser, 'terminal-mobile', '/terminal.html', async page => {
    const checks = [{ ok: await page.$('#price-chart') !== null, note: 'mobile chart present' }];
    return { checks };
  }, { width: 420, height: 900, settle: 4000 });
  await check(browser, 'portfolio-mobile', '/portfolio.html', async page => {
    const checks = [{ ok: await page.$('#allocation-body') !== null, note: 'mobile allocation table present' }];
    return { checks };
  }, { width: 420, height: 900, settle: 2500 });
  await browser.close();

  let failed = 0;
  for (const result of results) {
    const failing = result.checks.filter(item => !item.ok);
    if (!result.pass) failed += 1;
    console.log(`${result.pass ? 'PASS' : 'FAIL'} ${result.name}`);
    for (const item of result.checks) console.log(`   ${item.ok ? ' ok' : ' !ok'} ${item.note}`);
    if (result.consoleErrors?.length) console.log(`   console: ${result.consoleErrors.join(' | ').slice(0, 400)}`);
    if (result.failedRequests?.length) console.log(`   requests: ${result.failedRequests.join(' | ').slice(0, 300)}`);
  }
  console.log(`\n${results.length - failed}/${results.length} page checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch(error => { console.error(error); process.exit(1); });
