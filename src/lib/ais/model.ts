/** Vessel model shared by every feed (official, community and the India simulation). */
import { shipCategory, type Category } from './codes';

export type Source = 'baltic' | 'norway' | 'india-west' | 'gulf' | 'singapore' | 'us-east' | 'india';
export interface Vessel {
  mmsi: number;
  source: Source;
  simulated?: boolean;
  name?: string; callSign?: string; imo?: number; shipType?: number; cat: Category;
  a?: number; b?: number; c?: number; d?: number;          // antenna to bow / stern / port / starboard, m
  draught?: number;                                          // m
  destination?: string; eta?: Date | null;
  lat?: number; lon?: number;
  sog?: number; cog?: number; heading?: number; rot?: number; navStat?: number;
  posAcc?: boolean; cls?: 'A' | 'B';
  t?: number;                                                // position time, ms epoch
  tStatic?: number;
  via?: string;                                              // receiving network for community data (aishub, aisstream, station…)
  track: { t: number; lat: number; lon: number; sog?: number }[];
}

export const length = (v: Vessel) => (v.a != null && v.b != null && v.a + v.b > 0 ? v.a + v.b : null);
export const beam = (v: Vessel) => (v.c != null && v.d != null && v.c + v.d > 0 ? v.c + v.d : null);

const TRACK_MAX = 240;

/** In-memory fleet with track history */
export class Fleet {
  map = new Map<number, Vessel>();
  get(mmsi: number, source: Source) {
    let v = this.map.get(mmsi);
    if (!v) { v = { mmsi, source, cat: 'other', track: [] }; this.map.set(mmsi, v); }
    return v;
  }
  position(mmsi: number, source: Source, p: Partial<Vessel> & { lat: number; lon: number; t: number }) {
    const v = this.get(mmsi, source);
    if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) return v;
    Object.assign(v, p);
    const last = v.track[v.track.length - 1];
    if (!last || p.t - last.t > 20_000 || Math.hypot(p.lat - last.lat, p.lon - last.lon) > 0.0015) {
      v.track.push({ t: p.t, lat: p.lat, lon: p.lon, sog: p.sog });
      if (v.track.length > TRACK_MAX) v.track.splice(0, v.track.length - TRACK_MAX);
    }
    return v;
  }
  statics(mmsi: number, source: Source, s: Partial<Vessel>) {
    const v = this.get(mmsi, source);
    for (const [k, x] of Object.entries(s)) if (x !== undefined && x !== null && x !== '') (v as unknown as Record<string, unknown>)[k] = x;
    v.cat = shipCategory(v.shipType);
    v.tStatic = Date.now();
    return v;
  }
  list(source?: Source) { return [...this.map.values()].filter((v) => (!source || v.source === source) && v.lat != null); }
  clear() { this.map.clear(); }
}
