/**
 * Tiny SVG builders for calculator diagrams. Everything returns markup strings so the same
 * function renders at build time (Astro) and on every input change (browser) and later Android.
 * Colours come from CSS classes in tokens.css (.dg …), so light/dark themes just work.
 */
import type { Callout } from '../calculators/types';

const n = (x: number) => (Math.round(x * 10) / 10).toString();
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function svg(w: number, h: number, label: string, body: string) {
  return `<svg class="dg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

/** Numbered callout bubble matching the input field chip */
export function tag(k: Callout, x: number, y: number) {
  return `<g class="tag t${k}"><circle cx="${n(x)}" cy="${n(y)}" r="9.5" class="k${k}"/><text x="${n(x)}" y="${n(y + 4)}">${k}</text></g>`;
}

export function text(x: number, y: number, s: string, cls = '') {
  return `<text x="${n(x)}" y="${n(y)}" class="${cls}">${esc(s)}</text>`;
}

export function line(x1: number, y1: number, x2: number, y2: number, cls = 'line') {
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" class="${cls}"/>`;
}

export function circle(cx: number, cy: number, r: number, cls: string) {
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(Math.max(r, 0.5))}" class="${cls}"/>`;
}

export function path(d: string, cls: string) { return `<path d="${d}" class="${cls}"/>`; }

export function poly(pts: [number, number][], cls: string) {
  return `<polygon points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" class="${cls}"/>`;
}

function head(x: number, y: number, ang: number, cls = 'arrowhead') {
  const a = 7, b = 3.2, c = Math.cos(ang), s = Math.sin(ang);
  return poly([[x, y], [x - a * c + b * s, y - a * s - b * c], [x - a * c - b * s, y - a * s + b * c]], cls);
}

/** Arrow from (x1,y1) to (x2,y2); kClass colours it with a callout colour */
export function arrow(x1: number, y1: number, x2: number, y2: number, k?: Callout) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const cls = k ? `k${k} stroke-only` : 'dim';
  return line(x1, y1, x2 - 5 * Math.cos(ang), y2 - 5 * Math.sin(ang), cls) + head(x2, y2, ang, k ? `k${k}` : 'arrowhead');
}

/** Dimension line with arrows both ends and a centred label; off = perpendicular offset of the label */
export function dim(x1: number, y1: number, x2: number, y2: number, label: string, off = -6) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const px = -Math.sin(ang) * off, py = Math.cos(ang) * off;
  let deg = (ang * 180) / Math.PI; if (deg > 90) deg -= 180; if (deg < -90) deg += 180;
  return line(x1, y1, x2, y2, 'dim') + head(x2, y2, ang) + head(x1, y1, ang + Math.PI) +
    `<text x="${n(mx + px)}" y="${n(my + py)}" class="mono mid" transform="rotate(${n(deg)} ${n(mx + px)} ${n(my + py)})">${esc(label)}</text>`;
}

/** Circular arc (centre, radius, angles in radians, SVG y-down) */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, cls: string) {
  const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0), x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0, sweep = a1 > a0 ? 1 : 0;
  return `<path d="M${n(x0)} ${n(y0)}A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(x1)} ${n(y1)}" class="${cls}"/>`;
}

/** Rotation arrow (speed) around a point */
export function spin(cx: number, cy: number, r: number, k: Callout, a0 = -2.4, a1 = -0.8) {
  const ex = cx + r * Math.cos(a1), ey = cy + r * Math.sin(a1);
  return arc(cx, cy, r, a0, a1, `k${k} stroke-only`) + head(ex, ey, a1 + Math.PI / 2, `k${k}`);
}

/**
 * Gear outline: z trapezoidal teeth between root radius rf and tip radius ra (schematic involute).
 * phase = angle (rad) of the centre of tooth 0. Teeth are drawn at the true count up to 160.
 */
export function gear(cx: number, cy: number, z: number, ra: number, rf: number, phase: number, cls = 'body') {
  const zz = Math.max(3, Math.min(Math.round(z), 160));
  const pitch = (2 * Math.PI) / zz;
  const tipHalf = pitch * 0.17, rootHalf = pitch * 0.30;
  let d = '';
  for (let i = 0; i < zz; i++) {
    const c = phase + i * pitch;
    const pts = [[rf, c - pitch / 2], [rf, c - rootHalf], [ra, c - tipHalf], [ra, c + tipHalf], [rf, c + rootHalf]] as const;
    pts.forEach(([r, a], j) => { d += `${i === 0 && j === 0 ? 'M' : 'L'}${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}`; });
  }
  return `<path d="${d}Z" class="${cls}"/>`;
}

/** Fit a drawing of real size (w × h mm) into a box (bw × bh px) → px per mm */
export const fit = (w: number, h: number, bw: number, bh: number) => Math.min(bw / Math.max(w, 1e-9), bh / Math.max(h, 1e-9));
