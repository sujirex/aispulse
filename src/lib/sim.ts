/**
 * India demo: simulated traffic on offshore sea lanes between Indian ports.
 * Not real ships — every vessel is flagged simulated and never looked up for photos or registry data.
 */
import { Fleet } from './ais/model';
import { greatCircle, travel } from './nav';

export const SIM_SPEEDUP = 20;

/* Sea-lane graph: nodes are offshore waypoints [lat, lon]; ports hang off the trunk. */
const N: Record<string, [number, number]> = {
  kandla: [22.98, 70.22], k1: [22.85, 69.95], k2: [22.7, 69.55], k3: [22.55, 69.1], w1: [22.0, 68.7], w2: [21.3, 69.2], w3: [20.6, 70.1],
  w4: [20.2, 71.3], g1: [20.4, 71.9], g2: [20.9, 72.35], hazira: [21.06, 72.56], g3: [21.35, 72.38], dahej: [21.66, 72.5], bhavnagar: [21.72, 72.3],
  w5: [19.8, 72.2], w6: [19.0, 72.55], mumbai: [18.93, 72.78], w7: [17.5, 72.9], w8: [16.0, 73.25], w9: [15.4, 73.55], mormugao: [15.42, 73.74],
  w10: [14.2, 74.05], w11: [12.9, 74.55], w12: [11.5, 75.3], w13: [10.0, 75.95], kochi: [9.98, 76.2], w14: [8.6, 76.55], s1: [7.7, 77.4],
  s2: [6.2, 79.0], s3: [5.6, 80.4], s4: [6.3, 81.9], s5: [7.8, 82.1], e1: [8.9, 81.6], e2: [10.3, 80.9], e3: [11.8, 80.3], e4: [13.1, 80.55],
  chennai: [13.1, 80.33], e5: [14.6, 80.4], e6: [15.8, 81.6], e7: [16.7, 82.6], e8: [17.6, 83.6], vizag: [17.68, 83.34], e9: [18.8, 84.9],
  e10: [19.9, 86.2], e11: [20.25, 86.95], paradip: [20.26, 86.73], e12: [21.05, 88.05], h1: [21.5, 88.0], h2: [21.8, 87.98], haldia: [22.0, 88.05],
  a1: [12.4, 85.0], a2: [11.8, 89.5], a3: [11.2, 92.3], a4: [11.25, 92.65], a5: [11.6, 92.85], portblair: [11.66, 92.76],
};
const E: [string, string][] = [
  ['kandla', 'k1'], ['k1', 'k2'], ['k2', 'k3'], ['k3', 'w1'], ['w1', 'w2'], ['w2', 'w3'], ['w3', 'w4'], ['w4', 'g1'], ['g1', 'g2'], ['g2', 'hazira'],
  ['g2', 'g3'], ['g3', 'dahej'], ['g3', 'bhavnagar'], ['w4', 'w5'], ['g1', 'w5'], ['w5', 'w6'], ['w6', 'mumbai'], ['w6', 'w7'], ['w7', 'w8'], ['w8', 'w9'],
  ['w9', 'mormugao'], ['w9', 'w10'], ['w10', 'w11'], ['w11', 'w12'], ['w12', 'w13'], ['w13', 'kochi'], ['w13', 'w14'], ['w14', 's1'], ['s1', 's2'],
  ['s2', 's3'], ['s3', 's4'], ['s4', 's5'], ['s5', 'e1'], ['e1', 'e2'], ['e2', 'e3'], ['e3', 'e4'], ['e4', 'chennai'], ['e4', 'e5'], ['e5', 'e6'],
  ['e6', 'e7'], ['e7', 'e8'], ['e8', 'vizag'], ['e8', 'e9'], ['e9', 'e10'], ['e10', 'e11'], ['e11', 'paradip'], ['e11', 'e12'], ['e12', 'h1'],
  ['h1', 'h2'], ['h2', 'haldia'], ['e4', 'a1'], ['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a4', 'a5'], ['a5', 'portblair'],
];
export const PORTS = [
  { key: 'kandla', name: 'Deendayal (Kandla)', r: 15 }, { key: 'bhavnagar', name: 'Bhavnagar', r: 10 }, { key: 'dahej', name: 'Dahej', r: 8 },
  { key: 'hazira', name: 'Hazira', r: 8 }, { key: 'mumbai', name: 'Mumbai / JNPA', r: 16 }, { key: 'mormugao', name: 'Mormugao', r: 9 },
  { key: 'kochi', name: 'Kochi', r: 10 }, { key: 'chennai', name: 'Chennai', r: 12 }, { key: 'vizag', name: 'Visakhapatnam', r: 12 },
  { key: 'paradip', name: 'Paradip', r: 10 }, { key: 'haldia', name: 'Haldia', r: 10 }, { key: 'portblair', name: 'Port Blair', r: 8 },
].map((p) => ({ ...p, lat: N[p.key][0], lon: N[p.key][1] }));
export const LANES = E.map(([a, b]) => [N[a], N[b]] as [[number, number], [number, number]]);

const adj = new Map<string, { to: string; w: number }[]>();
for (const [a, b] of E) {
  const w = greatCircle(N[a][0], N[a][1], N[b][0], N[b][1]).d;
  (adj.get(a) ?? adj.set(a, []).get(a)!).push({ to: b, w });
  (adj.get(b) ?? adj.set(b, []).get(b)!).push({ to: a, w });
}
export function route(from: string, to: string): [number, number][] {
  const dist = new Map<string, number>([[from, 0]]), prev = new Map<string, string>(), q = new Set(Object.keys(N));
  while (q.size) {
    let u = '', best = Infinity;
    for (const k of q) { const d = dist.get(k) ?? Infinity; if (d < best) { best = d; u = k; } }
    if (!u || u === to) break;
    q.delete(u);
    for (const { to: v, w } of adj.get(u) ?? []) { const nd = best + w; if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); } }
  }
  const path: string[] = []; let c: string | undefined = to;
  while (c) { path.unshift(c); c = prev.get(c); if (c === from) { path.unshift(c); break; } }
  return path.map((k) => N[k]);
}

interface SimShip {
  mmsi: number; name: string; call: string; type: number; L: number; B: number; T: number; speed: number;
  from: string; to: string; path: [number, number][]; leg: number; lat: number; lon: number; dwell: number; status: number;
}
const FLEET: [string, string, number, number, number, number, number][] = [
  // name, callsign, AIS type, length, beam, draught, service speed kn
  ['MV BHARUCH', 'VTBR1', 70, 182, 30, 10.2, 13], ['MT RELIANCE', 'VTRL2', 80, 244, 42, 13.6, 14], ['MV COASTAL STAR', 'VTCS3', 70, 118, 19, 6.8, 11],
  ['TUG SHAKTIMAN', 'VTSK4', 52, 32, 11, 4.6, 11], ['MV OCEAN PRIDE', 'VTOP5', 70, 199, 32, 11.8, 14], ['MT NARMADA', 'VTNA6', 80, 183, 32, 11.2, 13],
  ['MV KONKAN', 'VTKK7', 70, 145, 23, 8.4, 12], ['MV SAGAR', 'VTSG8', 70, 169, 27, 9.6, 13], ['PILOT VENUS', 'VTPV9', 50, 21, 6, 1.8, 18],
  ['MV HOOGHLY', 'VTHG0', 70, 125, 20, 6.5, 11], ['MT KUTCH', 'VTKU1', 80, 228, 32, 12.5, 13], ['MV ANDAMAN', 'VTAM2', 60, 157, 22, 6.9, 16],
  ['FV DEEP SEA', 'VTDP3', 30, 24, 7, 2.9, 9], ['TUG HERCULES', 'VTHC4', 52, 35, 12, 5.0, 12], ['MV EASTERN STAR', 'VTES5', 70, 210, 32, 12.0, 15],
  ['MT GUJARAT', 'VTGJ6', 80, 250, 44, 14.2, 13], ['MV KOCHI PRIDE', 'VTKP7', 70, 140, 22, 8.0, 12], ['SAR VESSEL 01', 'VTSR8', 51, 45, 9, 2.8, 22],
  ['MV DECCAN', 'VTDC9', 70, 190, 30, 10.8, 14], ['PORT TENDER 1', 'VTPT0', 53, 26, 8, 2.2, 10], ['MV VARUNA', 'VTVR1', 70, 229, 32, 12.6, 15],
  ['MT KAVERI', 'VTKV2', 80, 175, 31, 10.5, 13], ['MV LAKSHADWEEP', 'VTLK3', 60, 120, 18, 5.5, 15], ['DREDGER GANGA', 'VTDG4', 33, 98, 18, 6.0, 9],
];

export class IndiaSim {
  ships: SimShip[] = [];
  get count() { return this.ships.length; }
  constructor(private fleet: Fleet) {}
  private rnd(a: number, b: number) { return a + Math.random() * (b - a); }
  private pick(not?: string) { const k = PORTS.filter((p) => p.key !== not); return k[Math.floor(Math.random() * k.length)].key; }
  init() {
    if (this.ships.length) return;
    FLEET.forEach(([name, call, type, L, B, T, speed], i) => {
      const from = this.pick(), to = this.pick(from), path = route(from, to);
      const leg = Math.floor(Math.random() * Math.max(1, path.length - 1));
      const f = Math.random(), [a, b] = [path[leg], path[Math.min(leg + 1, path.length - 1)]];
      const s: SimShip = { mmsi: 419990100 + i, name, call, type, L, B, T, speed, from, to, path, leg, lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, dwell: 0, status: 0 };
      if (i % 7 === 3) { s.dwell = this.rnd(600, 3600); s.status = i % 2 ? 1 : 5; const p = PORTS.find((x) => x.key === from)!; s.lat = p.lat + this.rnd(-0.03, 0.03); s.lon = p.lon + this.rnd(-0.03, 0.03); }
      this.ships.push(s);
      this.fleet.statics(s.mmsi, 'india', { name, callSign: call, shipType: type, a: Math.round(L * 0.82), b: Math.round(L * 0.18), c: Math.round(B / 2), d: Math.round(B / 2), draught: T, destination: PORTS.find((p) => p.key === to)!.name.toUpperCase().slice(0, 20), cls: type === 30 ? 'B' : 'A', simulated: true });
    });
    this.step(0);
  }
  step(dtReal: number) {
    const dt = dtReal * SIM_SPEEDUP / 3600;   // hours of simulated time
    const now = Date.now();
    for (const s of this.ships) {
      let sog = 0, cog = 0;
      if (s.dwell > 0) {
        s.dwell -= dtReal * SIM_SPEEDUP;
        if (s.dwell <= 0) { s.from = s.to; s.to = this.pick(s.from); s.path = route(s.from, s.to); s.leg = 0; s.status = 0; s.lat = s.path[0][0]; s.lon = s.path[0][1]; this.fleet.statics(s.mmsi, 'india', { destination: PORTS.find((p) => p.key === s.to)!.name.toUpperCase().slice(0, 20) }); }
      } else {
        let remain = s.speed * dt;
        while (remain > 0 && s.leg < s.path.length - 1) {
          const [tl, tn] = s.path[s.leg + 1], g = greatCircle(s.lat, s.lon, tl, tn);
          cog = g.brg;
          if (g.d <= remain) { remain -= g.d; s.lat = tl; s.lon = tn; s.leg++; }
          else { const p = travel(s.lat, s.lon, g.brg, remain); s.lat = p.lat; s.lon = p.lon; remain = 0; }
        }
        sog = s.speed + this.rnd(-0.3, 0.3);
        if (s.leg >= s.path.length - 1) { s.dwell = this.rnd(1800, 7200); s.status = Math.random() < 0.5 ? 1 : 5; sog = 0; }
        else if (s.leg < s.path.length - 1 && cog === 0) cog = greatCircle(s.lat, s.lon, s.path[s.leg + 1][0], s.path[s.leg + 1][1]).brg;
      }
      const v = this.fleet.map.get(s.mmsi);
      const keepCog = s.dwell > 0 ? (v?.cog ?? 0) : cog;
      this.fleet.position(s.mmsi, 'india', { lat: s.lat, lon: s.lon, t: now, sog: s.dwell > 0 ? 0 : +sog.toFixed(1), cog: +keepCog.toFixed(1), heading: Math.round(keepCog), navStat: s.dwell > 0 ? s.status : (s.type === 30 ? 7 : 0), cls: s.type === 30 ? 'B' : 'A' });
      if (v) v.simulated = true;
    }
  }
}
