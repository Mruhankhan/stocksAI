import { mountGridResizing } from '#components/grid-panel-resize.js';
// Maritime research workspace.
//
// Data honesty contract:
// - AISstream and Fintraffic regional reports are kept separate.
// - A "Demo fleet (simulated)" toggle OFF by default renders clearly-badged
//   synthetic vessels for layout testing. It is never mixed with live data.
// - Market intelligence quotes come from the existing provider chain and are
//   DELAYED; port reference coordinates are public static facts.
import '#app/shell/shell.css';
import '#styles/tokens.css';
import '#styles/base.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/geist';
import '@fontsource-variable/jetbrains-mono';
import { mountShell } from '#app/shell/shell.js';
import './maritime.css';
import { brandMark, icon } from '#components/icons.js';
import { fetchSummary } from '#services/market-data.js';
import { buildTrack, haversineNm, positionFreshness, trackDistanceNm, vesselCategory } from './geo.js';
import { PORTS, MARKET_INTEL, AIS_PROVIDER_INFO } from './reference.js';
import { mountSeaMap } from './sea-map.js';

const $ = selector => document.querySelector(selector);
const portNames = PORTS.map(port => port.name).join(', ');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const nm = value => Number.isFinite(value) ? `${compact.format(value)} NM` : '—';

const app = document.querySelector('#app');
app.innerHTML = `
  <div class="terminal-app workspace-app">
    <header class="app-bar">
      <a class="brand" href="/" aria-label="StocksAI home">${brandMark()}<span>stocks<span>AI</span></span></a>
      <span class="workspace-title">Maritime research</span>
      <nav class="workspace-nav" aria-label="Workspaces">
        <a href="/terminal.html">Terminal</a>
        <a href="/portfolio.html">Portfolio</a>
        <a href="/maritime.html" class="active" aria-current="page">Maritime</a>
      </nav>
    </header>
    <main class="marine-desk" aria-label="Maritime research">
      <section class="marine-panel marine-map">
        <header class="marine-head">
          <h1>${icon('globe', 18)}Maritime research</h1>
          <label class="marine-toggle" title="Renders synthetic vessels for layout testing only">
            <input id="demo-toggle" data-tour="demo-toggle" type="checkbox" autocomplete="off">
            <span>Demo fleet (simulated)</span>
          </label>
        </header>
        <div id="map-banner" role="status" hidden>Simulated vessels for layout testing only. AIS traffic is hidden.</div>
        <div class="sea-jumps" aria-label="Maritime regions"></div>
        <div class="marine-plot">
          <div id="world-map" data-tour="world-map" aria-label="World map with vessel positions and major ports"
            aria-describedby="map-note map-description ais-count ais-freshness"></div>
          <aside id="sea-inspector" hidden></aside>
          <span class="visually-hidden" id="map-description">Reference ports and chokepoints include ${portNames}.</span>
          <div id="vessel-card" class="vessel-card" hidden></div>
        </div>
        <div class="marine-key">
          <span class="key-port">Port</span>
          <span class="key-channel">Chokepoint</span>
          <span id="map-note" data-tour="map-note">Published routes · 2024 volumes · Not for navigation</span>
        </div>
        <footer class="marine-status">
          <span id="ais-count">Checking vessel reports...</span>
          <span id="ais-freshness"></span>
          <span id="ais-refresh"></span>
        </footer>
      </section>

      <aside class="marine-side" aria-label="Coverage and activity">
        <section class="marine-panel">
          <header class="marine-head"><h2>AIS capability</h2><span id="ais-state" role="status">Checking AIS provider…</span></header>
          <div class="marine-provider"><span id="ais-provider"></span><span id="ais-mode"></span></div>
          <dl id="ais-capabilities"></dl>
          <div class="marine-note"><p id="ais-message">Checking AIS provider capability…</p><p id="ais-setup-note"></p>
            <p id="ais-credit" hidden>Filtered reports · <a href="https://www.digitraffic.fi/en/marine-traffic/">Fintraffic / Digitraffic</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></p>
            <button id="ais-retry" hidden>Retry</button></div>
        </section>
        <section class="marine-panel">
          <header class="marine-head"><h2>Port activity</h2><span>Within 60 NM</span></header>
          <div id="port-activity"><p class="marine-note">Counts require real AIS positions.</p></div>
        </section>
      </aside>

      <section class="marine-panel marine-intel">
        <header class="marine-head">
          <h2>Maritime market intelligence</h2>
          <span id="intel-updated">Loading quotes…</span>
        </header>
        <div id="market-intel"></div>
      </section>
    </main>
  </div>
`;

mountShell({ workspace: 'maritime' });

const canvas = $('#world-map');
const sea=mountSeaMap(canvas,selectVessel);
let vessels = [];
let demoMode = false;
let selectedMmsi = null;

function renderMap(){
  sea.update(demoMode?demoFleet():vessels,demoMode,selectedMmsi);
}

// ------------------------------------------------------------------ demo fleet
let demoFleetCache = null;
function demoFleet() {
  if (demoFleetCache) return demoFleetCache;
  // Deterministic synthetic routes for layout testing ONLY. Clearly labeled.
  const routes = [
    { mmsi: '1000001', name: 'DEMO TANKER ONE', category: 'tanker', from: [-70.0, 40.5], to: [-6.0, 49.0] },
    { mmsi: '1000002', name: 'DEMO BULK TWO', category: 'cargo', from: [103.8, 1.2], to: [121.5, 31.2] },
    { mmsi: '1000003', name: 'DEMO LNG THREE', category: 'tanker', from: [56.3, 26.5], to: [51.9, 4.5] },
    { mmsi: '1000004', name: 'DEMO CONTAINER FOUR', category: 'cargo', from: [-118.2, 33.7], to: [-74.0, 40.6] },
  ];
  const now = Date.now() / 1000;
  demoFleetCache = routes.map((route, routeIndex) => {
    const positions = [];
    for (let step = 0; step <= 40; step += 1) {
      const t = step / 40;
      positions.push({
        timestamp: now - (40 - step) * 3600,
        latitude: route.from[1] + (route.to[1] - route.from[1]) * t + Math.sin(t * 6 + routeIndex) * 0.6,
        longitude: route.from[0] + (route.to[0] - route.from[0]) * t,
        sog: 12 + Math.sin(t * 4 + routeIndex) * 2,
        cog: Math.atan2(route.to[0] - route.from[0], route.to[1] - route.from[1]) * 180 / Math.PI + 90,
        heading: null,
      });
    }
    return { mmsi: route.mmsi, static: { name: route.name, category: route.category, destination: 'DEMO' }, positions };
  });
  return demoFleetCache;
}

// ------------------------------------------------------------------ AIS data
function vesselLabel(vessel) {
  return vessel.static?.name || `MMSI ${vessel.mmsi}`;
}

let feedStatus = {};
let snapshot = null;

function renderAisStatus() {
  const { configured, capabilities = {}, unavailable } = feedStatus;
  const connection = snapshot?.connection || feedStatus.cache?.connection;
  const connected = connection === 'live' && !unavailable;
  const regional = snapshot?.mode === 'regional';
  $('#ais-credit').hidden = !regional;
  $('#ais-retry').hidden = !(unavailable || snapshot?.failed);
  $('#ais-provider').textContent = regional ? 'Fintraffic' : unavailable ? 'AIS' : AIS_PROVIDER_INFO.provider;
  $('#ais-state').textContent = demoMode ? 'Simulated' : regional ? 'Finland only' :
    connected ? 'AIS connected' : unavailable ? 'Offline' : 'Connecting';
  $('#ais-state').classList.toggle('connected', connected && !demoMode);
  $('#ais-mode').textContent = regional ? snapshot.failed ? 'Cached' : 'Regional AIS' : connection || '';
  $('#ais-message').textContent = unavailable ? 'Could not retrieve vessel reports. Retrying automatically.' :
    regional ? 'Finnish waterways only. Select Finland AIS to inspect reports. Tracks build from recent observations.' :
    'Positions reset when the backend restarts.';
  $('#ais-setup-note').textContent = !configured && !unavailable ?
    'For broader coverage, set AISSTREAM_API_KEY in the project root .env and restart the backend.' : '';
  const available = enabled => enabled ? 'Available' : 'Unavailable';
  const rows = demoMode ? [] : regional ? [
    ['Reporting vessels',vessels.length],
    ['Named vessels',vessels.filter(v=>v.static?.name).length],
    ['Multi-fix tracks',vessels.filter(v=>v.positions.length>1).length]
  ] : unavailable ? [] : [
    ['Live positions', connected ? available(capabilities.livePositions) : 'Unavailable'],
    ['Vessel identity (static)', available(capabilities.staticData || capabilities.vesselStaticData)],
    ['Position history', (capabilities.history || capabilities.positionHistory) && snapshot ? 'Session cache' : 'Unavailable'],
    ['Port activity', !demoMode && vessels.length ? 'From AIS positions' : 'Unavailable'],
    ['Historical tracks', 'Unavailable'],
  ];
  $('#ais-capabilities').innerHTML = rows.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`
  ).join('');

  const freshness = vessels.length ? positionFreshness(vessels[0].latest.timestamp) : null;
  const messages = snapshot?.messagesReceived;
  $('#ais-count').textContent = demoMode
    ? `${demoFleet().length} simulated vessels`
    : vessels.length
      ? `${vessels.length} vessel${vessels.length === 1 ? '' : 's'} in cache${messages ? `, ${messages} AIS messages` : ''}`
      : regional ? 'No regional fixes in the last hour.' : unavailable ? 'Reference map' : 'Waiting for position reports...';
  $('#ais-freshness').textContent = !demoMode && freshness
    ? `Newest fix ${Math.round(freshness.ageSeconds / 60)} min ago (${freshness.label})`
    : '';
}

function renderVesselCard(vessel) {
  const card = $('#vessel-card');
  if (!vessel) { card.hidden = true; return; }
  const track = buildTrack(vessel.positions || []);
  const latest = track.at(-1) || vessel.latest;
  const freshness = positionFreshness(latest.timestamp);
  const category = vessel.static?.category || vesselCategory(vessel.static?.shipType);
  card.innerHTML = `
    <header><strong></strong><button type="button" id="vessel-card-close" aria-label="Close vessel details">×</button></header>
    <dl>
      <div><dt>MMSI</dt><dd data-mmsi></dd></div>
      <div><dt>Category</dt><dd data-category></dd></div>
      <div><dt>Speed</dt><dd>${latest.sog == null ? '—' : `${Number(latest.sog).toFixed(1)} kn`}</dd></div>
      <div><dt>Course</dt><dd>${latest.cog == null ? '—' : `${Number(latest.cog).toFixed(0)}°`}</dd></div>
      <div><dt>Last fix</dt><dd>${new Date(latest.timestamp * 1000).toLocaleString()} (${freshness.label})</dd></div>
      <div><dt>Track</dt><dd>${track.length} fixes, ${nm(trackDistanceNm(track))}</dd></div>
      <div><dt>Destination</dt><dd data-destination></dd></div>
    </dl>
    <p class="marine-note">AIS session history resets when the backend restarts.</p>`;
  card.querySelector('strong').textContent = vesselLabel(vessel);
  card.querySelector('[data-mmsi]').textContent = vessel.mmsi;
  card.querySelector('[data-category]').textContent = category;
  card.querySelector('[data-destination]').textContent = vessel.static?.destination || '—';
  card.hidden = false;
  $('#vessel-card-close').addEventListener('click', () => {
    selectedMmsi = null;
    renderVesselCard(null);
    renderMap();
    canvas.focus({ preventScroll: true });
  });
}

function selectVessel(vessel) {
  if(vessel) sea.hide();
  selectedMmsi = vessel?.mmsi ?? null;
  renderVesselCard(vessel);
  renderMap();
}

canvas.addEventListener('keydown', event => {
  if (demoMode || !vessels.length) return;
  if (event.key === 'Escape') return selectVessel(null);
  if (!['ArrowLeft', 'ArrowRight', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Enter' && selectedMmsi) return $('#vessel-card-close').focus();
  const index = vessels.findIndex(vessel => vessel.mmsi === selectedMmsi);
  const next = event.key === 'ArrowLeft' ? Math.max(0, index) - 1 : index + 1;
  selectVessel(vessels[(next + vessels.length) % vessels.length]);
});

function renderPortActivity() {
  const holder = $('#port-activity');
  holder.closest('section').hidden = !demoMode && !vessels.length;
  if (demoMode || !vessels.length) {
    holder.replaceChildren();
    if(demoMode) holder.textContent='Demo vessels are excluded from port counts.';
    return;
  }
  const rows = PORTS.filter(port => port.locode).map(port => {
    const nearby = vessels.filter(vessel => {
      return haversineNm(port, vessel.latest) <= 60;
    });
    return { port, count: nearby.length };
  }).filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  holder.innerHTML = rows.length
    ? `<table><thead><tr><th>Port</th><th>LOCODE</th><th>Vessels</th></tr></thead><tbody>
      ${rows.map(row => `<tr><th scope="row">${row.port.name}</th><td>${row.port.locode}</td><td>${row.count}</td></tr>`).join('')}
    </tbody></table>
    <p class="marine-note">Counts use the latest fix per vessel in the session cache. Historical port calls are unavailable.</p>`
    : '<p class="marine-note">No cached vessels within 60 NM of a reference port.</p>';
}

// ------------------------------------------------------------------ market intel
async function refreshIntel() {
  const holder = $('#market-intel');
  const groups = [
    ['Energy futures', MARKET_INTEL.energy],
    ['Tanker equities', MARKET_INTEL.tankerEquities],
    ['Dry bulk & containers', MARKET_INTEL.dryBulkAndContainers],
  ];
  holder.innerHTML = groups.map(([label, symbols]) => `
    <section data-group="${label}">
      <h3>${label}</h3>
      ${symbols.map(item => `<div class="intel-row">
        <span class="intel-symbol">${item.symbol}</span><span class="intel-label">${item.label}</span>
        <strong>—</strong><span class="marine-change">—</span><small>Loading…</small>
      </div>`).join('')}
    </section>`).join('');

  let updated = 0;
  const sources = new Set();
  const items = groups.flatMap(([, symbols]) => symbols);
  const rows = holder.querySelectorAll('.intel-row');
  // Keep display order stable and limit concurrent requests to the provider chain.
  const pending = items.entries();
  async function loadRows() {
    for (const [index, item] of pending) {
      const row = rows[index];
      const state = row.querySelector('small');
      try {
        const { summary, meta } = await fetchSummary(item.symbol, AbortSignal.timeout(20000));
        const price = summary.current_price ?? summary.regular_market_price;
        const previous = summary.previous_close ?? summary.regular_market_previous_close;
        if (!Number.isFinite(price)) throw new Error('No price');
        row.querySelector('strong').textContent = `${summary.currency && summary.currency !== 'USD' ? summary.currency + ' ' : '$'}${price.toFixed(2)}`;
        if (Number.isFinite(previous) && previous !== 0) {
          const change = (price - previous) / previous * 100;
          const field = row.querySelector('.marine-change');
          field.textContent = `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
          if (change) field.classList.add(change > 0 ? 'positive' : 'negative');
        }
        state.textContent = meta.stale || meta.freshness === 'stale' ? 'Stale'
          : meta.cached ? 'Cached' : meta.realtime && meta.delayed === false ? 'Live' : 'Delayed';
        row.title = [summary.display_name || item.symbol, meta.provider, summary.regular_market_time].filter(Boolean).join(', ');
        if (meta.provider) sources.add(meta.provider);
        updated += 1;
      } catch {
        state.textContent = 'Unavailable';
      }
    }
  }
  await Promise.all([loadRows(), loadRows(), loadRows()]);
  $('#intel-updated').textContent = updated
    ? [`${updated} of ${items.length} quotes`, ...sources].join(', ')
    : 'Quotes unavailable';
}

// ------------------------------------------------------------------ AIS refresh
let refreshTimer;
let feedRequest;
function renderFeed() {
  canvas.tabIndex=0;
  if (selectedMmsi) {
    const selected = vessels.find(vessel => vessel.mmsi === selectedMmsi);
    const focused = document.activeElement.id === 'vessel-card-close';
    if (!selected) selectedMmsi = null;
    renderVesselCard(selected);
    if (focused && selected) $('#vessel-card-close').focus({ preventScroll: true });
  }
  renderAisStatus();
  renderPortActivity();
  renderMap();
}

async function refreshAis() {
  clearTimeout(refreshTimer);
  feedRequest?.abort();
  feedRequest = new AbortController();
  const signal = AbortSignal.any([feedRequest.signal, AbortSignal.timeout(20000)]);
  async function load(path) {
    const response = await fetch(path, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('AIS unavailable');
    return response.json();
  }
  try {
    const status = await load('/api/ais/status');
    const data = await load(status.configured ? '/api/ais/positions' : '/api/ais/regional');
    vessels = (data?.positions || []).map(vessel => {
      const positions = buildTrack(vessel.positions);
      return { ...vessel, positions, latest: positions.at(-1) };
    }).filter(vessel => vessel.latest).sort((a, b) => b.latest.timestamp - a.latest.timestamp);
    feedStatus = status;
    snapshot = data;
    $('#ais-refresh').textContent = `Checked ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    if (error.name === 'AbortError') return;
    feedStatus = { unavailable: true };
    snapshot = null;
    vessels = [];
    $('#ais-refresh').textContent = 'Check failed';
  }
  renderFeed();
  refreshTimer = setTimeout(refreshAis, snapshot?.mode === 'regional' ? 60000 : 30000);
}
$('#ais-retry').addEventListener('click',refreshAis);

$('#demo-toggle').addEventListener('change', event => {
  demoMode = event.target.checked;
  $('#map-banner').hidden = !demoMode;
  selectedMmsi = null;
  renderVesselCard(null);
  renderFeed();
});

const mapResize = new ResizeObserver(renderMap);
function startFeed() {
  mapResize.observe(canvas);
  refreshAis();
}
window.addEventListener('pagehide', () => {
  mapResize.disconnect();
  clearTimeout(refreshTimer);
  feedRequest?.abort();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) startFeed();
});
startFeed();
document.fonts.ready.then(renderMap);
refreshIntel();
const priceTimer=setInterval(()=>{if(!document.hidden) refreshIntel();},300000);
window.addEventListener('pagehide',()=>clearInterval(priceTimer),{once:true});


mountGridResizing(document.querySelector('.marine-desk'));
