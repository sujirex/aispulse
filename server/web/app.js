'use strict';
// ══ State ══════════════════════════════════════════════════════════════════
// Escape text from AIS messages before it goes into HTML (ship names and
// destinations come from radio broadcasts and can contain anything).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const vessels        = {};   // mmsi → vessel
const vesselHistory  = {};   // mmsi → [{time,sog,cog}]  (rolling 40 pts)
const vesselZoneState = {};  // mmsi → Set<zoneName>
const markers        = {};   // mmsi → L.marker
let   selected       = null;
let   filterType     = 'all';
let   searchQ        = '';
let   msgCount       = 0;
let   map, markerLayer, portLayer, trackLine;

const MAX_HIST = 40;
const MAX_LOG  = 80;

// ══ Port zones ══════════════════════════════════════════════════════════════
const PORT_ZONES = [
  { name:'Kandla',       lat:23.004, lon:70.217, r:15 },
  { name:'Bhavnagar',    lat:21.765, lon:72.158, r:10 },
  { name:'Dahej',        lat:21.711, lon:72.527, r:8  },
  { name:'Hazira',       lat:21.113, lon:72.642, r:8  },
  { name:'Mumbai/JNPT',  lat:18.939, lon:72.883, r:16 },
  { name:'Mormugao',     lat:15.412, lon:73.799, r:9  },
  { name:'Kochi',        lat:9.966,  lon:76.280, r:10 },
  { name:'Chennai',      lat:13.083, lon:80.271, r:12 },
  { name:'Visakhapatnam',lat:17.687, lon:83.219, r:12 },
  { name:'Paradip',      lat:20.317, lon:86.612, r:10 },
  { name:'Haldia',       lat:22.073, lon:88.078, r:10 },
  { name:'Port Blair',   lat:11.623, lon:92.727, r:8  },
];

function haversineKm(la1,lo1,la2,lo2) {
  const R=6371, dL=(la2-la1)*Math.PI/180, dO=(lo2-lo1)*Math.PI/180;
  const a=Math.sin(dL/2)**2+Math.cos(la1*Math.PI/180)*Math.cos(la2*Math.PI/180)*Math.sin(dO/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

// ══ Theme ═══════════════════════════════════════════════════════════════════
const THEME_KEY = 'aispulse-theme';
let theme = document.documentElement.getAttribute('data-theme') || 'light';

function applyTheme(t) {
  theme = t;
  document.documentElement.setAttribute('data-theme', t);
  if (arguments[1] !== false) { try { localStorage.setItem(THEME_KEY, t); } catch (e) {} }
  const btn = document.getElementById('btn-theme');
  btn.innerHTML = t === 'dark'
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
  if (map) {
    map.eachLayer(l => { if (l.setUrl) l.setUrl(tileUrl()); });
  }
}
document.getElementById('btn-theme').addEventListener('click', () => applyTheme(theme === 'dark' ? 'light' : 'dark'));

// ══ Map init ═════════════════════════════════════════════════════════════════
function tileUrl() {
  // CARTO raster basemaps need a key (set CARTO_KEY on the server; served via /config.js)
  const key = (window.AIS_CONFIG && window.AIS_CONFIG.cartoKey) || '';
  const style = theme === 'dark' ? 'dark_all' : 'light_all';
  return key
    ? `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}`
    : `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png`;
}

map = L.map('map', { zoomControl: true }).setView([14, 78], 5);
L.tileLayer(tileUrl(), {
  attribution: '© <a href="https://osm.org/copyright">OSM</a> © <a href="https://carto.com/">CARTO</a>',
  subdomains: 'abcd', maxZoom: 18,
}).addTo(map);

portLayer   = L.layerGroup().addTo(map);
markerLayer = L.layerGroup().addTo(map);

// Draw port zones
PORT_ZONES.forEach(z => {
  L.circle([z.lat, z.lon], {
    radius: z.r * 1000,
    color: '#7C3AED', fillColor: '#7C3AED',
    fillOpacity: 0.05, weight: 1, opacity: 0.35, dashArray: '4 4',
  }).bindTooltip(`${z.name}`, { permanent: false, className: 'port-tooltip' })
    .addTo(portLayer);
});

document.getElementById('btn-center').addEventListener('click', () => map.setView([14, 78], 5));

applyTheme(theme, false);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => { let sv=null; try { sv = localStorage.getItem(THEME_KEY); } catch (_) {} if (sv !== 'light' && sv !== 'dark') applyTheme(e.matches ? 'dark' : 'light', false); });
// Mobile: vessel list as a pull-up sheet
document.getElementById('btn-vessels').addEventListener('click', () => { const open = document.body.classList.toggle('list-open'); document.getElementById('btn-vessels').setAttribute('aria-expanded', open); });
document.getElementById('vessel-list').addEventListener('click', () => { if (matchMedia('(max-width: 760px)').matches) document.body.classList.remove('list-open'); });

// ══ Vessel colours ═══════════════════════════════════════════════════════════
function typeColor(t) {
  return {Cargo:'#06B6D4',Tanker:'#f59e0b',Passenger:'#8B5CF6',
    Tug:'#eab308',Fishing:'#22c55e',Pilot:'#a855f7',SAR:'#ef4444',
    Towing:'#fb923c',Military:'#f87171'}[t] || '#94A3B8';
}
function typeEmoji(t) {
  return {Cargo:'🚢',Tanker:'🛢️',Passenger:'⛴️',Tug:'⚓',
    Fishing:'🎣',Pilot:'🛥️',SAR:'🆘',Towing:'⛵'}[t] || '🚤';
}
function typeChipClass(t) {
  return {Cargo:'chip-cargo',Tanker:'chip-tanker',Passenger:'chip-passenger',
    Tug:'chip-tug',Fishing:'chip-fishing',Pilot:'chip-pilot',SAR:'chip-sar'}[t] || 'chip-other';
}

// ══ Markers ══════════════════════════════════════════════════════════════════
function vesselIcon(v) {
  const color = typeColor(v.shipTypeStr);
  const hdg = (v.heading && v.heading < 360) ? v.heading : (v.cog || 0);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    style="transform:rotate(${hdg}deg);filter:drop-shadow(0 0 3px ${color}99)">
    <polygon points="12,2 18,20 12,15 6,20" fill="${color}" stroke="rgba(0,0,0,0.25)" stroke-width="1"/>
  </svg>`;
  return L.divIcon({ html: svg, className:'', iconSize:[24,24], iconAnchor:[12,12] });
}

function upsertMarker(v) {
  if (!v.lat || !v.lon) return;
  const show = filterType === 'all' || v.shipTypeStr === filterType;
  if (markers[v.mmsi]) {
    markers[v.mmsi].setLatLng([v.lat, v.lon]).setIcon(vesselIcon(v));
    if (show && !markerLayer.hasLayer(markers[v.mmsi])) markerLayer.addLayer(markers[v.mmsi]);
    else if (!show && markerLayer.hasLayer(markers[v.mmsi])) markerLayer.removeLayer(markers[v.mmsi]);
  } else {
    const m = L.marker([v.lat, v.lon], { icon: vesselIcon(v) })
      .on('click', () => selectVessel(v.mmsi));
    markers[v.mmsi] = m;
    if (show) markerLayer.addLayer(m);
  }
}

function updateMarkerVisibility() {
  Object.entries(markers).forEach(([mmsi, m]) => {
    const v = vessels[mmsi];
    if (!v) return;
    const show = filterType === 'all' || v.shipTypeStr === filterType;
    if (show && !markerLayer.hasLayer(m)) markerLayer.addLayer(m);
    else if (!show && markerLayer.hasLayer(m)) markerLayer.removeLayer(m);
  });
}

// ══ Type filter ═══════════════════════════════════════════════════════════════
document.getElementById('type-filters').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  filterType = btn.dataset.type;
  updateMarkerVisibility();
  renderList();
});

// ══ Port alerts ═══════════════════════════════════════════════════════════════
function checkPortAlerts(v) {
  if (!v.lat || !v.lon) return;
  const prev = vesselZoneState[v.mmsi] || new Set();
  const curr = new Set();
  PORT_ZONES.forEach(z => { if (haversineKm(v.lat,v.lon,z.lat,z.lon) <= z.r) curr.add(z.name); });
  curr.forEach(zone => { if (!prev.has(zone)) showToast(v, zone, 'enter'); });
  prev.forEach(zone => { if (!curr.has(zone)) showToast(v, zone, 'depart'); });
  vesselZoneState[v.mmsi] = curr;
}

// ══ Toasts ════════════════════════════════════════════════════════════════════
function showToast(v, zone, kind) {
  const container = document.getElementById('toast-container');
  const name = v.name || 'MMSI ' + v.mmsi;
  const icon = '<span class="toast-dot"></span>';
  const action = kind === 'enter' ? 'entered' : 'departed';
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="toast-icon">${icon}</span>
    <div class="toast-text">
      <div class="toast-title">${esc(name)}</div>
      <div class="toast-sub">${action} ${esc(zone)}</div>
    </div>`;
  el.addEventListener('click', () => dismissToast(el));
  container.appendChild(el);
  setTimeout(() => dismissToast(el), 6000);
}
function dismissToast(el) {
  el.classList.add('exit');
  setTimeout(() => el.remove(), 300);
}

// ══ Speed history ══════════════════════════════════════════════════════════════
function addToHistory(v) {
  if (!vesselHistory[v.mmsi]) vesselHistory[v.mmsi] = [];
  vesselHistory[v.mmsi].push({ time: Date.now(), sog: v.sog||0, cog: v.cog||0 });
  if (vesselHistory[v.mmsi].length > MAX_HIST) vesselHistory[v.mmsi].shift();
}

function speedChartSVG(mmsi) {
  const hist = vesselHistory[mmsi];
  if (!hist || hist.length < 3) {
    return `<div style="color:var(--text-dim);font-size:11px;padding:6px 0">Collecting data…</div>`;
  }
  const W=236, H=48;
  const maxSog = Math.max(...hist.map(p=>p.sog), 2);
  const pts = hist.map((p,i) => {
    const x = (i/(hist.length-1))*W;
    const y = H - (p.sog/maxSog)*H;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const fillPts = `0,${H} ${pts} ${W},${H}`;
  const last = hist[hist.length-1].sog.toFixed(1);
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;border-radius:4px;overflow:hidden">
    <defs>
      <linearGradient id="sg${mmsi}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" style="stop-color:var(--g3)" stop-opacity="0.35"/>
        <stop offset="100%" style="stop-color:var(--g3)" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    <polygon points="${fillPts}" fill="url(#sg${mmsi})"/>
    <polyline points="${pts}" fill="none" style="stroke:var(--g3)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="2" y="10" style="fill:var(--faint);font-family:var(--mono)" font-size="9">${maxSog.toFixed(1)} kn</text>
    <text x="${W-2}" y="10" style="fill:var(--action);font-family:var(--mono)" font-size="9" text-anchor="end">${last} kn</text>
    <text x="2" y="${H-2}" style="fill:var(--faint);font-family:var(--mono)" font-size="9">0</text>
  </svg>`;
}

// ══ Export ════════════════════════════════════════════════════════════════════
function exportCSV(v) {
  if (!v.track || !v.track.length) { alert('No track data yet — vessel needs time to build a track.'); return; }
  const rows = [['timestamp','latitude','longitude']];
  v.track.forEach(p => rows.push([new Date(p.time).toISOString(), p.lat.toFixed(6), p.lon.toFixed(6)]));
  triggerDownload(`track_${v.mmsi}.csv`, 'text/csv', rows.map(r=>r.join(',')).join('\n'));
}
function exportKML(v) {
  if (!v.track || !v.track.length) { alert('No track data yet.'); return; }
  const coords = v.track.map(p=>`${p.lon.toFixed(6)},${p.lat.toFixed(6)},0`).join('\n');
  const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>${esc(v.name||v.mmsi)} Track</name>\n<Placemark>\n<name>${esc(v.name||v.mmsi)}</name>\n<Style><LineStyle><color>ff0DC8C8</color><width>2</width></LineStyle></Style>\n<LineString><coordinates>\n${coords}\n</coordinates></LineString>\n</Placemark>\n</Document>\n</kml>`;
  triggerDownload(`track_${v.mmsi}.kml`, 'application/vnd.google-earth.kml+xml', kml);
}
function triggerDownload(name, mime, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], {type:mime}));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ══ Vessel list ════════════════════════════════════════════════════════════════
const listEl   = document.getElementById('vessel-list');
const searchEl = document.getElementById('search');

searchEl.addEventListener('input', () => {
  searchQ = searchEl.value.toLowerCase().trim();
  renderList();
});

function renderList() {
  let items = Object.values(vessels);
  if (filterType !== 'all') items = items.filter(v => v.shipTypeStr === filterType);
  if (searchQ) items = items.filter(v =>
    (v.name||'').toLowerCase().includes(searchQ) ||
    String(v.mmsi).includes(searchQ) ||
    (v.shipTypeStr||'').toLowerCase().includes(searchQ)
  );
  items.sort((a,b) => (a.name||'').localeCompare(b.name||''));
  document.getElementById('vessel-count').textContent = items.length;

  listEl.innerHTML = items.map(v => {
    const color  = typeColor(v.shipTypeStr);
    const active = v.mmsi === selected ? ' active' : '';
    return `<div class="vessel-row${active}" data-mmsi="${v.mmsi}">
      <div class="vr-icon" style="background:${color}22;border:1px solid ${color}44"><svg width="14" height="14" viewBox="0 0 24 24"><polygon points="12,2 18,20 12,15 6,20" fill="${color}"/></svg></div>
      <div class="vr-info">
        <div class="vr-name">${esc(v.name||'MMSI '+v.mmsi)}</div>
        <div class="vr-sub">${esc(v.shipTypeStr||'Unknown')} · ${esc(v.mmsi)}</div>
      </div>
      <div class="vr-sog">${v.sog ? v.sog.toFixed(1)+'kn' : '—'}</div>
    </div>`;
  }).join('');
}

// ══ Detail panel ═══════════════════════════════════════════════════════════════
let currentDetailVessel = null;

function selectVessel(mmsi) {
  selected = mmsi;
  renderList();
  const v = vessels[mmsi];
  if (v && v.lat && v.lon) map.panTo([v.lat, v.lon]);

  fetch(`/api/vessels/${mmsi}`)
    .then(r => r.json())
    .then(full => {
      currentDetailVessel = full;
      renderDetail(full);
      drawTrack(full);
    });
}

function renderDetail(v) {
  const dp = document.getElementById('detail-panel');
  document.getElementById('dp-name').textContent = v.name || 'MMSI ' + v.mmsi;

  const chip = `<span class="chip ${typeChipClass(v.shipTypeStr)}">${esc(v.shipTypeStr||'Unknown')}</span>`;
  const dst  = v.destination ? `<span style="color:var(--teal-br)">${esc(v.destination)}</span>` : '—';

  document.getElementById('dp-body').innerHTML = `
    <div style="margin-bottom:8px">${chip}</div>
    <div class="detail-row"><span class="detail-label">MMSI</span><span class="detail-val">${esc(v.mmsi)}</span></div>
    ${v.callSign ? `<div class="detail-row"><span class="detail-label">Call Sign</span><span class="detail-val">${esc(v.callSign)}</span></div>` : ''}
    ${v.imo      ? `<div class="detail-row"><span class="detail-label">IMO</span><span class="detail-val">${esc(v.imo)}</span></div>` : ''}
    <div class="detail-row"><span class="detail-label">Status</span><span class="detail-val">${esc(v.navStatusStr||'—')}</span></div>
    <div class="detail-row"><span class="detail-label">Speed</span><span class="detail-val">${v.sog ? v.sog.toFixed(1)+' kn' : '—'}</span></div>
    <div class="detail-row"><span class="detail-label">Course</span><span class="detail-val">${v.cog ? v.cog.toFixed(1)+'°' : '—'}</span></div>
    <div class="detail-row"><span class="detail-label">Heading</span><span class="detail-val">${(v.heading && v.heading<360) ? v.heading+'°' : '—'}</span></div>
    <div class="detail-row"><span class="detail-label">Position</span><span class="detail-val">${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}</span></div>
    <div class="detail-row"><span class="detail-label">Destination</span><span class="detail-val">${dst}</span></div>
    <div class="detail-row"><span class="detail-label">Last Seen</span><span class="detail-val">${new Date(v.lastSeen).toLocaleTimeString()}</span></div>

    <div class="section-title">Speed History (SOG)</div>
    <div class="chart-wrap">${speedChartSVG(v.mmsi)}</div>

    <div class="section-title">Export Track</div>
    <div class="export-row">
      <button class="export-btn" data-export="csv">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        CSV
      </button>
      <button class="export-btn" data-export="kml">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>
        KML
      </button>
    </div>
  `;
  dp.classList.add('open');
}

function drawTrack(v) {
  if (trackLine) { map.removeLayer(trackLine); trackLine = null; }
  if (v.track && v.track.length > 1) {
    trackLine = L.polyline(v.track.map(p=>[p.lat,p.lon]), {
      color: typeColor(v.shipTypeStr), weight: 2, opacity: 0.7, dashArray: '4 3'
    }).addTo(map);
  }
}

document.getElementById('dp-close').addEventListener('click', () => {
  document.getElementById('detail-panel').classList.remove('open');
  selected = null; currentDetailVessel = null;
  if (trackLine) { map.removeLayer(trackLine); trackLine = null; }
  renderList();
});

// ══ Log ════════════════════════════════════════════════════════════════════════
const logFeed = document.getElementById('log-feed');

function addLog(v, raw) {
  msgCount++;
  document.getElementById('msg-count').textContent = msgCount.toLocaleString() + ' msgs';
  const ts = new Date().toLocaleTimeString('en-IN', {hour12:false});
  const entry = document.createElement('div');
  entry.className = 'log-entry';
  entry.innerHTML = `<span class="log-ts">${ts}</span><span class="log-mmsi">${esc(v.mmsi)}</span><span class="log-raw">${esc(raw)}</span>`;
  logFeed.insertBefore(entry, logFeed.firstChild);
  while (logFeed.children.length > MAX_LOG) logFeed.removeChild(logFeed.lastChild);
}

// ══ Stats ══════════════════════════════════════════════════════════════════════
function updateStats() {
  fetch('/api/stats').then(r=>r.json()).then(s => {
    document.getElementById('stat-total').textContent    = s.total;
    document.getElementById('stat-underway').textContent = s.underway;
    document.getElementById('stat-anchored').textContent = s.anchored;
    document.getElementById('stat-moored').textContent   = s.moored;
  }).catch(()=>{});
}

// ══ WebSocket ══════════════════════════════════════════════════════════════════
const badge = document.getElementById('source-badge');

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);

  ws.onopen = () => { badge.textContent = '● LIVE'; badge.classList.add('live'); };

  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type !== 'vessel_update' || !msg.vessel) return;
    const v = msg.vessel;
    const prev = vessels[v.mmsi] || {};
    vessels[v.mmsi] = Object.assign({}, prev, v);
    upsertMarker(vessels[v.mmsi]);
    addToHistory(vessels[v.mmsi]);
    checkPortAlerts(vessels[v.mmsi]);
    renderList();
    if (msg.raw) addLog(v, msg.raw);
    // Refresh detail panel if this vessel is selected
    if (selected === v.mmsi) {
      fetch(`/api/vessels/${v.mmsi}`).then(r=>r.json()).then(full => {
        currentDetailVessel = full;
        renderDetail(full);
        drawTrack(full);
      });
    }
  };

  ws.onclose = () => {
    badge.textContent = 'RECONNECTING…'; badge.classList.remove('live');
    setTimeout(connectWS, 3000);
  };
  ws.onerror = () => ws.close();
}

// ══ Boot ═══════════════════════════════════════════════════════════════════════
async function boot() {
  const data = await fetch('/api/vessels').then(r=>r.json()).catch(()=>[]);
  (data||[]).forEach(v => { vessels[v.mmsi]=v; upsertMarker(v); });
  renderList();
  updateStats();
  connectWS();
}

setInterval(updateStats, 10000);
boot();

// Click handlers live here (no inline handlers in the HTML), so the page can run under a strict Content-Security-Policy.
listEl.addEventListener('click', e => {
  const row = e.target.closest('.vessel-row');
  if (row) selectVessel(Number(row.dataset.mmsi));
});
document.getElementById('dp-body').addEventListener('click', e => {
  const b = e.target.closest('[data-export]');
  if (!b || !currentDetailVessel) return;
  if (b.dataset.export === 'csv') exportCSV(currentDetailVessel); else exportKML(currentDetailVessel);
});
