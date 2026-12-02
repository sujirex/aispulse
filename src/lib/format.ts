import type { Values } from '../calculators/types';

/** Indian digit grouping, fixed decimals: f(954631.2, 0) → "9,54,631" */
export const f = (x: number, d = 1) =>
  isFinite(x) ? x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';

/** Value from the form: a finite number or null */
export const num = (v: Values[string]) => (typeof v === 'number' && isFinite(v) ? v : null);

export const deg = (rad: number) => (rad * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;
