// End-to-end failure -> recovery QA against the production build (run npm run build first).
//   backend 4187 with STOCKSAI_OFFLINE=1  -> terminal must show error + retry, never fake candles
//   backend 4187 healthy again            -> clicking "Try again" restores real candles
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {once} from 'node:events';
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const CHROME = process.env.PLAYWRIGHT_CHROMIUM || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitHealthy(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return false;
}

function startBackend(offline) {
  const child = spawn(process.env.PYTHON || 'python', ['-m', 'uvicorn', 'backend.server:app', '--host', '127.0.0.1', '--port', '4187'], {
    windowsHide: true,
    cwd: process.cwd(),
    env: { ...process.env, PORT: '4187', STOCKSAI_OFFLINE: offline ? '1' : '0' },
    stdio: 'ignore',
    shell: false,
  });
  return child;
}

async function probe(page, label) {
  await page.waitForFunction(expected=>document.querySelector('#chart-error')?.hidden === expected &&
    (expected ? /\d/.test(document.querySelector('#quote-price')?.textContent || '') : true),{},label==='recovered');
  const state = await page.evaluate(() => ({
    errorShown: !document.querySelector('#chart-error')?.hidden,
    errorText: (document.querySelector('#chart-error-message')?.textContent || '').slice(0, 220),
    status: (document.querySelector('#status')?.textContent || '').slice(0, 160),
    badge: document.querySelector('#data-provider')?.textContent || '',
    headerPrice: document.querySelector('#quote-price')?.textContent || '',
    candleCount: document.querySelector('#data-window')?.textContent?.includes('O ') ? 'crosshair' : 'n/a',
    canvasPainted: (() => {
      const canvas = document.querySelector('#price-chart');
      if (!canvas) return false;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) painted += 1;
      return painted > 5000;
    })(),
  }));
  await page.screenshot({ path: `captures/market-qa/recovery-${label}.png` });
  return state;
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exit=once(child, 'exit');
  child.kill();
  await exit;
}

async function main() {
  await mkdir('captures/market-qa', {recursive:true});
  const origin='http://127.0.0.1:4187';
  let backend, browser;
  async function start(offline) {
    backend=startBackend(offline);
    assert.ok(await waitHealthy(origin+'/api/health') && backend.exitCode===null,'Backend failed to start');
  }
  try {
    await start(true);
    browser=await puppeteer.launch({executablePath:CHROME,headless:true});
    const page=await browser.newPage();
    await page.setViewport({width:1600,height:950});
    await page.goto(origin+'/terminal.html?symbol=AAPL&interval=1m',{waitUntil:'domcontentloaded'});
    const offline=await probe(page,'offline');
    assert.ok(offline.errorShown && !/\d/.test(offline.headerPrice));
    await page.click('.island-toggle');
    if(!await page.$eval('[data-panel-id=news]',node=>!node.hidden)) await page.click('.island-page');
    await page.click('[data-panel-id=news]');
    await page.waitForSelector('.au-news-drawer [data-status="unavailable"]');
    assert.equal(await page.$('.au-news-drawer .inst-news'),null);
    await page.click('[aria-label="Close news panel"]');
    await stop(backend);
    await start(false);
    await page.click('#retry-chart');
    const recovered=await probe(page,'recovered');
    assert.ok(!recovered.errorShown && recovered.canvasPainted);
    await page.click('.island-toggle');
    if(!await page.$eval('[data-panel-id=news]',node=>!node.hidden)) await page.click('.island-page');
    await page.click('[data-panel-id=news]');
    await page.click('.au-news-drawer [aria-label="Refresh news"]');
    await page.waitForSelector('.au-news-drawer .inst-news a[href^="https://"]');
    console.log('PASS production chart and News recovered without reloading the page');
  } finally {
    await browser?.close();
    await stop(backend);
  }
}

main().catch(error => { console.error('QA failed:', error); process.exitCode=1; });
