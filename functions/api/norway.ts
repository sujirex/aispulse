/**
 * Norway live AIS via the BarentsWatch Live AIS API (Norwegian Coastal Administration open AIS data, NLOD 2.0).
 * Needs a free BarentsWatch AIS client. Set two encrypted variables on the Cloudflare Pages project:
 *   BW_CLIENT_ID      e.g. you@example.com:aispulse
 *   BW_CLIENT_SECRET  the secret chosen when the client was created
 * The function swaps them for an access token (cached per isolate), fetches the latest position of every
 * vessel, compacts it and caches the result at the edge for 60 s, so BarentsWatch sees at most one call
 * per minute per data centre however many people have the page open.
 */

interface Env { BW_CLIENT_ID?: string; BW_CLIENT_SECRET?: string }
interface Ctx { request: Request; env: Env; waitUntil(p: Promise<unknown>): void }

const TOKEN_URL = 'https://id.barentswatch.no/connect/token';
const LATEST_URL = 'https://live.ais.barentswatch.no/v1/latest/combined';
const TTL = 60;
const ALLOWED = /^(aispulse\.sujikumar\.com|([a-z0-9-]+\.)?aispulse[a-z0-9-]*\.pages\.dev|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/;

let token: { value: string; exp: number } | null = null;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });

async function getToken(env: Env): Promise<string> {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const body = new URLSearchParams({ client_id: env.BW_CLIENT_ID!, client_secret: env.BW_CLIENT_SECRET!, scope: 'ais', grant_type: 'client_credentials' });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!r.ok) throw new Error(`token ${r.status}`);
  const t = await r.json() as { access_token: string; expires_in?: number };
  token = { value: t.access_token, exp: Date.now() + (t.expires_in ?? 3600) * 1000 };
  return token.value;
}

type Row = Record<string, unknown>;
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
const pick = (r: Row, ...k: string[]) => { for (const key of k) if (r[key] != null) return r[key]; return null; };

/** ETA "MMDDHHmm" → AIS packed form (month<<16 | day<<11 | hour<<6 | minute), which the page already decodes. */
function packEta(x: unknown): number | null {
  const s = str(x); if (!s || !/^\d{8}$/.test(s)) return null;
  const mo = +s.slice(0, 2), d = +s.slice(2, 4), h = +s.slice(4, 6), mi = +s.slice(6, 8);
  return (mo << 16) | (d << 11) | (h << 6) | mi;
}

/** Compact row: [mmsi, lat, lon, sog, cog, heading, navStat, t, name, shipType, callSign, imo, destination, eta, A, B, C, D, draught, class] */
function compact(r: Row) {
  const lat = num(r.latitude), lon = num(r.longitude), mmsi = num(r.mmsi);
  if (lat == null || lon == null || mmsi == null) return null;
  const t = Date.parse(String(pick(r, 'msgtime', 'msgTime') ?? '')) || null;
  let draught = num(r.draught); if (draught != null && draught > 30) draught = draught / 10;
  return [mmsi, lat, lon, num(r.speedOverGround), num(r.courseOverGround), num(r.trueHeading), num(pick(r, 'navigationalStatus', 'navigationStatus')), t,
    str(r.name), num(r.shipType), str(r.callSign), num(pick(r, 'imoNumber', 'imo')), str(r.destination), packEta(r.eta),
    num(r.dimensionA), num(r.dimensionB), num(r.dimensionC), num(r.dimensionD), draught, str(r.reportClass)];
}

export const onRequestGet = async ({ request, env, waitUntil }: Ctx) => {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
  if (!ALLOWED.test(url.host) || (origin && new URL(origin).host !== url.host) || (site && site !== 'same-origin')) return json({ error: 'forbidden' }, 403);
  if (!env.BW_CLIENT_ID || !env.BW_CLIENT_SECRET) return json({ error: 'not-configured', message: 'BarentsWatch client not set on the server' }, 200);

  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${url.origin}/api/norway#latest`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Cache': 'HIT' } });

  try {
    let tok = await getToken(env);
    let r = await fetch(`${LATEST_URL}?modelType=Full`, { headers: { Authorization: `Bearer ${tok}` } });
    if (r.status === 401) { token = null; tok = await getToken(env); r = await fetch(`${LATEST_URL}?modelType=Full`, { headers: { Authorization: `Bearer ${tok}` } }); }
    if (r.status === 400) r = await fetch(LATEST_URL, { headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) return json({ error: 'upstream', message: `BarentsWatch ${r.status}` }, 200);
    const rows = await r.json() as Row[];
    const out = JSON.stringify({ updated: Date.now(), vessels: rows.map(compact).filter(Boolean) });
    waitUntil(cache.put(key, new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL}` } })));
    return new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Cache': 'MISS' } });
  } catch (e) {
    return json({ error: 'upstream', message: e instanceof Error ? e.message : 'network' }, 200);
  }
};
