import puppeteer from 'puppeteer-core';

const outDir = 'C:/Users/mruha/AppData/Local/Temp/opencode';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const consoleErrors = [];
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', error => consoleErrors.push(`PAGEERROR: ${error}`));

await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:4173/terminal.html?symbol=AAPL&interval=15m', { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise(resolve => setTimeout(resolve, 4500));

const audit = await page.evaluate(() => {
  const rect = selector => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), hidden: element.hidden };
  };
  return {
    viewport: { w: innerWidth, h: innerHeight },
    canvas: rect('#price-chart'),
    watchlist: rect('#watchlist-panel'),
    aiPanel: rect('#ai-analysis'),
    quoteHeader: rect('.quote-header'),
    replayBar: rect('.replay-bar'),
    chartStage: rect('#chart-stage'),
    toolbar: rect('.chart-toolbar'),
    statusBar: rect('.workspace-status'),
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  };
});
await page.screenshot({ path: `${outDir}/phone-terminal-before.png` });
console.log(JSON.stringify(audit, null, 2));
await browser.close();

