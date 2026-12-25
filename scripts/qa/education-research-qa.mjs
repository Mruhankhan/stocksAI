import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
});
const errors = [], results = [];
const url = process.env.STOCKSAI_URL || 'http://127.0.0.1:4173/backtest.html';
try {
  const setup = await browser.newPage();
  await setup.goto(url, { waitUntil: 'domcontentloaded' });
  const tours = await setup.evaluate(async () => {
    const { tours } = await import('/frontend/tutorial/tours.js');
    return tours.filter(t => t.id.startsWith('research-')).map(t => ({
      id: t.id, steps: t.steps.map(s => ({ target: s.target }))
    }));
  });
  await setup.close();
  const selected = process.env.TOUR_IDS?.split(',');
  const chosen = selected ? tours.filter(t => selected.includes(t.id)) : tours;
  async function runTour(tour) {
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(tour.id + ': ' + error.message));
    await page.setViewport({ width: 1440, height: 900 });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.evaluate(id => {
        localStorage.setItem('stocksai.tutorial.v1', JSON.stringify({ onboarded: true, completed: [], positions: {} }));
        sessionStorage.setItem('stocksai.tutorial.active', JSON.stringify({ id, index: 0 }));
      }, tour.id);
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (let index = 0; index < tour.steps.length; index++) {
        await page.waitForFunction(n => {
          const text = document.querySelector('.stocks-tour-popover, .tour-fallback')?.innerText || '';
          return text.includes(n + ' of ');
        }, { timeout: 35000 }, index + 1);
        await new Promise(resolve => setTimeout(resolve, 180));
        const state = await page.evaluate(target => {
          const pop = document.querySelector('.stocks-tour-popover');
          const fallback = document.querySelector('.tour-fallback');
          const active = document.querySelector('.driver-active-element');
          const el = document.querySelector(target);
          const rect = active?.getBoundingClientRect();
          return {
            spotlight: Boolean(pop && active && active === el),
            fallback: Boolean(fallback),
            onScreen: Boolean(rect && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth),
            nextDisabled: (pop || fallback)?.querySelector('[data-tour-next], [data-next]')?.disabled
          };
        }, tour.steps[index].target);
        results.push({ tour: tour.id, step: index + 1, target: tour.steps[index].target, ...state });
        if (state.nextDisabled) throw new Error('Action requires manual exercise at ' + index);
        await page.evaluate(() => document.querySelector('[data-tour-next], .tour-fallback [data-next]').click());
      }
      await page.waitForFunction(() => !document.querySelector('.stocks-tour-popover, .tour-fallback'));
    } catch (error) {
      errors.push(tour.id + ': ' + error.message);
    } finally {
      await page.close();
    }
  }
  for (let i = 0; i < chosen.length; i += 4) await Promise.all(chosen.slice(i, i + 4).map(runTour));
  console.log(JSON.stringify({ results, errors }, null, 2));
} finally {
  await browser.close();
}
