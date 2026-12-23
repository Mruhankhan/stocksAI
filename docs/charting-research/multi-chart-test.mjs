// Test multi-chart layout feature.
import { mkdirSync } from 'node:fs';

let playwright;
try { playwright = await import('playwright'); } catch { console.error('playwright not installed'); process.exit(2); }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'captures/charting';
mkdirSync(OUT, { recursive: true });

const results = [];
function record(name, ok, note = '') { results.push({ name, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? ` — ${note}` : ''}`); }

const browser = await playwright.chromium.launch({ executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=5m', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(3000);

// Check second chart is hidden initially
const chart2Hidden = await page.locator('#price-chart-2').isHidden().catch(() => true);
record('Second chart hidden initially', chart2Hidden, `hidden=${chart2Hidden}`);

// Toggle dual layout
await page.locator('#layout-toggle').click();
await page.waitForTimeout(1000);
const chart2Visible = await page.locator('#price-chart-2').isVisible().catch(() => false);
record('Second chart visible after layout toggle', chart2Visible, `visible=${chart2Visible}`);

const stageDual = await page.locator('#chart-stage').getAttribute('class');
record('Chart stage has dual class', /dual/.test(stageDual || ''), `class="${stageDual}"`);

// Screenshot dual layout
await page.screenshot({ path: `${OUT}/stocksai-dual-chart.png`, fullPage: true });

// Toggle back to single
await page.locator('#layout-toggle').click();
await page.waitForTimeout(1000);
const chart2HiddenAgain = await page.locator('#price-chart-2').isHidden().catch(() => true);
record('Second chart hidden after toggle back', chart2HiddenAgain, `hidden=${chart2HiddenAgain}`);

console.log('\nErrors:', errors.slice(0, 5));
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
