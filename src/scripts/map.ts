/** Live map: feeds → fleet → canvas ship layer, list, detail panel, port alerts. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Fleet, length, beam, type Vessel, type Source } from '../lib/ais/model';
import { BalticFeed, NorwayFeed, IndiaFeed, type Feed, type FeedStatus } from '../lib/feeds';
import { CATEGORIES, catColour, NAV_STATUS, shipTypeText, mmsiInfo, imoValid, type Category } from '../lib/ais/codes';
import { PORTS, LANES, SIM_SPEEDUP } from '../lib/sim';
import { vesselDrawing } from '../lib/drawing';
import { wikiShip } from '../lib/wiki';
import { fmtLat, fmtLon, greatCircle } from '../lib/nav';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (x: number | undefined | null, d = 1) => (x == null || !isFinite(x) ? '—' : x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const ago = (t?: number) => { if (!t) return '—'; const s = Math.max(0, (Date.now() - t) / 1000); return s < 90 ? `${Math.round(s)} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };

const REGIONS: Record<Source, { center: [number, number]; zoom: number; attr: string }> = {
  baltic: { center: [60.0, 22.0], zoom: 6, attr: 'AIS: <a href="https://www.digitraffic.fi/en/" target="_blank" rel="noopener">Fintraffic / digitraffic.fi</a>, CC BY 4.0' },
  norway: { center: [64.5, 12.0], zoom: 5, attr: 'AIS: <a href="https://www.kystverket.no/en/sea-transport-and-ports/ais/access-to-ais-data/" target="_blank" rel="noopener">Norwegian Coastal Administration</a>, NLOD 2.0' },
  india: { center: [15.8, 79.5], zoom: 5, attr: `Simulated traffic (${SIM_SPEEDUP}× real time) — not real ships` },
};

/* ---------- state ---------- */
const fleet = new Fleet();
const feeds: Record<Source, Feed> = { baltic: new BalticFeed(fleet), norway: new NorwayFeed(fleet), india: new IndiaFeed(fleet) };
const params = new URLSearchParams(location.search);
let region: Source = (['baltic', 'norway', 'india'].includes(params.get('r') ?? '') ? params.get('r') : 'baltic') as Source;
let selected: number | null = params.get('mmsi') ? Number(params.get('mmsi')) : null;
let follow = false, showTrack = true;
const hidden = new Set<Category>();
let query = '', movingOnly = false;

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false, worldCopyJump: true, preferCanvas: true, attributionControl: false }).setView(REGIONS[region].center, REGIONS[region].zoom);
L.control.zoom({ position: 'bottomright' }).addTo(map);
const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
let base = L.tileLayer(`https://{s}.basemaps.cartocdn.com/${dark() ? 'dark_all' : 'light_all'}/{z}/{x}/{y}{r}.png`, { subdomains: 'abcd', maxZoom: 19 }).addTo(map);
const seamarks = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', { maxZoom: 18, opacity: 0.9 });
const indiaLayer = L.layerGroup();
LANES.forEach(([a, b]) => L.polyline([a, b], { color: '#f59e0b', weight: 1, opacity: 0.35, dashArray: '4 6', interactive: false }).addTo(indiaLayer));
PORTS.forEach((p) => L.circle([p.lat, p.lon], { radius: p.r * 1852, color: '#14A3B8', weight: 1, fillOpacity: 0.05, interactive: false }).bindTooltip(p.name, { permanent: false }).addTo(indiaLayer));
const trackLayer = L.layerGroup().addTo(map);

/* Canvas layer drawing every ship: chevron when moving, dot when still; true outline at high zoom */
const ShipLayer = L.Layer.extend({
  onAdd(m: L.Map) {
    this._c = L.DomUtil.create('canvas', 'leaflet-zoom-hide') as HTMLCanvasElement;
    this._c.style.position = 'absolute';
    m.getPanes().overlayPane.appendChild(this._c);
    m.on('moveend zoomend resize viewreset', this.redraw, this);
    m.on('zoomstart', () => { this._c.style.opacity = '0'; });
    this.redraw();
  },
  onRemove(m: L.Map) { this._c.remove(); m.off('moveend zoomend resize viewreset', this.redraw, this); },
  redraw() {
    const m = map, c = this._c as HTMLCanvasElement, size = m.getSize(), dpr = window.devicePixelRatio || 1;
    const tl = m.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(c, tl);
    c.width = size.x * dpr; c.height = size.y * dpr; c.style.width = `${size.x}px`; c.style.height = `${size.y}px`; c.style.opacity = '1';
    const g = c.getContext('2d')!; g.scale(dpr, dpr);
    const z = m.getZoom(), r = z < 6 ? 3 : z < 9 ? 4.5 : 6, bounds = m.getBounds().pad(0.1);
    this._pts = [] as { x: number; y: number; mmsi: number }[];
    for (const v of visible()) {
      if (!bounds.contains([v.lat!, v.lon!])) continue;
      const p = m.latLngToContainerPoint([v.lat!, v.lon!]);
      this._pts.push({ x: p.x, y: p.y, mmsi: v.mmsi });
      const col = catColour(v.cat), hdg = v.heading ?? v.cog, moving = (v.sog ?? 0) > 0.5 && hdg != null;
      g.fillStyle = col; g.strokeStyle = dark() ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.9)'; g.lineWidth = 1;
      const Lm = length(v), Bm = beam(v);
      if (z >= 13 && Lm && Bm && hdg != null) {
        // true-scale outline around the antenna point
        const mpp = 40075016.686 * Math.cos((v.lat! * Math.PI) / 180) / 2 ** (z + 8);   // metres per pixel
        const a = (v.a ?? Lm / 2) / mpp, b = (v.b ?? Lm / 2) / mpp, cc = (v.c ?? Bm / 2) / mpp, d = (v.d ?? Bm / 2) / mpp;
        g.save(); g.translate(p.x, p.y); g.rotate((hdg * Math.PI) / 180);
        g.beginPath(); g.moveTo(-cc, b); g.lineTo(-cc, -a + Bm / mpp * 0.6); g.lineTo((d - cc) / 2, -a); g.lineTo(d, -a + Bm / mpp * 0.6); g.lineTo(d, b); g.closePath();
        g.globalAlpha = 0.75; g.fill(); g.globalAlpha = 1; g.stroke(); g.restore();
      } else if (moving) {
        g.save(); g.translate(p.x, p.y); g.rotate((hdg! * Math.PI) / 180);
        g.beginPath(); g.moveTo(0, -r * 2.1); g.lineTo(r * 1.15, r * 1.3); g.lineTo(0, r * 0.6); g.lineTo(-r * 1.15, r * 1.3); g.closePath();
        g.fill(); g.stroke(); g.restore();
      } else { g.beginPath(); g.arc(p.x, p.y, r * 0.8, 0, Math.PI * 2); g.fill(); g.stroke(); }
      if (v.mmsi === selected) { g.beginPath(); g.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2); g.strokeStyle = dark() ? '#A78BFA' : '#6D28D9'; g.lineWidth = 2.5; g.stroke(); }
      if (z >= 11 && v.name) { g.fillStyle = dark() ? '#D5D9E5' : '#2A2E3A'; g.font = '600 10.5px Geist, system-ui, sans-serif'; g.fillText(v.name, p.x + r * 2.2, p.y - r); }
    }
  },
  hit(x: number, y: number) {
    let best: number | null = null, bd = 14 * 14;
    for (const p of (this._pts ?? []) as { x: number; y: number; mmsi: number }[]) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p.mmsi; } }
    return best;
  },
});
const ships = new (ShipLayer as unknown as new () => L.Layer & { redraw(): void; hit(x: number, y: number): number | null })();
ships.addTo(map);
map.on('click', (e: L.LeafletMouseEvent) => { const m = ships.hit(e.containerPoint.x, e.containerPoint.y); select(m); });
const tip = L.tooltip({ className: 'ship-tip', direction: 'top', offset: [0, -8] });
map.on('mousemove', (e: L.LeafletMouseEvent) => {
  const m = ships.hit(e.containerPoint.x, e.containerPoint.y), v = m ? fleet.map.get(m) : null;
  map.getContainer().style.cursor = v ? 'pointer' : '';
  if (v) tip.setLatLng([v.lat!, v.lon!]).setContent(esc(v.name || `MMSI ${v.mmsi}`)).addTo(map); else tip.remove();
});

/* ---------- filtering ---------- */
function visible() {
  const q = query.trim().toLowerCase();
  return fleet.list(region).filter((v) => !hidden.has(v.cat) && (!movingOnly || (v.sog ?? 0) > 0.5) &&
    (!q || (v.name ?? '').toLowerCase().includes(q) || String(v.mmsi).includes(q) || String(v.imo ?? '').includes(q) || (v.callSign ?? '').toLowerCase().includes(q)));
}

/* ---------- side panel ---------- */
function renderSide() {
  const all = fleet.list(region), vis = visible();
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.key, 0])) as Record<Category, number>;
  all.forEach((v) => counts[v.cat]++);
  CATEGORIES.forEach((c) => { const el = document.querySelector(`[data-n="${c.key}"]`); if (el) el.textContent = String(counts[c.key]); });
  const und = all.filter((v) => (v.sog ?? 0) > 0.5).length, anc = all.filter((v) => v.navStat === 1).length, moor = all.filter((v) => v.navStat === 5).length;
  $('[data-kpis]').innerHTML = `<div><b>${all.length}</b><span>vessels</span></div><div><b>${und}</b><span>under way</span></div><div><b>${anc}</b><span>at anchor</span></div><div><b>${moor}</b><span>moored</span></div>`;
  const sorted = vis.sort((a, b) => (a.name || '~').localeCompare(b.name || '~')).slice(0, 400);
  $('[data-list]').innerHTML = sorted.map((v) => `<li data-m="${v.mmsi}" class="${v.mmsi === selected ? 'sel' : ''}"><span class="sw" style="background:${catColour(v.cat)}"></span><span class="nm">${esc(v.name || `MMSI ${v.mmsi}`)}</span><small>${fmt(v.sog, 1)} kn</small></li>`).join('') +
    (vis.length > 400 ? `<li class="more"><small>${vis.length - 400} more — search to narrow the list</small></li>` : '');
}
$('[data-list]').addEventListener('click', (e) => { const li = (e.target as HTMLElement).closest('li[data-m]') as HTMLElement | null; if (li) { select(+li.dataset.m!, true); document.body.classList.remove('side-open'); } });
$<HTMLInputElement>('[data-q]').addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; refresh(); });
$<HTMLInputElement>('[data-moving]').addEventListener('change', (e) => { movingOnly = (e.target as HTMLInputElement).checked; refresh(); });
$('[data-cats]').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-cat]') as HTMLElement | null; if (!b) return;
  const k = b.dataset.cat as Category; hidden.has(k) ? hidden.delete(k) : hidden.add(k); b.setAttribute('aria-pressed', String(!hidden.has(k))); refresh();
});
$('[data-side-toggle]').addEventListener('click', () => document.body.classList.toggle('side-open'));
$<HTMLInputElement>('[data-seamarks]').addEventListener('change', (e) => { (e.target as HTMLInputElement).checked ? seamarks.addTo(map) : seamarks.remove(); attribution(); });

/* ---------- detail panel ---------- */
function spark(v: Vessel) {
  const t = v.track.filter((p) => p.sog != null); if (t.length < 3) return '<p class="vd-note">Speed history builds up while the page is open.</p>';
  const max = Math.max(1, ...t.map((p) => p.sog!)), W = 360, H = 56, t0 = t[0].t, t1 = t[t.length - 1].t || t0 + 1;
  const pts = t.map((p) => `${(((p.t - t0) / Math.max(1, t1 - t0)) * W).toFixed(1)},${(H - 4 - (p.sog! / max) * (H - 10)).toFixed(1)}`);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Speed history"><path class="area" d="M0,${H} L${pts.join(' L')} L${W},${H} Z"/><path d="M${pts.join(' L')}"/></svg><p class="vd-note">Speed over ground, ${t.length} points · max ${fmt(max, 1)} kn</p>`;
}
function renderDetail() {
  const box = $('[data-detail]');
  const v = selected != null ? fleet.map.get(selected) : undefined;
  if (!v || v.lat == null) { box.hidden = true; return; }
  box.hidden = false;
  const id = mmsiInfo(v.mmsi), L_ = length(v), B_ = beam(v), sim = !!v.simulated;
  const eta = v.eta ? v.eta.toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' UTC' : '—';
  const cell = (k: string, val: string) => `<div><span>${k}</span><b>${val}</b></div>`;
  const keep = box.querySelector('[data-wiki]')?.innerHTML;
  box.innerHTML = `
    <div class="vd-head"><div><h2>${esc(v.name || `MMSI ${v.mmsi}`)}</h2><p>${esc(shipTypeText(v.shipType))} · ${esc(id.country || 'flag unknown')}</p></div>
      <button type="button" class="icon-btn x" data-close aria-label="Close details">✕</button></div>
    <div class="vd-body">
      <div class="vd-badges">${sim ? '<span class="sim">SIMULATED</span>' : ''}<span>MMSI ${v.mmsi}</span>${v.imo ? `<span>IMO ${v.imo}${imoValid(v.imo) ? '' : ' (check digit fails)'}</span>` : ''}${v.callSign ? `<span>${esc(v.callSign)}</span>` : ''}${v.cls ? `<span>Class ${v.cls}</span>` : ''}</div>
      <div data-wiki>${keep ?? (sim || !imoValid(v.imo) ? '' : '<p class="vd-note">Looking up a free-licence photo and registry facts…</p>')}</div>
      <p class="vd-sec">Navigation</p>
      <div class="vd-grid">
        ${cell('Status', esc(v.navStat != null ? NAV_STATUS[v.navStat] : '—'))}${cell('Speed', `${fmt(v.sog, 1)} kn`)}
        ${cell('Course / heading', `${fmt(v.cog, 1)}° / ${v.heading ?? '—'}°`)}${cell('Rate of turn', v.rot != null ? `${v.rot}°/min` : '—')}
        ${cell('Latitude', fmtLat(v.lat!))}${cell('Longitude', fmtLon(v.lon!))}
        ${cell('Position', `${ago(v.t)}${v.posAcc ? ' · high acc.' : ''}`)}${cell('Destination', esc(v.destination || '—'))}
        ${cell('ETA', eta)}${cell('Draught', v.draught ? `${fmt(v.draught, 1)} m` : '—')}
      </div>
      <p class="vd-sec">Dimensions and drawing</p>
      <div class="vd-grid">${cell('Length', L_ ? `${L_} m` : '—')}${cell('Beam', B_ ? `${B_} m` : '—')}${cell('Antenna A / B', `${v.a ?? '—'} / ${v.b ?? '—'} m`)}${cell('Antenna C / D', `${v.c ?? '—'} / ${v.d ?? '—'} m`)}</div>
      ${vesselDrawing(v)}
      <p class="vd-sec">Speed</p>${spark(v)}
      <div class="vd-actions">
        <button type="button" data-follow>${follow ? 'Stop following' : 'Follow'}</button>
        <button type="button" data-track>${showTrack ? 'Hide track' : 'Show track'}</button>
        <button type="button" data-csv>Track CSV</button><button type="button" data-kml>Track KML</button>
        <button type="button" data-link>Copy link</button>
        <a href="/tools/cpa/?lat1=${v.lat!.toFixed(4)}&lon1=${v.lon!.toFixed(4)}&sog1=${v.sog ?? 0}&cog1=${v.cog ?? 0}">CPA with…</a>
      </div>
      <p class="vd-note">${sim ? 'Simulated vessel: names, positions and dimensions are invented for the demo.' : `Source: ${v.source === 'baltic' ? 'Fintraffic Digitraffic (CC BY 4.0)' : 'Norwegian Coastal Administration open AIS (NLOD 2.0)'} · AIS is broadcast by the ship and can be wrong, late or missing.`}</p>
    </div>`;
  if (!keep && !sim && v.imo && imoValid(v.imo)) loadWiki(v.imo, v.mmsi);
}
async function loadWiki(imo: number, mmsi: number) {
  const w = await wikiShip(imo);
  if (selected !== mmsi) return;
  const box = document.querySelector('[data-wiki]'); if (!box) return;
  if (!w) { box.innerHTML = '<p class="vd-note">No Wikidata entry for this IMO number — the drawing below is built from the ship\'s AIS dimensions.</p>'; return; }
  const row = (k: string, x?: string) => (x ? `<div><span>${k}</span><b>${esc(x)}</b></div>` : '');
  const ph = w.photo ? `<figure class="vd-photo"><img src="${esc(w.photo.thumb)}" alt="${esc(w.label ?? 'Vessel')}" loading="lazy" referrerpolicy="no-referrer" /><figcaption>Photo: ${esc(w.photo.author)} · <a href="${esc(w.photo.licenceUrl ?? w.photo.page)}" target="_blank" rel="noopener">${esc(w.photo.licence)}</a> · <a href="${esc(w.photo.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></figcaption></figure>` : '<p class="vd-note">No free-licence photo found for this ship.</p>';
  const facts = [row('Built', w.built), row('Builder', w.builder), row('Operator', w.operator), row('Owner', w.owner), row('Flag (registry)', w.flag), row('Home port', w.homePort), row('Gross tonnage', w.gt), row('Length (registry)', w.length ? `${w.length} m` : ''), row('Class', w.vesselClass), row('Status', w.status)].join('');
  box.innerHTML = ph + (facts ? `<p class="vd-sec">Registry facts</p><div class="vd-grid">${facts}</div>` : '') +
    `<p class="vd-note">${w.description ? esc(w.description) + ' · ' : ''}<a href="${esc(w.item)}" target="_blank" rel="noopener">Wikidata</a>${w.article ? ` · <a href="${esc(w.article)}" target="_blank" rel="noopener">Wikipedia</a>` : ''}</p>`;
}
$('[data-detail]').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button'); if (!t) return;
  const v = selected != null ? fleet.map.get(selected) : undefined; if (!v) return;
  if (t.matches('[data-close]')) select(null);
  else if (t.matches('[data-follow]')) { follow = !follow; if (follow) map.panTo([v.lat!, v.lon!]); renderDetail(); }
  else if (t.matches('[data-track]')) { showTrack = !showTrack; drawTrack(); renderDetail(); }
  else if (t.matches('[data-csv]')) download(`${(v.name || v.mmsi).toString().replace(/\W+/g, '_')}-track.csv`, 'text/csv', 'time_utc,lat,lon,sog_kn\n' + v.track.map((p) => `${new Date(p.t).toISOString()},${p.lat.toFixed(6)},${p.lon.toFixed(6)},${p.sog ?? ''}`).join('\n'));
  else if (t.matches('[data-kml]')) download(`${(v.name || v.mmsi).toString().replace(/\W+/g, '_')}-track.kml`, 'application/vnd.google-earth.kml+xml',
    `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(v.name || v.mmsi)}</name><Placemark><name>Track</name><LineString><tessellate>1</tessellate><coordinates>${v.track.map((p) => `${p.lon},${p.lat},0`).join(' ')}</coordinates></LineString></Placemark></Document></kml>`);
  else if (t.matches('[data-link]')) { const u = new URL(location.href); u.search = `?r=${region}&mmsi=${v.mmsi}`; navigator.clipboard?.writeText(u.toString()).then(() => { t.textContent = 'Link copied'; }, () => history.replaceState(null, '', u)); }
});
function download(name: string, type: string, body: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function drawTrack() {
  trackLayer.clearLayers();
  const v = selected != null ? fleet.map.get(selected) : undefined;
  if (!v || !showTrack || v.track.length < 2) return;
  L.polyline(v.track.map((p) => [p.lat, p.lon] as [number, number]), { color: dark() ? '#A78BFA' : '#6D28D9', weight: 2.5, opacity: 0.85, interactive: false }).addTo(trackLayer);
}
function select(m: number | null, pan = false) {
  if (m !== selected) { selected = m; follow = false; const box = document.querySelector('[data-wiki]'); if (box) box.remove(); }
  const v = m != null ? fleet.map.get(m) : undefined;
  if (v && pan) map.setView([v.lat!, v.lon!], Math.max(map.getZoom(), 10));
  const u = new URL(location.href); u.search = `?r=${region}${m ? `&mmsi=${m}` : ''}`; history.replaceState(null, '', u);
  renderDetail(); drawTrack(); ships.redraw(); renderSide();
}

/* ---------- port alerts (India simulation) ---------- */
const inPort = new Map<number, string | null>();
function portAlerts() {
  if (region !== 'india') return;
  for (const v of fleet.list('india')) {
    const p = PORTS.find((x) => greatCircle(v.lat!, v.lon!, x.lat, x.lon).d <= x.r)?.name ?? null;
    const was = inPort.get(v.mmsi);
    if (was !== undefined && was !== p) toast(p ? `${v.name} entered ${p}` : `${v.name} left ${was}`);
    inPort.set(v.mmsi, p);
  }
}
function toast(msg: string) {
  const box = $('[data-toasts]'); const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; box.appendChild(t);
  setTimeout(() => t.remove(), 4500); while (box.children.length > 3) box.firstChild!.remove();
}

/* ---------- status, attribution, refresh ---------- */
function showStatus(s: FeedStatus) {
  const el = $('[data-status]'); el.className = `status ${s.state}`;
  $('[data-status-text]').textContent = `${s.msg}${s.count != null ? ` · ${s.count} vessels` : ''}${s.rate ? ` · ${Math.round(s.rate)} msg/s` : ''}${s.updated ? ` · ${new Date(s.updated).toLocaleTimeString('en-GB')}` : ''}`;
}
function attribution() {
  $('[data-attr]').innerHTML = `${REGIONS[region].attr} · Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>${map.hasLayer(seamarks) ? ' · Sea marks © <a href="https://openseamap.org" target="_blank" rel="noopener">OpenSeaMap</a> (CC BY-SA)' : ''} · Photos: Wikimedia Commons, credited per image`;
}
let pending = false;
function refresh() {
  if (pending) return; pending = true;
  requestAnimationFrame(() => {
    pending = false; ships.redraw(); renderSide(); portAlerts();
    const v = selected != null ? fleet.map.get(selected) : undefined;
    if (v && follow) map.panTo([v.lat!, v.lon!], { animate: false });
    if (v && !document.querySelector('.detail:hover')) { renderDetail(); drawTrack(); }
  });
}
for (const f of Object.values(feeds)) f.onStatus((s) => { if (f.source === region) { showStatus(s); refresh(); } });

const rawBox = document.querySelector<HTMLElement>('[data-raw-log]'); let rawLines: string[] = []; let rawT = 0;
(feeds.norway as NorwayFeed).onRaw = (ln) => {
  rawLines.push(ln); if (rawLines.length > 60) rawLines = rawLines.slice(-60);
  if (rawBox && Date.now() - rawT > 1000 && (rawBox.closest('details') as HTMLDetailsElement)?.open) { rawT = Date.now(); rawBox.textContent = rawLines.join('\n'); }
};

function setRegion(r: Source, first = false) {
  feeds[region].stop(); region = r; if (!first) { selected = null; renderDetail(); trackLayer.clearLayers(); }
  document.querySelectorAll<HTMLElement>('[data-region]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.region === r)));
  $('[data-sim-note]').hidden = r !== 'india'; $('[data-raw]').hidden = r !== 'norway';
  r === 'india' ? indiaLayer.addTo(map) : indiaLayer.remove();
  if (!first) map.setView(REGIONS[r].center, REGIONS[r].zoom);
  const u = new URL(location.href); u.search = `?r=${r}${selected ? `&mmsi=${selected}` : ''}`; history.replaceState(null, '', u);
  attribution(); showStatus(feeds[r].status); feeds[r].start(); refresh();
}
document.querySelectorAll<HTMLElement>('[data-region]').forEach((b) => b.addEventListener('click', () => setRegion(b.dataset.region as Source)));

// theme
document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
  const next = dark() ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('aispulse-theme', next); } catch { /* storage unavailable */ }
  base.remove(); base = L.tileLayer(`https://{s}.basemaps.cartocdn.com/${dark() ? 'dark_all' : 'light_all'}/{z}/{x}/{y}{r}.png`, { subdomains: 'abcd', maxZoom: 19 }).addTo(map); base.bringToBack();
  refresh();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') select(null); });
document.addEventListener('visibilitychange', () => { document.hidden ? feeds[region].stop() : feeds[region].start(); });

setRegion(region, true);
if (selected) { const t = setInterval(() => { const v = fleet.map.get(selected!); if (v?.lat != null) { clearInterval(t); select(selected, true); } }, 1000); setTimeout(() => clearInterval(t), 60_000); }
setInterval(refresh, 5000);
