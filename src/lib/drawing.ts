/**
 * To-scale vessel drawing from AIS dimensions: plan view (antenna reference point A/B/C/D) and a profile
 * with the draught. Hull and superstructure shapes are generic by ship category — the outline is
 * illustrative, the dimensions are the vessel's own AIS values.
 */
import type { Vessel } from './ais/model';
import { catColour } from './ais/codes';

const n = (x: number) => (Math.round(x * 10) / 10).toString();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function vesselDrawing(v: Vessel) {
  const A = v.a ?? 0, B = v.b ?? 0, C = v.c ?? 0, D = v.d ?? 0;
  const L = A + B, W = C + D;
  if (L <= 0 || W <= 0) {
    return `<svg class="vd" viewBox="0 0 640 120" role="img" aria-label="No dimensions"><text x="320" y="64" class="cap mid">This vessel has not broadcast its dimensions</text></svg>`;
  }
  const col = catColour(v.cat), Wpx = 600, x0 = 20;
  const s = Math.min((Wpx - 120) / L, 110 / W);   // px per metre (same scale both ways)
  const planH = Math.max(18, W * s), py = 40;     // plan view top
  const yMid = py + planH / 2;
  const bowL = Math.min(L * 0.16, W * 1.6);       // length of bow taper
  // plan outline (bow to the right)
  const xs = x0 + 20, xe = xs + L * s, xb = xe - bowL * s;
  const plan = `M${n(xs)} ${n(py + planH * 0.08)} Q${n(xs - 4)} ${n(yMid)} ${n(xs)} ${n(py + planH * 0.92)} L${n(xb)} ${n(py + planH)} Q${n(xe - bowL * s * 0.25)} ${n(py + planH * 0.95)} ${n(xe)} ${n(yMid)} Q${n(xe - bowL * s * 0.25)} ${n(py + planH * 0.05)} ${n(xb)} ${n(py)} Z`;
  // antenna point: A from bow, C from port (port side = top when bow points right)
  const ax = xe - A * s, ay = py + C * s * (planH / (W * s));
  let svg = `<path d="${plan}" class="vd-hull" style="--vc:${col}"/>`;
  svg += `<line x1="${n(xs)}" y1="${n(yMid)}" x2="${n(xe)}" y2="${n(yMid)}" class="vd-cl"/>`;
  svg += `<circle cx="${n(ax)}" cy="${n(ay)}" r="5" class="vd-ant"/>`;
  // dimension lines
  const dim = (x1: number, y1: number, x2: number, y2: number, t: string, vertical = false) =>
    `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" class="vd-dim" marker-start="url(#vda)" marker-end="url(#vda)"/>` +
    (vertical ? `<text x="${n(x1 + 6)}" y="${n((y1 + y2) / 2 + 4)}" class="vd-t">${esc(t)}</text>` : `<text x="${n((x1 + x2) / 2)}" y="${n(y1 - 5)}" class="vd-t mid">${esc(t)}</text>`);
  svg += dim(ax, py - 14, xe, py - 14, `A ${A} m`) + dim(xs, py - 14, ax, py - 14, `B ${B} m`);
  svg += dim(xe + 14, py, xe + 14, ay, `C ${C}`, true) + dim(xe + 14, ay, xe + 14, py + planH, `D ${D}`, true);
  svg += `<text x="${n(xs)}" y="${n(py + planH + 16)}" class="vd-cap">PLAN · port side up · bow → · ● AIS position reference</text>`;
  // profile
  const T = v.draught ?? 0, dep = Math.max(W * 0.5, L * 0.06, T * 1.5, 1.5);
  const H = Math.min(34, Math.max(8, dep * s * 0.9));
  const supMax = v.cat === 'pleasure' ? H * 3 : v.cat === 'fishing' ? H * 2 : v.cat === 'tug' ? H * 1.7 : H * 2.1;
  const top = py + planH + 34 + supMax, keel = top + dep * s;
  const hullTop = top;
  let prof = `<path d="M${n(xs)} ${n(hullTop)} L${n(xe)} ${n(hullTop - 3)} L${n(xe - bowL * s * 0.35)} ${n(keel)} L${n(xs + 6)} ${n(keel)} L${n(xs)} ${n(keel - (keel - hullTop) * 0.3)} Z" class="vd-hull" style="--vc:${col}"/>`;
  // superstructure by category
  const block = (fx: number, fw: number, h: number) => `<rect x="${n(xs + fx * L * s)}" y="${n(hullTop - h)}" width="${n(fw * L * s)}" height="${n(h)}" class="vd-sup"/>`;
  if (v.cat === 'passenger') prof += block(0.08, 0.72, H * 1.1) + block(0.15, 0.55, H * 1.6);
  else if (v.cat === 'tug') prof += block(0.35, 0.3, H * 1.2) + block(0.42, 0.14, H * 1.7);
  else if (v.cat === 'fishing') prof += block(0.45, 0.25, H * 1.1) + `<line x1="${n(xs + 0.15 * L * s)}" y1="${n(hullTop)}" x2="${n(xs + 0.2 * L * s)}" y2="${n(hullTop - H * 2)}" class="vd-mast"/>`;
  else if (v.cat === 'pleasure') prof += `<line x1="${n(xs + 0.55 * L * s)}" y1="${n(hullTop)}" x2="${n(xs + 0.55 * L * s)}" y2="${n(hullTop - H * 3)}" class="vd-mast"/>` + block(0.4, 0.2, H * 0.4);
  else prof += block(0.04, 0.14, H * 1.6) + block(0.06, 0.1, H * 2.1);          // cargo / tanker / other: aft accommodation
  if (v.cat === 'cargo') prof += block(0.22, 0.62, H * 0.6);
  // waterline and draught
  if (T > 0) {
    const dwl = keel - T * s;
    prof += `<line x1="${n(x0)}" y1="${n(dwl)}" x2="${n(xe + 30)}" y2="${n(dwl)}" class="vd-wl"/>`;
    prof += `<line x1="${n(xe + 22)}" y1="${n(dwl)}" x2="${n(xe + 22)}" y2="${n(keel)}" class="vd-dim" marker-start="url(#vda)" marker-end="url(#vda)"/><text x="${n(xe + 28)}" y="${n((dwl + keel) / 2 + 4)}" class="vd-t">T ${T.toFixed(1)} m</text>`;
  }
  prof += `<line x1="${n(xs)}" y1="${n(keel + 16)}" x2="${n(xe)}" y2="${n(keel + 16)}" class="vd-dim" marker-start="url(#vda)" marker-end="url(#vda)"/><text x="${n((xs + xe) / 2)}" y="${n(keel + 30)}" class="vd-t mid">Length ${L} m · beam ${W} m</text>`;
  // scale bar
  const step = L > 200 ? 50 : L > 80 ? 20 : L > 30 ? 10 : 5, sb = step * s, sy0 = keel + 48;
  prof += `<rect x="${n(xs)}" y="${n(sy0)}" width="${n(sb)}" height="5" class="vd-sb"/><text x="${n(xs + sb + 6)}" y="${n(sy0 + 6)}" class="vd-cap">${step} m</text>`;
  prof += `<text x="${n(xs + sb + 60)}" y="${n(sy0 + 6)}" class="vd-cap">PROFILE · outline is generic for the ship type, dimensions are to scale</text>`;
  const Htot = sy0 + 20;
  return `<svg class="vd" viewBox="0 0 ${Wpx + 40} ${n(Htot)}" role="img" aria-label="To-scale plan and profile: ${L} by ${W} metres"><defs><marker id="vda" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="vd-ah"/></marker></defs>${svg}${prof}</svg>`;
}
