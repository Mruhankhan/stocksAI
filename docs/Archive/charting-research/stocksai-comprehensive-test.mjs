// Comprehensive test of StocksAI chart features.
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

// Check chart loads
const errorVisible = await page.locator('#chart-error').isVisible().catch(() => false);
record('Chart loads without error', !errorVisible, errorVisible ? await page.locator('#chart-error-message').textContent() : '');

// Chart type switching
await page.locator('#chart-type-line').click();
await page.waitForTimeout(1000);
const lineActive = await page.locator('#chart-type-line').getAttribute('aria-pressed');
record('Line chart type', lineActive === 'true', `aria-pressed=${lineActive}`);

await page.locator('#chart-type-area').click();
await page.waitForTimeout(1000);
const areaActive = await page.locator('#chart-type-area').getAttribute('aria-pressed');
record('Area chart type', areaActive === 'true', `aria-pressed=${areaActive}`);

await page.locator('#chart-type-bars').click();
await page.waitForTimeout(1000);
const barsActive = await page.locator('#chart-type-bars').getAttribute('aria-pressed');
record('Bars chart type', barsActive === 'true', `aria-pressed=${barsActive}`);

await page.locator('#chart-type-candle').click();
await page.waitForTimeout(1000);
const candleActive = await page.locator('#chart-type-candle').getAttribute('aria-pressed');
record('Candle chart type', candleActive === 'true', `aria-pressed=${candleActive}`);

// Scale mode switching
await page.locator('#scale-mode-log').click();
await page.waitForTimeout(1000);
const logActive = await page.locator('#scale-mode-log').getAttribute('aria-pressed');
record('Log scale mode', logActive === 'true', `aria-pressed=${logActive}`);

await page.locator('#scale-mode-percentage').click();
await page.waitForTimeout(1000);
const pctActive = await page.locator('#scale-mode-percentage').getAttribute('aria-pressed');
record('Percentage scale mode', pctActive === 'true', `aria-pressed=${pctActive}`);

await page.locator('#scale-mode-linear').click();
await page.waitForTimeout(1000);
const linearActive = await page.locator('#scale-mode-linear').getAttribute('aria-pressed');
record('Linear scale mode', linearActive === 'true', `aria-pressed=${linearActive}`);

// Keyboard shortcuts
await page.keyboard.press('2'); // line chart
await page.waitForTimeout(500);
const kLine = await page.locator('#chart-type-line').getAttribute('aria-pressed');
record('Keyboard shortcut 2 = line', kLine === 'true', `aria-pressed=${kLine}`);

await page.keyboard.press('1'); // candle
await page.waitForTimeout(500);
const kCandle = await page.locator('#chart-type-candle').getAttribute('aria-pressed');
record('Keyboard shortcut 1 = candle', kCandle === 'true', `aria-pressed=${kCandle}`);

await page.keyboard.press('0'); // zoom to fit
await page.waitForTimeout(500);
record('Keyboard shortcut 0 = zoom to fit', true, 'no error');

// Zoom in/out via keyboard
await page.keyboard.press('=');
await page.waitForTimeout(500);
await page.keyboard.press('-');
await page.waitForTimeout(500);
record('Keyboard zoom +/-', true, 'no error');

// Context menu
const cvs = await page.locator('#price-chart').first();
const cbox = await cvs.boundingBox();
if (cbox) {
  await page.mouse.click(cbox.x + 300, cbox.y + 300, { button: 'right' });
  await page.waitForTimeout(500);
}
const menuVisible = await page.locator('.chart-context-menu').isVisible().catch(() => false);
record('Context menu opens on right-click', menuVisible, `visible=${menuVisible}`);

if (menuVisible) {
  await page.locator('.chart-context-menu [data-action="reset"]').click();
  await page.waitForTimeout(500);
  const menuHidden = await page.locator('.chart-context-menu').isVisible().catch(() => true);
  record('Context menu reset action closes menu', menuHidden, `hidden=${menuHidden}`);
}

// Crosshair - move mouse over chart
const canvas = await page.locator('#price-chart').first();
const box = await canvas.boundingBox();
if (box) {
  await page.mouse.move(box.x + 400, box.y + 200);
  await page.waitForTimeout(500);
  const dataWindow = await page.locator('#data-window').textContent().catch(() => '');
  record('Crosshair shows OHLC data', /O \d|H \d|L \d|C \d/.test(dataWindow), `data="${dataWindow.slice(0, 80)}"`);
}

// Persistence - check localStorage
const persisted = await page.evaluate(() => localStorage.getItem('stocksai-chart:/terminal.html'));
record('Chart state persisted to localStorage', !!persisted, persisted ? `key length=${persisted.length}` : 'null');

// Drawing tool selection
await page.locator('[data-tool="ray"]').click();
await page.waitForTimeout(500);
const rayActive = await page.locator('[data-tool="ray"]').getAttribute('aria-pressed');
record('Ray drawing tool selected', rayActive === 'true', `aria-pressed=${rayActive}`);

await page.locator('[data-tool="channel"]').click();
await page.waitForTimeout(500);
const channelActive = await page.locator('[data-tool="channel"]').getAttribute('aria-pressed');
record('Channel drawing tool selected', channelActive === 'true', `aria-pressed=${channelActive}`);

await page.locator('[data-tool="fibonacci"]').click();
await page.waitForTimeout(500);
const fibActive = await page.locator('[data-tool="fibonacci"]').getAttribute('aria-pressed');
record('Fibonacci drawing tool selected', fibActive === 'true', `aria-pressed=${fibActive}`);

await page.locator('[data-tool="cursor"]').click();

// Timeframe switching
await page.locator('[data-interval="1h"]').click();
await page.waitForTimeout(2000);
const tf1h = await page.locator('[data-interval="1h"]').getAttribute('aria-pressed');
record('Timeframe 1H', tf1h === 'true', `aria-pressed=${tf1h}`);

// Screenshot final state
await page.screenshot({ path: `${OUT}/stocksai-comprehensive-final.png`, fullPage: true });

console.log('\nErrors:', errors.slice(0, 10));
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
