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
import '#styles/terminal.css';
import { mountShell } from '#app/shell/shell.js';
import { brandMark } from '#components/icons.js';
import { fetchSummary } from '#services/market-data.js';
import { createProjection, buildTrack, haversineNm, positionFreshness, trackDistanceNm, vesselCategory } from './geo.js';
import { PORTS, MARKET_INTEL, AIS_PROVIDER_INFO } from './reference.js';
import { LAND_RINGS } from './land.js';

const $ = selector => document.querySelector(selector);
const projection = createProjection(undefined, 1200, 600);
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
      <span id="ais-state" class="market-state">Checking AIS provider…</span>
    </header>
    <section class="quote-header">
      <div class="quote-identity">
        <span class="quote-symbol">AIS</span>
        <span id="ais-message">Checking AIS provider capability…</span>
        <span class="quote-exchange">${AIS_PROVIDER_INFO.provider} · set ${AIS_PROVIDER_INFO.envKey} in .env</span>
      </div>
      <label class="demo-toggle" title="Renders synthetic vessels for layout testing only">
        <input id="demo-toggle" data-tour="demo-toggle" type="checkbox">
        <span>Demo fleet (simulated)</span>
      </label>
    </section>
    <div class="workspace-grid maritime-grid">
      <main class="chart-workspace">
        <div class="chart-stage maritime-stage">
          <canvas id="world-map" data-tour="world-map" aria-label="World map with vessel positions and major ports"></canvas>
          <div id="map-banner" class="map-banner" hidden>SIMULATED VESSELS — synthetic demo data, not real AIS traffic</div>
          <div id="map-note" data-tour="map-note" class="data-window">Equirectangular reference chart · not for navigation</div>
          <div id="vessel-card" class="vessel-card" hidden></div>
        </div>
        <footer class="workspace-status">
          <span id="ais-count">No vessel data loaded.</span>
          <span id="ais-freshness">—</span>
          <span id="ais-refresh">—</span>
        </footer>
      </main>

      <aside class="maritime-side">
        <section class="workspace-section">
          <div class="section-heading"><h2>AIS capability</h2><span id="ais-mode" class="section-note"></span></div>
          <dl class="metric-grid wide" id="ais-capabilities"></dl>
          <p class="panel-note" id="ais-setup-note"></p>
        </section>
        <section class="workspace-section">
          <div class="section-heading"><h2>Port activity</h2><span class="section-note">within 60 NM</span></div>
          <div class="table-scroll" id="port-activity"><p class="panel-note">Counts appear only from real AIS positions. Without a provider this stays unavailable — StocksAI does not estimate port traffic.</p></div>
        </section>
        <section class="workspace-section">
          <div class="section-heading"><h2>Maritime market intelligence</h2><span id="intel-updated" class="section-note"></span></div>
          <p class="panel-note">Delayed quotes via the market-data engine (same chain as the terminal).</p>
          <div id="market-intel"></div>
        </section>
      </aside>
    </div>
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
  const rect = canvas.parentElement.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(320, Math.round(rect.width));
  const height = Math.max(240, Math.round(width * 0.52));
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function drawBase() {
  const width = parseFloat(canvas.style.width);
  const height = parseFloat(canvas.style.height);
  const projection = createProjection(undefined, width, height);
  context.fillStyle = css('--color-chart') || '#12130F';
  context.fillRect(0, 0, width, height);
  // Land polygons (Natural Earth 110m, public domain).
  context.fillStyle = 'rgba(231, 226, 213, 0.05)';
  context.strokeStyle = 'rgba(231, 226, 213, 0.16)';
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
  context.strokeStyle = 'rgba(231, 226, 213, 0.06)';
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
  // Ports and chokepoints.
  context.font = '500 9px ' + (css('--font-body') || 'sans-serif');
  for (const port of PORTS) {
    const x = projection.x(port.longitude);
    const y = projection.y(port.latitude);
    const isChoke = port.country === 'Chokepoint';
    context.fillStyle = isChoke ? css('--color-amber') || '#D6A64A' : 'rgba(103, 183, 194, 0.9)';
    if (isChoke) {
      context.beginPath();
      context.arc(x, y, 3.4, 0, Math.PI * 2);
      context.stroke();
    } else {
      context.fillRect(x - 2, y - 2, 4, 4);
    }
    if (width > 760 || isChoke) {
      context.fillText(port.name, x + 5, y + 3);
    }
  }
  return projection;
}

const freshnessColor = label => ({
  live: css('--color-positive') || '#67B7C2',
  delayed: css('--color-amber') || '#D6A64A',
  cached: '#BFAF8C',
  stale: css('--color-negative') || '#D97770',
  unknown: css('--color-muted') || '#959183',
}[label] || css('--color-muted'));

function drawVessels(projection) {
  const source = demoMode ? demoFleet() : vessels;
  for (const vessel of source) {
    const track = buildTrack(demoMode ? vessel.positions : vessel.positions);
    if (track.length > 1) {
      context.strokeStyle = demoMode ? 'rgba(217, 119, 112, 0.5)' : 'rgba(214, 166, 74, 0.45)';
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
    const freshness = demoMode ? { label: 'simulated' } : positionFreshness(latest.timestamp);
    const color = demoMode ? 'rgba(217, 119, 112, 0.95)' : freshnessColor(freshness.label);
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
  const projection = drawBase();
  drawVessels(projection);
  const width = parseFloat(canvas.style.width);
  context.fillStyle = css('--color-muted');
  context.font = '500 10px ' + (css('--font-body') || 'system-ui');
  context.fillText(demoMode ? 'SIMULATED DEMO FLEET' : `${vessels.length} live vessel${vessels.length === 1 ? '' : 's'} in session cache`, 12, parseFloat(canvas.style.height) - 10);
  void width;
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

function renderAisStatus(status, positionsBody) {
  const configured = Boolean(status.configured);
  $('#ais-state').textContent = demoMode ? 'AIS SIMULATED DEMO' : configured ? 'AIS LIVE' : 'AIS UNAVAILABLE';
  $('#ais-state').classList.toggle('illustrative', demoMode || !configured);
  $('#ais-message').textContent = demoMode
    ? 'Simulated demo fleet shown for layout testing. Switch the toggle off for real AIS.'
    : (status.message || (configured ? 'Live positions stream from aisstream.io.' : ''));
  $('#ais-mode').textContent = configured ? 'live-websocket' : 'unavailable';
  const capabilities = status.capabilities || {};
  const rows = [
    ['Live positions', capabilities.livePositions ? 'available' : 'unavailable'],
    ['Vessel identity (static)', capabilities.staticData || capabilities.vesselStaticData ? 'available' : 'unavailable'],
    ['Position history', capabilities.history || capabilities.positionHistory ? 'session cache' : 'unavailable'],
    ['Port activity', capabilities.livePositions ? 'derived from live positions' : 'unavailable'],
    ['Historical tracks', 'unavailable (no AIS archive connected)'],
  ];
  $('#ais-capabilities').innerHTML = rows.map(([label, value]) => {
    const unavailable = String(value).toLowerCase().includes('unavailable');
    return `<div class="${unavailable ? 'capability-unavailable' : ''}"><dt>${label}</dt><dd>${value}</dd></div>`;
  }).join('');
  $('#ais-setup-note').textContent = configured
    ? 'The backend subscribes on first request and caches positions in memory with their original AIS timestamps.'
    : `Configure ${AIS_PROVIDER_INFO.envKey} (free key at ${AIS_PROVIDER_INFO.docs}) to enable live tracking. The map will not invent traffic.`;
  const cache = positionsBody?.connection ? positionsBody : null;
  const freshness = vessels.length
    ? positionFreshness(vessels[0].latest.timestamp)
    : null;
  $('#ais-count').textContent = demoMode
    ? `${demoFleet().length} simulated vessels (synthetic).`
    : vessels.length
      ? `${vessels.length} vessel${vessels.length === 1 ? '' : 's'} in cache${cache?.messagesReceived ? ` · ${cache.messagesReceived} AIS messages received` : ''}.`
      : configured
        ? 'Connected, but no positions received yet (first report can take a minute).'
        : 'No vessel data. Live positions require a configured AIS provider.';
  $('#ais-freshness').textContent = demoMode ? 'Freshness: simulated' : freshness ? `Newest fix: ${freshness.label} (${Math.round((freshness.ageSeconds ?? 0) / 60)} min old)` : 'Freshness: —';
}

function renderVesselCard(vessel) {
  const card = $('#vessel-card');
  if (!vessel) { card.hidden = true; return; }
  const track = buildTrack(vessel.positions || []);
  const latest = track.at(-1) || vessel.latest;
  const freshness = positionFreshness(latest.timestamp);
  const category = vessel.static?.category || vesselCategory(vessel.static?.shipType);
  card.innerHTML = `
    <header><strong>${vesselLabel(vessel)}</strong><button type="button" id="vessel-card-close" aria-label="Close vessel details">×</button></header>
    <dl>
      <div><dt>MMSI</dt><dd>${vessel.mmsi}</dd></div>
      <div><dt>Category</dt><dd>${category}</dd></div>
      <div><dt>Speed</dt><dd>${latest.sog == null ? '—' : `${Number(latest.sog).toFixed(1)} kn`}</dd></div>
      <div><dt>Course</dt><dd>${latest.cog == null ? '—' : `${Number(latest.cog).toFixed(0)}°`}</dd></div>
      <div><dt>Last fix</dt><dd>${new Date(latest.timestamp * 1000).toLocaleString()} · ${freshness.label}</dd></div>
      <div><dt>Track</dt><dd>${track.length} fixes · ${nm(trackDistanceNm(track))}</dd></div>
      <div><dt>Destination</dt><dd>${vessel.static?.destination || '—'}</dd></div>
    </dl>
    <p class="panel-note">Identity and fixes come from the AIS session cache; history resets when the backend restarts.</p>`;
  card.hidden = false;
  $('#vessel-card-close').addEventListener('click', () => { selectedMmsi = null; renderVesselCard(null); renderMap(); });
}

canvas.addEventListener('click', event => {
  if (demoMode) return;
  const rect = canvas.getBoundingClientRect();
  const width = parseFloat(canvas.style.width);
  const height = parseFloat(canvas.style.height);
  const projection = createProjection(undefined, width, height);
  const clickX = event.clientX - rect.left;
  const clickY = event.clientY - rect.top;
  let best = null;
  let bestDistance = 18;
  for (const vessel of vessels) {
    const latest = buildTrack(vessel.positions).at(-1);
    if (!latest) continue;
    const distance = Math.hypot(projection.x(latest.longitude) - clickX, projection.y(latest.latitude) - clickY);
    if (distance < bestDistance) { best = vessel; bestDistance = distance; }
  }
  selectedMmsi = best?.mmsi ?? null;
  renderVesselCard(best);
  renderMap();
});

// ------------------------------------------------------------------ port activity
function renderPortActivity() {
  const holder = $('#port-activity');
  if (demoMode) {
    holder.innerHTML = '<p class="panel-note">Port activity is unavailable in demo mode — it is only computed from real AIS positions.</p>';
    return;
  }
  if (!vessels.length) {
    holder.innerHTML = '<p class="panel-note">Counts appear only from real AIS positions. Without a provider this stays unavailable — StocksAI does not estimate port traffic.</p>';
    return;
  }
  const rows = PORTS.filter(port => port.locode).map(port => {
    const nearby = vessels.filter(vessel => {
      const latest = buildTrack(vessel.positions).at(-1);
      return latest && haversineNm(port, { latitude: latest.latitude, longitude: latest.longitude }) <= 60;
    });
    return { port, count: nearby.length };
  }).filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  holder.innerHTML = rows.length
    ? `<table class="data-table"><thead><tr><th>Port</th><th>LOCODE</th><th>Vessels ≤60 NM</th></tr></thead><tbody>
      ${rows.map(row => `<tr><td>${row.port.name}</td><td>${row.port.locode}</td><td>${row.count}</td></tr>`).join('')}
    </tbody></table>
    <p class="panel-note">Derived from the live session cache only — not a historical port-call database.</p>`
    : '<p class="panel-note">No vessels within 60 NM of any reference port in the current cache window.</p>';
}

// ------------------------------------------------------------------ market intel
async function refreshIntel() {
  const holder = $('#market-intel');
  const groups = [
    ['Energy futures', MARKET_INTEL.energy],
    ['Tanker equities', MARKET_INTEL.tankerEquities],
    ['Dry bulk & containers', MARKET_INTEL.dryBulkAndContainers],
  ];
  holder.innerHTML = groups.map(([label]) => `<h3 class="panel-subhead">${label}</h3><div class="intel-grid" data-group="${label}"><span class="muted panel-note">Loading…</span></div>`).join('');
  let updated = 0;
  for (const [label, symbols] of groups) {
    const container = holder.querySelector(`[data-group="${CSS.escape(label)}"]`);
    container.innerHTML = '';
    for (const item of symbols) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'intel-row';
      try {
        const { summary, meta } = await fetchSummary(item.symbol);
        const current = Number(summary.current_price ?? summary.regular_market_price);
        const previous = Number(summary.previous_close ?? summary.regular_market_previous_close ?? current);
        const change = previous ? (current - previous) / previous * 100 : 0;
        const delayed = meta.delayed !== false;
        row.innerHTML = `<span class="intel-symbol">${item.symbol}</span><span class="intel-label">${item.label}</span>
          <strong>${Number.isFinite(current) ? `$${current.toFixed(2)}` : '—'}</strong>
          <span class="${change >= 0 ? 'positive' : 'negative'}">${change >= 0 ? '+' : ''}${Number.isFinite(change) ? change.toFixed(2) : '—'}%</span>
          <span class="badge ${delayed ? '' : 'badge-ok'}">${delayed ? 'delayed' : 'live'}</span>`;
        row.title = `${item.symbol} · ${summary.display_name || ''}`;
        updated += 1;
      } catch {
        row.innerHTML = `<span class="intel-symbol">${item.symbol}</span><span class="intel-label">${item.label}</span><strong>—</strong><span class="muted">unavailable</span>`;
      }
      container.append(row);
    }
  }
  $('#intel-updated').textContent = updated ? `${updated} quotes · delayed` : 'unavailable';
}

// ------------------------------------------------------------------ AIS refresh
async function refreshAis() {
  try {
    const statusResponse = await fetch('/api/ais/status', { cache: 'no-store' });
    const status = await statusResponse.json();
    let positionsBody = null;
    if (status.configured) {
      const positionsResponse = await fetch('/api/ais/positions', { cache: 'no-store' });
      if (positionsResponse.ok) positionsBody = await positionsResponse.json();
    }
    vessels = positionsBody?.positions || [];
    renderAisStatus(status, positionsBody);
    renderPortActivity();
    renderMap();
    $('#ais-refresh').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    $('#ais-count').textContent = `AIS feed unreachable: ${error.message}`;
  }
}

$('#demo-toggle').addEventListener('change', event => {
  demoMode = event.target.checked;
  $('#map-banner').hidden = !demoMode;
  selectedMmsi = null;
  renderVesselCard(null);
  renderAisStatus({ configured: false, capabilities: {}, message: 'Simulated demo fleet shown for layout testing.' }, null);
  renderPortActivity();
  renderMap();
});

window.addEventListener('resize', renderMap);
renderMap();
refreshAis();
refreshIntel();
setInterval(refreshAis, 30000);
