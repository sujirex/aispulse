/**
 * Community live AIS for regions without an open government feed, from Open Waters AIS (openwaters.io),
 * a free network combining AISHub, aisstream.io and volunteer receivers. Free for personal, non-commercial use.
 * Optional encrypted Pages variable OW_TOKEN (a free personal token) raises Open Waters' limits.
 * Regions are fixed here (never taken from the client); each is fetched at most once a minute per data centre.
 */

interface Env { OW_TOKEN?: string }
interface Ctx { request: Request; env: Env; waitUntil(p: Promise<unknown>): void }

/** [minLat, minLon, maxLat, maxLon]; each under Open Waters' anonymous 100 sq° limit */
const BOXES: Record<string, [number, number, number, number]> = {
  'india-west': [17.5, 66.5, 23.6, 73.5],
  gulf: [23.5, 49.5, 27.5, 57.5],
  singapore: [0.5, 102.5, 2.0, 105.0],
  'us-east': [39.5, -75.0, 41.5, -72.5],
};
const API = 'https://ais.openwaters.io/v1/vessels';
const MAX_AGE = '3h';
const TTL = 60;
const ALLOWED = /^(aispulse\.sujikumar\.com|([a-z0-9-]+\.)?aispulse[a-z0-9-]*\.pages\.dev|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/;

const json = (body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });

type P = Record<string, unknown>;
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
/** Source label without station keys: "aishub", "aisstream", "station", "udp", "barentswatch", "digitraffic" */
const via = (x: unknown) => { const s = str(x); return s ? s.split(':')[0] : null; };

/** ETA as "MM-DD HH:mm", "MMDDHHmm" or ISO → AIS packed (month<<16 | day<<11 | hour<<6 | minute) */
function packEta(x: unknown): number | null {
  const s = str(x); if (!s) return null;
  let mo: number, d: number, h: number, mi: number;
  const m = s.match(/^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);                    // Open Waters: "MM-DD HH:mm" (UTC)
  if (m) { mo = +m[1]; d = +m[2]; h = +m[3]; mi = +m[4]; }
  else if (/^\d{8}$/.test(s)) { mo = +s.slice(0, 2); d = +s.slice(2, 4); h = +s.slice(4, 6); mi = +s.slice(6, 8); }
  else { const t = new Date(s); if (Number.isNaN(+t)) return null; mo = t.getUTCMonth() + 1; d = t.getUTCDate(); h = t.getUTCHours(); mi = t.getUTCMinutes(); }
  return (mo << 16) | (d << 11) | (h << 6) | mi;
}

/** Same row layout as /api/norway, plus the receiving source: [..., class, via] */
function compact(f: { geometry?: { coordinates?: [number, number] }; properties?: P }) {
  const p = f.properties ?? {}, c = f.geometry?.coordinates;
  const mmsi = num(p.mmsi); if (!c || mmsi == null) return null;
  const [lon, lat] = c; if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  const t = Date.parse(String(p.seen ?? '')) || null;
  let draught = num(p.draught); if (draught != null && draught > 30) draught = draught / 10;
  const navStat = typeof p.nav_status === 'number' ? p.nav_status : null;
  const type = typeof p.type === 'number' ? p.type : null;
  return [mmsi, lat, lon, num(p.sog), num(p.cog), num(p.heading), navStat, t, str(p.name), type, str(p.callsign), num(p.imo),
    str(p.destination), packEta(p.eta), num(p.to_bow), num(p.to_stern), num(p.to_port), num(p.to_starboard), draught,
    /ClassB/i.test(String(p.msg_type ?? '')) ? 'B' : /^(PositionReport|ShipStaticData)$/.test(String(p.msg_type ?? '')) ? 'A' : null, via(p.source)];
}

export const onRequestGet = async ({ request, env, waitUntil }: Ctx) => {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
  if (!ALLOWED.test(url.host) || (origin && new URL(origin).host !== url.host) || (site && site !== 'same-origin')) return json({ error: 'forbidden' });
  const r = url.searchParams.get('r') ?? '', box = BOXES[r];
  if (!box) return json({ error: 'unknown-region' });

  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${url.origin}/api/community?r=${r}#latest`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Cache': 'HIT' } });

  try {
    const headers: Record<string, string> = { Accept: 'application/geo+json, application/json', 'User-Agent': 'AISPulse (aispulse.sujikumar.com; non-commercial portfolio map)' };
    if (env.OW_TOKEN) headers.Authorization = `Bearer ${env.OW_TOKEN}`;
    const res = await fetch(`${API}?bbox=${box.join(',')}&max_age=${MAX_AGE}`, { headers });
    if (!res.ok) return json({ error: 'upstream', message: `Open Waters ${res.status}` });
    const j = await res.json() as { features?: { geometry?: { coordinates?: [number, number] }; properties?: P }[]; attribution?: Record<string, string>; truncated?: boolean };
    const vessels = (j.features ?? []).map(compact).filter(Boolean);
    const out = JSON.stringify({ updated: Date.now(), truncated: !!j.truncated, attribution: j.attribution ?? {}, vessels });
    waitUntil(cache.put(key, new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL}` } })));
    return new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Cache': 'MISS' } });
  } catch (e) {
    return json({ error: 'upstream', message: e instanceof Error ? e.message : 'network' });
  }
};
