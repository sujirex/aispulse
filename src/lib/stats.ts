/** Traffic analytics for one region: pure functions over the vessel list, so they can be tested without a feed. */
import { type Vessel, length } from './ais/model';
import { CATEGORIES, NAV_STATUS, mmsiInfo, type Category } from './ais/codes';

export interface Bin { label: string; n: number; key?: string }
export interface Cell { lat: number; lon: number; n: number; moving: number }
export interface Stats {
  total: number; fresh: number; moving: number; anchored: number; moored: number;
  classA: number; classB: number; classUnknown: number;
  withImo: number; withDims: number; withDest: number;
  meanSog: number | null; medianSog: number | null; medianAgeMin: number | null;
  byCat: (Bin & { key: Category })[]; byNav: Bin[]; speed: Bin[]; lengths: Bin[]; flags: Bin[]; age: Bin[];
  grid: { cells: Cell[]; step: number; lat0: number; lat1: number; lon0: number; lon1: number; max: number };
}

export const MOVING_KN = 0.5;
export const SPEED_EDGES = [0.5, 3, 6, 9, 12, 15, 18, 22, 30];          // kn; last bin is "30+"
export const LENGTH_EDGES = [0, 20, 50, 100, 150, 200, 250, 300];       // m; last bin is "300+"
export const AGE_EDGES = [0, 2, 5, 10, 30, 60, 180];                     // minutes; last bin is "180+"
const STALE_MIN = 30;

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Histogram over [edges[0], edges[1]) … [edges[n-1], ∞). Values below edges[0] are ignored. */
export function histogram(values: number[], edges: number[], unit = '') {
  const bins: Bin[] = edges.map((e, i) => ({ label: i < edges.length - 1 ? `${e}–${edges[i + 1]}${unit}` : `${e}${unit}+`, n: 0 }));
  for (const v of values) {
    if (!(v >= edges[0])) continue;
    let i = edges.length - 1;
    while (i > 0 && v < edges[i]) i--;
    bins[i].n++;
  }
  return bins;
}

/** Pick a grid step (degrees) giving at most ~24 columns over the occupied box */
export function gridStep(span: number) {
  for (const s of [0.05, 0.1, 0.25, 0.5, 1, 2, 5]) if (span / s <= 24) return s;
  return 10;
}

export function computeStats(list: Vessel[], now = Date.now()): Stats {
  const v = list.filter((x) => x.lat != null && x.lon != null);
  const moving = v.filter((x) => (x.sog ?? 0) > MOVING_KN);
  const sogs = moving.map((x) => x.sog!).filter((s) => s < 60);
  const ages = v.filter((x) => x.t).map((x) => Math.max(0, (now - x.t!) / 60_000));

  const cat = new Map<Category, number>();
  for (const x of v) cat.set(x.cat, (cat.get(x.cat) ?? 0) + 1);
  const nav = new Map<number, number>();
  for (const x of v) if (x.navStat != null && x.navStat !== 15) nav.set(x.navStat, (nav.get(x.navStat) ?? 0) + 1);
  const flag = new Map<string, number>();
  for (const x of v) { const c = mmsiInfo(x.mmsi).country; if (c && c !== 'Unknown') flag.set(c, (flag.get(c) ?? 0) + 1); }

  // density grid over the occupied box (2nd–98th percentile, so one stray position does not stretch it)
  const lats = v.map((x) => x.lat!).sort((a, b) => a - b), lons = v.map((x) => x.lon!).sort((a, b) => a - b);
  const q = (s: number[], p: number) => s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
  let grid: Stats['grid'] = { cells: [], step: 1, lat0: 0, lat1: 0, lon0: 0, lon1: 0, max: 0 };
  if (v.length) {
    const lat0 = q(lats, 0.02), lat1 = q(lats, 0.98), lon0 = q(lons, 0.02), lon1 = q(lons, 0.98);
    const step = gridStep(Math.max(lat1 - lat0, lon1 - lon0, 0.05));
    const L0 = Math.floor(lat0 / step) * step, L1 = Math.ceil(lat1 / step) * step || L0 + step;
    const G0 = Math.floor(lon0 / step) * step, G1 = Math.ceil(lon1 / step) * step || G0 + step;
    const cells = new Map<string, Cell>();
    for (const x of v) {
      if (x.lat! < L0 || x.lat! > L1 || x.lon! < G0 || x.lon! > G1) continue;
      const la = Math.min(L1 - step, Math.floor(x.lat! / step) * step), lo = Math.min(G1 - step, Math.floor(x.lon! / step) * step);
      const k = `${la.toFixed(3)},${lo.toFixed(3)}`;
      const c = cells.get(k) ?? { lat: +la.toFixed(3), lon: +lo.toFixed(3), n: 0, moving: 0 };
      c.n++; if ((x.sog ?? 0) > MOVING_KN) c.moving++;
      cells.set(k, c);
    }
    const list2 = [...cells.values()];
    grid = { cells: list2, step, lat0: +L0.toFixed(3), lat1: +L1.toFixed(3), lon0: +G0.toFixed(3), lon1: +G1.toFixed(3), max: Math.max(0, ...list2.map((c) => c.n)) };
  }

  return {
    total: v.length,
    fresh: ages.filter((a) => a < STALE_MIN).length,
    moving: moving.length,
    anchored: v.filter((x) => x.navStat === 1).length,
    moored: v.filter((x) => x.navStat === 5).length,
    classA: v.filter((x) => x.cls === 'A').length,
    classB: v.filter((x) => x.cls === 'B').length,
    classUnknown: v.filter((x) => !x.cls).length,
    withImo: v.filter((x) => x.imo).length,
    withDims: v.filter((x) => length(x) != null).length,
    withDest: v.filter((x) => x.destination).length,
    meanSog: sogs.length ? sogs.reduce((a, b) => a + b, 0) / sogs.length : null,
    medianSog: median(sogs),
    medianAgeMin: median(ages),
    byCat: CATEGORIES.map((c) => ({ key: c.key, label: c.label, n: cat.get(c.key) ?? 0 })),
    byNav: [...nav.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: String(k), label: NAV_STATUS[k] ?? `Status ${k}`, n })),
    speed: histogram(sogs, SPEED_EDGES),
    lengths: histogram(v.map(length).filter((x): x is number => x != null), LENGTH_EDGES),
    flags: [...flag.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([label, n]) => ({ label, n })),
    age: histogram(ages, AGE_EDGES),
    grid,
  };
}
