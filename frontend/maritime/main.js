import { mountGridResizing } from '#components/grid-panel-resize.js';
// Maritime research workspace.
//
// Data honesty contract:
// - Live vessel positions come ONLY from the backend AIS cache fed by
//   aisstream.io (AISSTREAM_API_KEY). Without a key the page says exactly
//   that and the map stays empty of traffic — no synthetic vessels.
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
import { createProjection, buildTrack, haversineNm, positionFreshness, trackDistanceNm, vesselCategory } from './geo.js';
import { PORTS, MARKET_INTEL, AIS_PROVIDER_INFO } from './reference.js';
import { LAND_RINGS } from './land.js';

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
        <div class="marine-plot">
          <canvas id="world-map" data-tour="world-map" aria-label="World map with vessel positions and major ports"
            aria-describedby="map-note map-description ais-count ais-freshness"></canvas>
          <span class="visually-hidden" id="map-description">Reference ports and chokepoints include ${portNames}.</span>
          <div id="vessel-card" class="vessel-card" hidden></div>
        </div>
        <div class="marine-key">
          <span class="key-port">Port</span>
          <span class="key-channel">Chokepoint</span>
          <span id="map-note" data-tour="map-note">Equirectangular reference chart. Not for navigation.</span>
        </div>
        <footer class="marine-status">
          <span id="ais-count">No vessel data loaded.</span>
          <span id="ais-freshness"></span>
          <span id="ais-refresh"></span>
        </footer>
      </section>

      <aside class="marine-side" aria-label="Coverage and activity">
        <section class="marine-panel">
          <header class="marine-head"><h2>AIS capability</h2><span id="ais-state" role="status">Checking AIS provider…</span></header>
          <div class="marine-provider"><span>${AIS_PROVIDER_INFO.provider}</span><span id="ais-mode"></span></div>
          <dl id="ais-capabilities"></dl>
          <div class="marine-note"><p id="ais-message">Checking AIS provider capability…</p><p id="ais-setup-note"></p></div>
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
const context = canvas.getContext('2d');
let vessels = [];
let demoMode = false;
let selectedMmsi = null;

// ------------------------------------------------------------------ map base
function resizeCanvas() {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function drawBase() {
  const { width, height } = canvas.getBoundingClientRect();
  const projection = createProjection(undefined, width, height);
  context.fillStyle = css('--color-chart');
  context.fillRect(0, 0, width, height);
  // Land polygons (Natural Earth 110m, public domain).
  context.fillStyle = css('--marine-land');
  context.strokeStyle = css('--marine-coast');
  context.lineWidth = 1;
  for (const ring of LAND_RINGS) {
    context.beginPath();
    ring.forEach(([longitude, latitude], index) => {
      const x = projection.x(longitude);
      const y = projection.y(latitude);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.fill();
    context.stroke();
  }
  // Graticule.
  context.strokeStyle = css('--marine-grid');
  for (let longitude = -150; longitude <= 150; longitude += 30) {
    context.beginPath();
    context.moveTo(projection.x(longitude), 0);
    context.lineTo(projection.x(longitude), height);
    context.stroke();
  }
  for (let latitude = -60; latitude <= 80; latitude += 20) {
    context.beginPath();
    context.moveTo(0, projection.y(latitude));
    context.lineTo(width, projection.y(latitude));
    context.stroke();
  }
  drawPorts(projection);
  return projection;
}

// Reserve marker space first, then place names only where they fit.
function drawPorts(projection) {
  const { width, height } = projection;
  const points = PORTS.map(port => ({
    x: projection.x(port.longitude),
    y: projection.y(port.latitude),
    name: port.name,
    choke: port.country === 'Chokepoint',
  })).sort((a, b) => Number(b.choke) - Number(a.choke));
  const occupied = points.map(({ x, y }) => ({ left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 }));
  const size = width > 1150 ? 13 : width > 660 ? 12 : 11;
  const labels = new Set();
  context.font = `500 ${size}px ${css('--font-body')}`;
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  for (const { x, y, name, choke } of points) {
    const color = css(choke ? '--color-accent' : '--color-ice');
    context.fillStyle = context.strokeStyle = color;
    context.shadowColor = color;
    context.shadowBlur = 7;
    if (choke) {
      context.beginPath();
      context.lineWidth = 1.8;
      context.arc(x, y, 3.5, 0, Math.PI * 2);
      context.stroke();
    } else {
      context.fillRect(x - 2, y - 2, 4, 4);
    }
    context.shadowBlur = 0;
    const label = name.replace(/ (approaches|route)$/, '').replace(/ \(.*\)$/, '');
    if (labels.has(label) || (width < 560 && !choke && !['Shanghai', 'Santos', 'Rotterdam', 'Los Angeles'].includes(label))) continue;
    const w = context.measureText(label).width;
    for (const [left, cy] of [[x + 8, y], [x - 8 - w, y], [x - w / 2, y - 16], [x - w / 2, y + 16]]) {
      const right = left + w;
      const top = cy - size / 2 - 2;
      const bottom = cy + size / 2 + 2;
      if (left < 4 || right > width - 4 || top < 0 || bottom > height) continue;
      if (occupied.some(r => left < r.right && right > r.left && top < r.bottom && bottom > r.top)) continue;
      occupied.push({ left: left - 4, right: right + 4, top, bottom });
      labels.add(label);
      context.strokeStyle = css('--color-chart');
      context.lineWidth = 3;
      context.strokeText(label, left, cy);
      context.fillText(label, left, cy);
      break;
    }
  }
}

const freshnessToken = {
  live: '--color-positive',
  delayed: '--color-accent',
  cached: '--color-violet',
  stale: '--color-negative',
  unknown: '--color-muted',
};

function drawVessels(projection) {
  const source = demoMode ? demoFleet() : vessels;
  const colors = Object.fromEntries(Object.entries(freshnessToken).map(([label, token]) => [label, css(token)]));
  const simulated = css('--color-copper');
  for (const vessel of source) {
    const track = vessel.positions;
    if (track.length > 1) {
      context.strokeStyle = demoMode ? simulated : colors.delayed;
      context.globalAlpha = 0.62;
      context.lineWidth = 1.2;
      context.beginPath();
      track.forEach((point, index) => {
        const x = projection.x(point.longitude);
        const y = projection.y(point.latitude);
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
    }
    const latest = track.at(-1);
    if (!latest) continue;
    const x = projection.x(latest.longitude);
    const y = projection.y(latest.latitude);
    context.globalAlpha = 1;
    const color = demoMode ? simulated : colors[positionFreshness(latest.timestamp).label];
    context.fillStyle = color;
    context.strokeStyle = color;
    if (vessel.mmsi === selectedMmsi) {
      context.beginPath();
      context.arc(x, y, 8, 0, Math.PI * 2);
      context.stroke();
    }
    context.beginPath();
    context.arc(x, y, 4, 0, Math.PI * 2);
    context.fill();
  }
}

function renderMap() {
  resizeCanvas();
  drawVessels(drawBase());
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
  const mode = unavailable ? 'Feed unreachable' : configured ? (connection || 'Configured') : 'No API key';
  $('#ais-state').textContent = demoMode ? 'Simulated' : connected ? 'AIS connected' : configured && !unavailable ? 'AIS configured' : 'AIS unavailable';
  $('#ais-state').classList.toggle('connected', connected && !demoMode);
  $('#ais-mode').textContent = mode;
  $('#ais-message').textContent = unavailable
    ? 'AIS data could not be retrieved. Retrying automatically.'
    : configured
      ? 'Positions are cached in memory and reset when the backend restarts.'
      : `Set ${AIS_PROVIDER_INFO.envKey} in the backend .env to enable live tracking.`;
  $('#ais-setup-note').textContent = 'No historical AIS archive is connected.';
  const available = enabled => unavailable ? 'Unknown' : enabled ? 'Available' : 'Unavailable';
  const rows = [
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
      : connected ? 'Waiting for the first position report.' : 'No vessel data. AIS unavailable.';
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

canvas.addEventListener('click', event => {
  if (demoMode) return;
  const rect = canvas.getBoundingClientRect();
  const projection = createProjection(undefined, rect.width, rect.height);
  const clickX = event.clientX - rect.left;
  const clickY = event.clientY - rect.top;
  let best = null;
  let bestDistance = 18;
  for (const vessel of vessels) {
    const latest = vessel.latest;
    const distance = Math.hypot(projection.x(latest.longitude) - clickX, projection.y(latest.latitude) - clickY);
    if (distance < bestDistance) { best = vessel; bestDistance = distance; }
  }
  selectVessel(best);
});

// ------------------------------------------------------------------ port activity
function renderPortActivity() {
  const holder = $('#port-activity');
  if (demoMode || !vessels.length) {
    holder.innerHTML = `<p class="marine-note">${demoMode
      ? 'Demo vessels are excluded. Port counts require real AIS positions.'
      : 'No AIS positions available. Port counts use only observed vessels within 60 nautical miles.'}</p>`;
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
  canvas.tabIndex = !demoMode && vessels.length ? 0 : -1;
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
  feedRequest = new AbortController();
  const signal = AbortSignal.any([feedRequest.signal, AbortSignal.timeout(20000)]);
  async function load(path) {
    const response = await fetch(path, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('AIS unavailable');
    return response.json();
  }
  try {
    const status = await load('/api/ais/status');
    const data = status.configured ? await load('/api/ais/positions') : null;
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
  refreshTimer = setTimeout(refreshAis, 30000);
}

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


mountGridResizing(document.querySelector('.marine-desk'));
