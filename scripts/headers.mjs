/**
 * Post-build: writes dist/_headers for Cloudflare Pages.
 * The Content-Security-Policy allows only same-origin scripts plus the exact inline scripts
 * Astro emitted (by SHA-256 hash), so injected script cannot run even if markup is ever tainted.
 * Run automatically by `npm run build`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
const html = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith('.html') && html.push(p); } };
walk(DIST);

const hashes = new Set();
for (const file of html) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type="application\/(ld\+)?json"/.test(m[1])) continue;
    hashes.add(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  }
  if (/\son[a-z]+="/i.test(src)) throw new Error(`Inline event handler in ${file} — blocked by CSP, use addEventListener`);
}

// Cloudflare Web Analytics (if turned on for the project) injects its beacon; allow just that.
const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].join(' ')} https://static.cloudflareinsights.com`,
  "style-src 'self' 'unsafe-inline'",           // Leaflet and diagram style attributes
  "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://tiles.openseamap.org https://upload.wikimedia.org https://thumb.wikimedia.org",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com https://meri.digitraffic.fi https://query.wikidata.org https://commons.wikimedia.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const out = `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin
  Strict-Transport-Security: max-age=31536000

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/fonts/*
  Cache-Control: public, max-age=31536000, immutable

/api/*
  Cache-Control: no-store

/manifest.webmanifest
  Content-Type: application/manifest+json
`;
writeFileSync(join(DIST, '_headers'), out);

// sitemap.xml: every page except the 404
const site = 'https://aispulse.sujikumar.com';
const today = new Date().toISOString().slice(0, 10);
const urls = html.map((f) => f.slice(DIST.length + 1).replace(/\\/g, '/')).filter((f) => f !== '404.html').sort()
  .map((f) => `  <url><loc>${site}/${f.replace(/index\.html$/, '')}</loc><lastmod>${today}</lastmod></url>`);
writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
console.log(`_headers + sitemap.xml written: ${html.length} pages, ${hashes.size} inline script hash(es)`);
