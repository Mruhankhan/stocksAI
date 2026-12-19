import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1440, height: 900 });
  const base = process.env.TEST_URL || 'http://127.0.0.1:4173';
  await mkdir('docs/tutorial-screenshots', { recursive: true });
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-skip-welcome]');
  await page.click('[data-skip-welcome]');
  await page.click('[data-tour-help]');
  await page.click('[data-start="terminal"]');
  await page.waitForSelector('.stocks-tour-popover');
  await new Promise(resolve => setTimeout(resolve, 600));
  await page.screenshot({ path: 'docs/tutorial-screenshots/terminal-spotlight.png' });
  await page.click('#search-form button');
  await page.waitForFunction(() => !document.querySelector('[data-tour-next]')?.disabled);
  await page.click('[data-tour-next]');
  await page.waitForFunction(() => document.querySelector('.stocks-tour-popover .driver-popover-title')?.textContent === 'Market overview');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.stocks-tour-popover .driver-popover-title')?.textContent === 'Market overview');
  await page.click('[data-tour-back]');
  await page.waitForFunction(() => document.querySelector('.stocks-tour-popover .driver-popover-title')?.textContent === 'Symbol search');
  await page.click('[data-exit]');
  await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover'));
  await page.click('[data-tour-help]');
  await page.click('[data-resume="terminal"]');
  await page.waitForSelector('.stocks-tour-popover');
  await page.click('[data-skip]');
  await page.waitForFunction(() => document.querySelector('.stocks-tour-popover .driver-popover-title')?.textContent === 'Market overview');
  await page.click('[data-exit]');
  for (const route of ['backtest', 'portfolio', 'maritime']) {
    await page.goto(base + '/' + route + '.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-tour-help]');
    await page.click('[data-tour-help]');
    await page.waitForSelector('.tour-menu');
  }
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-tour-help]');
  await page.click('[data-tour-help]');
  await page.click('[data-start="beginner"]');
  await page.waitForSelector('[data-tour-next]');
  await page.click('[data-tour-next]');
  await page.waitForSelector('[data-skip]');
  await page.click('[data-skip]');
  await page.waitForFunction(() => document.querySelector('.driver-popover-title')?.textContent === 'Read the chart');
  await page.click('[data-tour-next]');
  await page.waitForSelector('[data-skip]');
  await page.click('[data-skip]');
  await page.waitForFunction(() => location.pathname === '/portfolio.html');
  await page.waitForFunction(() => document.querySelector('.driver-popover-title')?.textContent === 'Portfolio research');
  await page.click('[data-tour-next]');
  await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-tour-help]');
  await page.waitForFunction(() => !document.querySelector('.tour-welcome-backdrop') && !document.querySelector('.stocks-tour-popover'));
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(base + '/terminal.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-tour-help]');
  await page.click('[data-tour-help]');
  await page.click('[data-start="terminal"]');
  await page.waitForSelector('.stocks-tour-popover');
  await new Promise(resolve => setTimeout(resolve, 600));
  await page.screenshot({ path: 'docs/tutorial-screenshots/mobile-spotlight.png' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover'));
  console.log(JSON.stringify({ result: 'passed', pageErrors: errors }));
} finally { await browser.close(); }
