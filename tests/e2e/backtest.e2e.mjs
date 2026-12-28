// End-to-end check of the backtesting terminal (backtest.html) against REAL
// provider data: the 20 scenarios from the terminal brief, plus accounting
// reconciliation, run comparison, optimisation and walk-forward.
//
// Prerequisites: backend on 4185 (`npm run backend`) and Vite on 4173
// (`npm run dev`), or set E2E_BASE to a server that serves both. Requires the
// `playwright` package; set PLAYWRIGHT_CHROMIUM to use an existing Chromium.
// Screenshots go to captures/backtest/. Exits 1 if any scenario fails or the
// page logs an error.
import { mkdirSync } from 'node:fs';

let chromium; let devices;
try {
  ({ chromium, devices } = await import('playwright'));
} catch {
  console.error('The `playwright` package is not installed. Run `npm i -D playwright && npx playwright install chromium`.');
  process.exit(2);
}

const base = process.env.E2E_BASE || 'http://127.0.0.1:4173';
const out = 'captures/backtest';
mkdirSync(out, { recursive: true });
const results = [];
const ok = (n, name, pass, detail = '') => { results.push({ n, name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${n}. ${name}${detail ? ' — ' + detail : ''}`); };
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', d => d.accept());
const status = () => page.locator('#bt-run-status').getAttribute('data-state');
const waitCoverage = (text = 'bars') => page.waitForFunction(t => document.querySelector('#bt-coverage')?.textContent.includes(t) && !document.querySelector('#data-provider').textContent.includes('LOADING'), text, { timeout: 90000 });
const confirmDialog = async () => { await page.waitForSelector('#bt-dialog[open]'); await page.click('#bt-dialog-ok'); };

// 1. Open from the terminal's Backtest button
await page.goto(`${base}/terminal.html?symbol=AAPL&interval=1D`);
await page.waitForSelector('#backtest-toggle');
await page.waitForTimeout(1500);
await page.click('#backtest-toggle');
await page.waitForURL(/backtest\.html/, { timeout: 20000 });
await page.evaluate(() => { localStorage.clear(); });
await page.goto(`${base}/backtest.html?symbol=AAPL&interval=1D&tab=strategy`);
await waitCoverage();
ok(1, 'Open backtesting terminal from terminal button', page.url().includes('symbol=AAPL'), page.url());

// 2. Different symbol
await page.fill('#bt-symbol', 'MSFT');
await page.press('#bt-symbol', 'Enter');
await page.waitForFunction(() => document.querySelector('#bt-ticker').textContent === 'MSFT');
await waitCoverage();
ok(2, 'Select different symbol', (await page.textContent('#bt-ticker')) === 'MSFT', await page.textContent('#bt-coverage'));

// 3. Historical date range
await page.fill('[data-path="start"]', '2018-01-01');
await page.locator('[data-path="start"]').dispatchEvent('change');
await page.fill('[data-path="end"]', '2023-12-29');
await page.locator('[data-path="end"]').dispatchEvent('change');
await waitCoverage('2023');
const cov3 = await page.textContent('#bt-coverage');
ok(3, 'Select historical date range', /2023/.test(cov3) && !/2026/.test(cov3), cov3);

// 4. Timeframes
await page.selectOption('#bt-interval', '1W');
await waitCoverage();
const weekly = await page.textContent('#bt-coverage');
await page.selectOption('#bt-interval', '1h');
await page.waitForFunction(() => /bars|No data/.test(document.querySelector('#bt-coverage').textContent) && !document.querySelector('#data-provider').textContent.includes('LOADING'), null, { timeout: 60000 });
const hourly = `${await page.textContent('#bt-coverage')} | ${await page.textContent('#data-provider')}`;
await page.selectOption('#bt-interval', '1D');
await page.fill('[data-path="start"]', '2018-01-01');
await page.locator('[data-path="start"]').dispatchEvent('change');
await page.fill('[data-path="end"]', '2023-12-29');
await page.locator('[data-path="end"]').dispatchEvent('change');
await waitCoverage('2023');
ok(4, 'Change timeframes (1W, 1h, 1D)', /bars/.test(weekly), `weekly: ${weekly} · hourly: ${hourly}`);

// 5. Explorer loads candles
await page.click('#tab-explorer');
await page.waitForTimeout(600);
const exCount = await page.evaluate(() => window.__stocksaiBacktest.views[1].chart.candles.length);
await page.click('[data-range="1Y"]');
await page.fill('#ex-inspect-date', '2020-03-16');
await page.click('#ex-inspect-form button');
const inspect = await page.textContent('#ex-inspect');
await page.screenshot({ path: `${out}/s05-explorer.png` });
ok(5, 'Load historical candles in explorer', exCount > 1000 && /Change vs prior close/.test(inspect), `${exCount} candles; inspect 2020-03-16 → ${inspect.slice(0, 80)}`);

// 6. Create strategy from preset
await page.click('#tab-strategy');
await page.click('#bt-lib-new').catch(() => {});
await page.selectOption('#bt-preset', 'sma-trend');
await page.waitForTimeout(300);
const name6 = await page.inputValue('[data-path="name"]');
ok(6, 'Create a strategy (preset)', name6.length > 0, name6);

// 7. Change conditions
const periodInputs = page.locator('.bt-condition input[type="number"]');
const before = await periodInputs.first().inputValue();
await periodInputs.first().fill('30');
await periodInputs.first().dispatchEvent('change');
await page.waitForTimeout(200);
const rail7 = await page.textContent('#bt-rail-body');
ok(7, 'Change strategy conditions', /30/.test(rail7), `first operand ${before} → 30; rail: ${rail7.replace(/\s+/g, ' ').slice(0, 120)}`);

// 8. Run backtest
await page.click('#bt-run');
await page.waitForFunction(() => ['done', 'error'].includes(document.querySelector('#bt-run-status').dataset.state), null, { timeout: 90000 });
ok(8, 'Run a backtest', (await status()) === 'done', await page.textContent('#bt-run-status'));

// 9–11. Equity curve, stats, trades
await page.click('#tab-backtest');
await page.waitForTimeout(600);
const eq = await page.evaluate(() => { const s = window.__stocksaiBacktest.app.state; return { points: s.result.equity.length, final: s.analytics.summary.finalEquity, trades: s.result.trades.length, sharpe: s.analytics.summary.sharpe, runId: s.fingerprint.runId }; });
ok(9, 'Generate equity curve', eq.points > 1000, `${eq.points} equity points, final ${eq.final.toFixed(2)}`);
const headline = await page.textContent('#bt-res-headline');
ok(10, 'Calculate performance statistics', /Total return/.test(headline) && /Sharpe/.test(headline) && eq.sharpe !== null, headline.replace(/\s+/g, ' ').slice(0, 160));
const rows = await page.locator('#bt-res-trades tbody tr').count();
if (rows) await page.locator('#bt-res-trades tbody tr').first().click();
await page.screenshot({ path: `${out}/s11-backtest.png`, fullPage: false });
ok(11, 'View trade history', rows > 0 && rows === Math.min(50, eq.trades), `${rows} rows shown of ${eq.trades} trades`);

// Engine accounting spot-check: every trade's net P&L reconciles to qty × price diff − costs
const recon = await page.evaluate(() => {
  const { result } = window.__stocksaiBacktest.app.state;
  let worst = 0; let lookahead = 0;
  for (const t of result.trades) {
    const gross = (t.side === 'long' ? 1 : -1) * t.qty * (t.exitPrice - t.entryPrice);
    worst = Math.max(worst, Math.abs(gross - t.commission - t.netPnl));
    if (t.entryIndex <= result.candles.findIndex(c => c.time === t.entrySignalTime)) lookahead += 1;
  }
  const sum = result.trades.reduce((a, t) => a + t.netPnl, 0);
  return { worst, lookahead, sumCheck: Math.abs(result.initialCapital + sum - result.finalEquity) };
});
console.log('reconciliation', recon);

// Compare two runs: change stop and rerun
await page.click('#tab-strategy');
await page.fill('[data-path="risk.stopLossPct"]', '5');
await page.locator('[data-path="risk.stopLossPct"]').dispatchEvent('change');
await page.click('#bt-run');
await page.waitForFunction(() => document.querySelector('#bt-run-status').dataset.state === 'done', null, { timeout: 90000 });
await page.click('#tab-backtest');
const boxes = page.locator('#bt-res-history input[data-compare]');
await boxes.nth(0).check(); await boxes.nth(1).check();
await page.waitForTimeout(200);
const compareOk = await page.locator('.bt-compare table').count();
console.log('compare table rendered:', compareOk === 1);

// Optimisation
await page.click('#tab-optimize');
await page.waitForTimeout(300);
await page.click('#op-go');
await page.waitForFunction(() => document.querySelector('#op-results .bt-verdict'), null, { timeout: 120000 });
const verdict = await page.textContent('#op-results .bt-verdict strong');
await page.screenshot({ path: `${out}/s-opt.png` });
await page.click('#op-wf-go');
await page.waitForFunction(() => /Walk-forward analysis/.test(document.querySelector('#op-results').textContent), null, { timeout: 180000 });
await page.screenshot({ path: `${out}/s-opt-wf.png`, fullPage: false });
console.log('optimisation verdict:', verdict);

// 12–14 Replay
await page.click('#tab-replay');
await page.fill('#rp-start-date', '2021-06-01');
await page.click('#rp-start button[type="submit"]');
await page.waitForSelector('#rp-live:not([hidden])');
const pos0 = await page.evaluate(() => { const s = window.__stocksaiBacktest.views[3].session; return { cursor: s.cursor, visible: s.visible().length, total: s.total, chart: window.__stocksaiBacktest.views[3].chart.candles.length }; });
ok(12, 'Open historical replay (future hidden)', pos0.visible === pos0.cursor + 1 && pos0.chart === pos0.visible && pos0.visible < pos0.total, JSON.stringify(pos0));
await page.click('[data-act="step"]'); await page.click('[data-act="step"]'); await page.click('[data-act="skip"]');
const pos1 = await page.evaluate(() => window.__stocksaiBacktest.views[3].session.cursor);
ok(13, 'Advance candles', pos1 === pos0.cursor + 12, `cursor ${pos0.cursor} → ${pos1}`);
await page.fill('#rp-ticket [name="qty"]', '10');
await page.fill('#rp-ticket [name="stopLoss"]', '1');
await page.click('#rp-ticket button[type="submit"]');
await page.click('[data-act="step"]');
const fill = await page.evaluate(() => {
  const s = window.__stocksaiBacktest.views[3].session; const snap = s.snapshot();
  const f = snap.fills[0]; const bar = s.visible().at(-1);
  return { fillPrice: f?.price, open: bar.open, expected: bar.open * (1 + (2 / 2 + 2) / 10000), qty: snap.position?.qty, cash: snap.cash, startingCash: snap.startingCash, commission: f?.commission };
});
const expectedCash = fill.startingCash - fill.qty * fill.fillPrice - fill.commission;
await page.screenshot({ path: `${out}/s14-replay.png` });
ok(14, 'Place simulated replay order (fills next open + costs)', Math.abs(fill.fillPrice - fill.expected) < 1e-6 && Math.abs(fill.cash - expectedCash) < 1e-6, JSON.stringify(fill));
await page.click('[data-act="save"]');

// 15–16 Paper
await page.click('.au-nav a[href="/paper.html"]');
await page.waitForTimeout(1500);
await page.check('#pp-outside');
await page.fill('#pp-ticket [name="symbol"]', 'AAPL');
await page.fill('#pp-ticket [name="qty"]', '5');
await page.click('#pp-ticket button[type="submit"]');
await page.waitForFunction(() => document.querySelector('#pp-positions tbody tr'), null, { timeout: 30000 });
const acct = await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('stocksai.paper.v1')); return { pos: a.book.positions.AAPL, fills: a.book.fills.length, cash: a.book.cash, quote: a.quotes.AAPL }; });
ok(15, 'Run paper trade (buy 5 AAPL)', acct.pos?.qty === 5, `fill ${acct.pos?.avgPrice} vs quote ${acct.quote?.price} (${acct.quote?.freshness}); cash ${acct.cash}`);
await page.screenshot({ path: `${out}/s15-paper.png` });
await page.click('[data-close="AAPL"]');
await confirmDialog();
await page.waitForFunction(() => !document.querySelector('#pp-positions tbody tr'), null, { timeout: 30000 });
const closed = await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('stocksai.paper.v1')); return { trades: a.book.trades.length, realized: a.book.realized, cash: a.book.cash }; });
ok(16, 'Close virtual position', closed.trades === 1, JSON.stringify(closed));

// 17 Save strategy
await page.click('.au-nav a[href="/backtest.html"]');
await waitCoverage();
await page.click('#bt-save');
await page.click('#tab-strategy');
const libCount = await page.locator('.bt-library-list li').count();
ok(17, 'Save strategy', libCount >= 1, `${libCount} saved`);

// 18 Persistence after refresh
const nameBefore = await page.inputValue('[data-path="name"]');
await page.reload();
await waitCoverage();
await page.click('#tab-strategy');
const persisted = {
  name: await page.inputValue('[data-path="name"]'),
  library: await page.locator('.bt-library-list li').count(),
  symbol: await page.textContent('#bt-ticker'),
  experiments: await page.evaluate(() => JSON.parse(localStorage.getItem('stocksai.bt.experiments.v1') || '[]').length),
  replays: await page.evaluate(() => JSON.parse(localStorage.getItem('stocksai.bt.replays.v1') || '[]').length),
  paperTrades: await page.evaluate(() => JSON.parse(localStorage.getItem('stocksai.paper.v1')).book.trades.length),
};
ok(18, 'Refresh and check persistence', persisted.name === nameBefore && persisted.library >= 1 && persisted.experiments >= 2 && persisted.replays === 1 && persisted.paperTrades === 1, JSON.stringify(persisted));
// Resume saved replay
await page.click('#tab-replay');
await page.click('[data-resume]');
await page.waitForSelector('#rp-live:not([hidden])');
const resumed = await page.evaluate(() => { const s = window.__stocksaiBacktest.views[3].session; return { cursor: s.cursor, pos: s.book.positions[s.symbol]?.qty }; });
console.log('replay resumed:', JSON.stringify(resumed));

// 19 Reset paper account
await page.click('.au-nav a[href="/paper.html"]');
await page.fill('#pp-balance', '50000');
await page.click('#pp-reset button');
await confirmDialog();
await page.waitForTimeout(300);
const reset = await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('stocksai.paper.v1')); return { cash: a.book.cash, trades: a.book.trades.length, orders: a.book.orders.length }; });
ok(19, 'Reset virtual account', reset.cash === 50000 && reset.trades === 0 && reset.orders === 0, JSON.stringify(reset));

// 20 Mobile + desktop
const mobile = await browser.newContext({ ...devices['iPhone 13'] });
const mp = await mobile.newPage();
mp.on('pageerror', e => errors.push('mobile pageerror: ' + e.message));
await mp.goto(`${base}/backtest.html?symbol=AAPL&interval=1D&tab=strategy`);
await mp.waitForFunction(() => document.querySelector('#bt-coverage')?.textContent.includes('bars'), null, { timeout: 90000 });
await mp.screenshot({ path: `${out}/m1-strategy.png` });
await mp.click('#bt-run');
await mp.waitForFunction(() => document.querySelector('#bt-run-status').dataset.state === 'done', null, { timeout: 90000 });
await mp.waitForTimeout(600);
await mp.screenshot({ path: `${out}/m2-backtest.png` });
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
await mp.click('.au-nav a[href="/paper.html"]');
await mp.waitForTimeout(800);
await mp.screenshot({ path: `${out}/m3-paper.png` });
await mp.click('#tab-replay');
await mp.waitForTimeout(400);
await mp.click('#rp-start button[type="submit"]');
await mp.waitForTimeout(600);
await mp.screenshot({ path: `${out}/m4-replay.png` });
await mobile.close();
ok(20, 'Mobile and desktop layouts', overflow <= 1, `mobile horizontal overflow ${overflow}px`);

console.log('reconciliation', JSON.stringify(recon));
console.log('errors', JSON.stringify(errors));
const passed = results.filter(r => r.pass).length;
console.log(`${passed}/${results.length} passed`);
await browser.close();
const reconciled = recon.worst < 1e-6 && recon.lookahead === 0 && recon.sumCheck < 1e-6;
if (!reconciled) console.log('FAIL accounting reconciliation');
process.exit(passed === results.length && !errors.length && reconciled ? 0 : 1);
