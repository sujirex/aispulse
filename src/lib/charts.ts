/** Small XY chart builder for diagrams (pump curves, pressure traces). Returns SVG fragments. */
import { esc } from './svg';

const n = (x: number) => (Math.round(x * 10) / 10).toString();

export interface Axes { x0: number; y0: number; w: number; h: number; xmax: number; ymax: number; xmin?: number; ymin?: number }
export function nice(max: number) {
  if (!(max > 0) || !isFinite(max)) return 1;
  const p = 10 ** Math.floor(Math.log10(max)), m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
export const sx = (a: Axes, x: number) => a.x0 + ((x - (a.xmin ?? 0)) / (a.xmax - (a.xmin ?? 0))) * a.w;
export const sy = (a: Axes, y: number) => a.y0 + a.h - ((y - (a.ymin ?? 0)) / (a.ymax - (a.ymin ?? 0))) * a.h;

/** Axes with 5 gridlines each way and labels */
export function axes(a: Axes, xl: string, yl: string, fmt = (v: number) => String(Math.round(v * 100) / 100), yfmt = fmt) {
  let s = '';
  for (let i = 0; i <= 5; i++) {
    const xv = (a.xmin ?? 0) + ((a.xmax - (a.xmin ?? 0)) * i) / 5, yv = (a.ymin ?? 0) + ((a.ymax - (a.ymin ?? 0)) * i) / 5;
    const X = sx(a, xv), Y = sy(a, yv);
    s += `<line x1="${n(X)}" y1="${n(a.y0)}" x2="${n(X)}" y2="${n(a.y0 + a.h)}" class="grid"/>`;
    s += `<line x1="${n(a.x0)}" y1="${n(Y)}" x2="${n(a.x0 + a.w)}" y2="${n(Y)}" class="grid"/>`;
    s += `<text x="${n(X)}" y="${n(a.y0 + a.h + 15)}" class="cap mid">${esc(fmt(xv))}</text>`;
    s += `<text x="${n(a.x0 - 6)}" y="${n(Y + 4)}" class="cap end">${esc(yfmt(yv))}</text>`;
  }
  s += `<rect x="${n(a.x0)}" y="${n(a.y0)}" width="${n(a.w)}" height="${n(a.h)}" class="frame"/>`;
  s += `<text x="${n(a.x0 + a.w)}" y="${n(a.y0 + a.h + 30)}" class="cap end">${esc(xl)}</text>`;
  s += `<text x="${n(a.x0)}" y="${n(a.y0 - 8)}" class="cap">${esc(yl)}</text>`;
  return s;
}

/** Polyline of a function sampled over [x1, x2] */
export function plot(a: Axes, f: (x: number) => number, x1: number, x2: number, cls: string, steps = 60) {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = x1 + ((x2 - x1) * i) / steps, y = f(x);
    if (!isFinite(y)) continue;
    const Y = Math.min(a.y0 + a.h, Math.max(a.y0, sy(a, y)));
    pts.push(`${n(sx(a, x))},${n(Y)}`);
  }
  return pts.length > 1 ? `<polyline points="${pts.join(' ')}" class="${cls}"/>` : '';
}

export function pts(a: Axes, list: [number, number][], cls: string) {
  return `<polyline points="${list.map(([x, y]) => `${n(sx(a, x))},${n(sy(a, y))}`).join(' ')}" class="${cls}"/>`;
}
