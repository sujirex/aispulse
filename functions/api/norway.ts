/**
 * Streams the Norwegian Coastal Administration's open AIS feed (NLOD licence) to the browser.
 * The feed is a raw TCP stream (153.44.253.27:5631, IEC 62320-1 NMEA with tag blocks). Browsers cannot open TCP,
 * so this function opens the socket and pipes it as text for up to WINDOW_MS; the page reconnects.
 * No parsing here — decoding happens in the browser, which keeps CPU time on the Worker near zero.
 */
import { connect } from 'cloudflare:sockets';

const HOST = '153.44.253.27', PORT = 5631, WINDOW_MS = 25_000;
const ALLOWED = /^(aispulse\.sujikumar\.com|([a-z0-9-]+\.)?aispulse[a-z0-9-]*\.pages\.dev|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/;

interface Ctx { request: Request; waitUntil(p: Promise<unknown>): void }

export const onRequestGet = async ({ request, waitUntil }: Ctx) => {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
  if (!ALLOWED.test(url.host) || (origin && new URL(origin).host !== url.host) || (site && site !== 'same-origin')) {
    return new Response('Forbidden', { status: 403 });
  }
  let socket;
  try {
    socket = connect({ hostname: HOST, port: PORT });
    await socket.opened;
  } catch {
    return new Response('Upstream AIS feed unreachable', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
  const s = socket;
  waitUntil(new Promise<void>((res) => setTimeout(() => { s.close().catch(() => {}); res(); }, WINDOW_MS)));
  return new Response(s.readable, {
    headers: {
      'Content-Type': 'text/plain; charset=us-ascii',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Source': 'Norwegian Coastal Administration open AIS (NLOD)',
    },
  });
};
