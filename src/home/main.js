import '../../styles/home.css';
import { renderHome } from './page.js';
import { MarketChart } from '../charts/MarketChart.js';
import { createIllustrativeCandles, fetchMarketChart } from '../charts/data.js';
import { technicalSnapshot } from '../charts/math.js';

const app = document.querySelector('#app');
app.innerHTML = renderHome();
const lab = { symbol: 'NVDA', interval: '15m', candles: [], live: false };
const chart = new MarketChart(document.querySelector('#lab-chart'), document.querySelector('#lab-tooltip'));
const companies = { NVDA: 'NVIDIA Corporation', MU: 'Micron Technology', AMD: 'Advanced Micro Devices', ALAB: 'Astera Labs', MRVL: 'Marvell Technology', TSLA: 'Tesla, Inc.' };
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
let labRequest;
let storyChart;

function updateLab() {
  const last = lab.candles.at(-1);
  const first = lab.candles[0];
  const snapshot = technicalSnapshot(lab.candles);
  document.querySelector('#lab-symbol').textContent = lab.symbol;
  document.querySelector('#lab-company').textContent = companies[lab.symbol];
  document.querySelector('#lab-price').textContent = last ? currency.format(last.close) : '—';
  const change = last && first ? (last.close - first.open) / first.open * 100 : 0;
  document.querySelector('#lab-change').textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}% over displayed candles`;
  document.querySelector('#lab-change').className = change >= 0 ? 'positive' : 'negative';
  document.querySelector('#lab-data-label').textContent = lab.live ? 'Latest Yahoo Finance data' : 'Illustrative market data';
  document.querySelector('#lab-terminal-link').href = `/terminal.html?symbol=${lab.symbol}&interval=${lab.interval}`;
  document.querySelector('#lab-analysis-note').textContent = lab.live ? 'Rule-based analysis of latest provider data, not a live AI response.' : 'Rule-based analysis of illustrative data, not a live AI response.';
  if (!snapshot) return;
  document.querySelector('#lab-trend-title').textContent = snapshot.trend;
  const rows = [
    ['Market structure', snapshot.structure],
    ['Momentum', `EMA 9 ${snapshot.ema9 > snapshot.ema21 ? 'above' : 'below'} EMA 21`],
    ['Volume', snapshot.volumeRatio === null ? 'Volume comparison unavailable' : `${snapshot.volumeRatio.toFixed(2)}× recent average`],
    ['Recent range', `${currency.format(snapshot.low)} to ${currency.format(snapshot.high)}`],
    ['VWAP', snapshot.vwapPosition],
  ];
  const list = document.querySelector('#lab-analysis-list');
  list.replaceChildren(...rows.map(([label, value]) => {
    const group = document.createElement('div');
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    group.append(term, detail);
    return group;
  }));
}

async function loadLab({ live = lab.live } = {}) {
  labRequest?.abort();
  labRequest = new AbortController();
  document.querySelector('#lab-data-label').textContent = 'Loading market data…';
  try {
    lab.candles = live ? await fetchMarketChart(lab.symbol, lab.interval, labRequest.signal) : createIllustrativeCandles(lab.symbol, lab.interval);
    lab.live = live;
  } catch (error) {
    if (error.name === 'AbortError') return;
    lab.candles = createIllustrativeCandles(lab.symbol, lab.interval);
    lab.live = false;
  }
  chart.setData(lab.candles);
  updateLab();
}

document.querySelectorAll('[data-lab-symbol]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-lab-symbol]').forEach(item => item.classList.toggle('active', item === button));
  lab.symbol = button.dataset.labSymbol;
  loadLab();
}));
document.querySelectorAll('[data-lab-interval]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-lab-interval]').forEach(item => item.classList.toggle('active', item === button));
  lab.interval = button.dataset.labInterval;
  loadLab();
}));
document.querySelectorAll('[data-lab-indicator]').forEach(button => button.addEventListener('click', () => {
  const name = button.dataset.labIndicator;
  chart.toggleIndicator(name);
  button.classList.toggle('active', chart.indicators[name]);
  button.setAttribute('aria-pressed', String(chart.indicators[name]));
}));
document.querySelector('#lab-data-mode').addEventListener('click', () => loadLab({ live: !lab.live }));
document.querySelector('#nav-menu').addEventListener('click', event => {
  const open = document.querySelector('.home-nav').classList.toggle('nav-open');
  event.currentTarget.setAttribute('aria-expanded', String(open));
});

storyChart = new MarketChart(document.querySelector('#story-chart'));
storyChart.setData(createIllustrativeCandles('STOCKSAI', '1h', 120));
loadLab();

const sceneToggle = document.querySelector('#scene-toggle');
let scene;
import('../scene/MarketScene.js').then(({ MarketScene }) => {
  scene = new MarketScene(document.querySelector('#market-scene'), {
    onStateChange: paused => {
      sceneToggle.innerHTML = `${paused ? 'Play' : 'Pause'}`;
      sceneToggle.setAttribute('aria-label', `${paused ? 'Play' : 'Pause'} market visualization`);
    },
    onError: () => {
      document.querySelector('#scene-fallback').hidden = false;
      sceneToggle.hidden = true;
    },
  });
}).catch(() => {
  document.querySelector('#scene-fallback').hidden = false;
  sceneToggle.hidden = true;
});
sceneToggle.addEventListener('click', () => scene?.togglePause());
