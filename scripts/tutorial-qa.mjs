import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const base = process.env.TEST_URL || 'http://127.0.0.1:4173';
const errors = [];
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1440, height: 900 });
  await mkdir('docs/tutorial-screenshots', { recursive: true });
  for (const path of ['/', '/backtest.html', '/portfolio.html', '/maritime.html']) {
    await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-tour-help]');
    assert.equal(await page.$('.tour-welcome'), null, `Unexpected onboarding on ${path}`);
    await page.click('[data-tour-help]');
    await page.waitForSelector('.tour-menu');
    const panel = await page.$eval('.tour-menu', el => { const r = el.getBoundingClientRect(); return { right: innerWidth - r.right, width: r.width, height: r.height }; });
    assert.ok(panel.right >= 0 && panel.right <= 20 && panel.width > 200 && panel.height > 200, `Panel not visible on right at ${path}`);
    await page.click('[data-close]');
  }
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-tour-help]');
  assert.equal(await page.$('.tour-welcome'), null);
  await page.click('[data-tour-help]');
  await page.click('[data-start="watchlist"]');
  await page.waitForSelector('.tour-lesson');
  assert.equal(await page.$eval('[data-tour-next]', b => b.disabled), true);
  await new Promise(resolve => setTimeout(resolve, 600));
  await page.screenshot({ path: 'docs/tutorial-screenshots/watchlist-lesson.png' });
  await page.type('#watchlist-add-input', 'MSCI');
  await page.click('#watchlist-add-form button');
  await page.waitForFunction(() => !document.querySelector('[data-tour-next]')?.disabled);
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('stocksai.watchlist')).includes('MSCI')));
  await page.click('[data-tour-next]');
  await page.waitForFunction(() => document.querySelector('.driver-popover-title')?.textContent === 'Open a saved symbol');
  await page.click('[data-tour-back]');
  await page.waitForSelector('#watchlist-add-form');
  await page.click('[data-exit]');
  await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover'));
  await page.click('[data-tour-help]');
  await page.click('[data-resume="watchlist"]');
  await page.waitForSelector('.tour-lesson');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tour-lesson');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover'));
  await page.setViewport({ width: 390, height: 844 });
  for (const path of ['/', '/backtest.html', '/portfolio.html', '/maritime.html']) {
    await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-tour-help]');
    await page.click('[data-tour-help]');
    await page.waitForSelector('.tour-menu');
    const right = await page.$eval('.tour-menu', el => innerWidth - el.getBoundingClientRect().right);
    assert.ok(right >= 0 && right <= 16, `Mobile panel not on right at ${path}`);
    await page.click('[data-close]');
  }
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.click('[data-tour-help]');
  await page.click('[data-start="portfolio-basics"]');
  await page.waitForFunction(() => location.pathname === '/portfolio.html');
  await page.waitForSelector('.tour-lesson');
  await page.click('[data-exit]');
  assert.ok(await page.$('[data-tour-help]'));
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.click('[data-tour-help]');
  await page.waitForSelector('.tour-menu');
  await page.click('[data-close]');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'passed', checks: ['right-side Tutorials on all workspaces', 'real watchlist persistence', 'Next and Back', 'exit', 'resume and refresh', 'mobile Tutorials', 'cross-workspace portfolio spotlight'], pageErrors: errors }));
} finally { await browser.close(); }
