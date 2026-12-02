/** Live data feeds. Each feed writes into a Fleet and reports status; the map reads the fleet. */
import { Fleet, type Source } from './ais/model';
import { decodeEta } from './ais/codes';
import { IndiaSim } from './sim';

export interface FeedStatus { state: 'idle' | 'loading' | 'live' | 'error'; msg: string; updated?: number; count?: number; rate?: number }
type Listener = (s: FeedStatus) => void;

export interface Feed { source: Source; start(): void; stop(): void; status: FeedStatus; onStatus(fn: Listener): void }

abstract class Base implements Feed {
  abstract source: Source;
  status: FeedStatus = { state: 'idle', msg: '' };
  private ls: Listener[] = [];
  constructor(protected fleet: Fleet) {}
  onStatus(fn: Listener) { this.ls.push(fn); }
  protected set(s: FeedStatus) { this.status = s; this.ls.forEach((f) => f(s)); }
  abstract start(): void; abstract stop(): void;
}

/* ---------- Baltic: Fintraffic Digitraffic open data (CC BY 4.0) ---------- */
const DT = 'https://meri.digitraffic.fi/api/ais/v1';
const DT_HEAD = { 'Digitraffic-User': 'sujikumar.com/aispulse' };
export class BalticFeed extends Base {
  source: Source = 'baltic';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastMeta = 0;
  start() { this.stop(); this.tick(); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private async tick() {
    if (this.status.state !== 'live') this.set({ ...this.status, state: 'loading', msg: 'Loading Baltic AIS…' });
    try {
      if (Date.now() - this.lastMeta > 10 * 60_000) {
        /* first load: metadata changed in the last 30 days (~95 % of ships in view); afterwards only what changed since */
        const since = this.lastMeta ? this.lastMeta - 120_000 : Date.now() - 30 * 86_400_000;
        const meta = await fetch(`${DT}/vessels?from=${since}`, { headers: DT_HEAD }).then((r) => { if (!r.ok) throw new Error(`metadata ${r.status}`); return r.json(); }) as {
          mmsi: number; name: string; callSign: string; imo: number; shipType: number; draught: number; destination: string; eta: number;
          referencePointA: number; referencePointB: number; referencePointC: number; referencePointD: number;
        }[];
        for (const m of meta) this.fleet.statics(m.mmsi, 'baltic', {
          name: m.name?.trim(), callSign: m.callSign?.trim(), imo: m.imo || undefined, shipType: m.shipType, draught: m.draught ? m.draught / 10 : undefined,
          destination: m.destination?.trim(), eta: decodeEta(m.eta), a: m.referencePointA, b: m.referencePointB, c: m.referencePointC, d: m.referencePointD, cls: 'A',
        });
        this.lastMeta = Date.now();
      }
      const loc = await fetch(`${DT}/locations`, { headers: DT_HEAD }).then((r) => { if (!r.ok) throw new Error(`locations ${r.status}`); return r.json(); }) as {
        dataUpdatedTime: string; features: { mmsi: number; geometry: { coordinates: [number, number] }; properties: { sog: number; cog: number; heading: number; navStat: number; rot: number; posAcc: boolean; timestampExternal: number } }[];
      };
      for (const f of loc.features) {
        const p = f.properties, [lon, lat] = f.geometry.coordinates;
        this.fleet.position(f.mmsi, 'baltic', {
          lat, lon, t: p.timestampExternal, sog: p.sog >= 102.3 ? undefined : p.sog, cog: p.cog >= 360 ? undefined : p.cog,
          heading: p.heading === 511 ? undefined : p.heading, navStat: p.navStat, rot: p.rot === -128 ? undefined : p.rot, posAcc: p.posAcc,
        });
      }
      this.set({ state: 'live', msg: 'Live · Fintraffic Digitraffic', updated: Date.parse(loc.dataUpdatedTime) || Date.now(), count: loc.features.length });
    } catch (e) {
      this.set({ state: 'error', msg: `Baltic feed unavailable (${e instanceof Error ? e.message : 'network'}) — retrying` });
    }
    this.timer = setTimeout(() => this.tick(), 60_000);
  }
}

/* ---------- Norway: Norwegian Coastal Administration open AIS (NLOD 2.0) via BarentsWatch, through our function ---------- */
type NoRow = [number, number, number, number | null, number | null, number | null, number | null, number | null, string | null, number | null,
  string | null, number | null, string | null, number | null, number | null, number | null, number | null, number | null, number | null, string | null];
export class NorwayFeed extends Base {
  source: Source = 'norway';
  private timer: ReturnType<typeof setTimeout> | null = null;
  start() { this.stop(); this.tick(); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private async tick() {
    if (this.status.state !== 'live') this.set({ ...this.status, state: 'loading', msg: 'Loading Norwegian AIS…' });
    let wait = 60_000;
    try {
      const r = await fetch('/api/norway', { cache: 'no-store' });
      const j = await r.json() as { error?: string; message?: string; updated?: number; vessels?: NoRow[] };
      if (j.error === 'not-configured') { this.set({ state: 'error', msg: 'Norway feed not configured yet (BarentsWatch client missing on the server)' }); wait = 300_000; }
      else if (j.error || !j.vessels) throw new Error(j.message || j.error || `proxy ${r.status}`);
      else {
        for (const [mmsi, lat, lon, sog, cog, hdg, nav, t, name, type, call, imo, dest, eta, a, b, c, d, draught, cls] of j.vessels) {
          this.fleet.position(mmsi, 'norway', {
            lat, lon, t: t ?? Date.now(), sog: sog == null || sog >= 102.3 ? undefined : sog, cog: cog == null || cog >= 360 ? undefined : cog,
            heading: hdg == null || hdg === 511 ? undefined : hdg, navStat: nav ?? undefined,
          });
          this.fleet.statics(mmsi, 'norway', {
            name: name ?? undefined, shipType: type ?? undefined, callSign: call ?? undefined, imo: imo || undefined, destination: dest ?? undefined,
            eta: decodeEta(eta), a: a ?? undefined, b: b ?? undefined, c: c ?? undefined, d: d ?? undefined, draught: draught || undefined,
            cls: cls === 'B' ? 'B' : cls === 'A' ? 'A' : undefined,
          });
        }
        this.set({ state: 'live', msg: 'Live · Kystverket open AIS via BarentsWatch', updated: j.updated ?? Date.now(), count: j.vessels.length });
      }
    } catch (e) {
      this.set({ state: 'error', msg: `Norwegian feed unavailable (${e instanceof Error ? e.message : 'network'}) — retrying` });
    }
    this.timer = setTimeout(() => this.tick(), wait);
  }
}

/* ---------- India: simulation (clearly labelled) ---------- */
export class IndiaFeed extends Base {
  source: Source = 'india';
  private sim: IndiaSim;
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(fleet: Fleet) { super(fleet); this.sim = new IndiaSim(fleet); }
  start() {
    this.stop(); this.sim.init();
    this.set({ state: 'live', msg: 'Simulation · not real ships', updated: Date.now(), count: this.sim.count });
    this.timer = setInterval(() => { this.sim.step(2); this.set({ state: 'live', msg: 'Simulation · not real ships', updated: Date.now(), count: this.sim.count }); }, 2000);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
