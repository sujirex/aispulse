/** Live data feeds. Each feed writes into a Fleet and reports status; the map reads the fleet. */
import { Fleet, type Source } from './ais/model';
import { decodeEta } from './ais/codes';
import { Assembler, decode } from './ais/nmea';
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

/* ---------- Norway: Kystverket open AIS (NLOD) via our streaming proxy ---------- */
export class NorwayFeed extends Base {
  source: Source = 'norway';
  private ctl: AbortController | null = null;
  private on = false;
  private asm = new Assembler();
  /** raw sentence hook for the live log */
  onRaw: ((line: string) => void) | null = null;
  private msgs = 0; private since = Date.now();
  start() { this.stop(); this.on = true; this.loop(); }
  stop() { this.on = false; this.ctl?.abort(); this.ctl = null; }
  private async loop() {
    let fails = 0;
    while (this.on) {
      this.ctl = new AbortController();
      if (this.status.state !== 'live') this.set({ ...this.status, state: 'loading', msg: 'Connecting to Norwegian AIS…' });
      try {
        const r = await fetch('/api/norway', { signal: this.ctl.signal, cache: 'no-store' });
        if (!r.ok || !r.body) throw new Error(`proxy ${r.status}`);
        const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split(/\r?\n/); buf = lines.pop() ?? '';
          for (const ln of lines) this.line(ln);
          const now = Date.now();
          if (now - this.since > 3000) {
            this.set({ state: 'live', msg: 'Live · Kystverket open AIS', updated: now, count: this.fleet.list('norway').length, rate: this.msgs / ((now - this.since) / 1000) });
            this.msgs = 0; this.since = now;
          }
        }
        fails = 0;
      } catch (e) {
        if (!this.on) return;
        fails++;
        this.set({ state: 'error', msg: `Norwegian feed unavailable (${e instanceof Error ? e.message : 'network'}) — retrying` });
        await new Promise((res) => setTimeout(res, Math.min(30_000, 2000 * fails)));
      }
    }
  }
  private line(ln: string) {
    if (this.onRaw && ln) this.onRaw(ln);
    // Kystverket lines are prefixed with a tag block: \s:...,c:1700000000*hh\!AIVDM,...
    const tb = ln.match(/c:(\d{9,10})/), ts = tb ? +tb[1] * 1000 : Date.now();
    const p = this.asm.push(ln); if (!p) return;
    const d = decode(p[0], p[1]); if (!d) return;
    this.msgs++;
    const F = d.fields;
    if ((d.type >= 1 && d.type <= 3) || d.type === 18 || d.type === 19) {
      if (F['Latitude'] == null || F['Longitude'] == null) return;
      this.fleet.position(d.mmsi, 'norway', {
        lat: F['Latitude'] as number, lon: F['Longitude'] as number, t: ts, sog: (F['Speed over ground'] as number) ?? undefined,
        cog: (F['Course over ground'] as number) ?? undefined, heading: (F['True heading'] as number) ?? undefined,
        navStat: d.type <= 3 ? (F['Navigational status'] as number) : undefined, rot: (F['Rate of turn'] as number) ?? undefined,
        posAcc: F['Position accuracy'] as boolean, cls: d.type <= 3 ? 'A' : 'B',
      });
      if (d.type === 19) this.fleet.statics(d.mmsi, 'norway', { name: F['Vessel name'] as string, shipType: F['Ship type'] as number, a: F['Dimension to bow A'] as number, b: F['Dimension to stern B'] as number, c: F['Dimension to port C'] as number, d: F['Dimension to starboard D'] as number });
    } else if (d.type === 5) {
      const mo = F['ETA month'] as number, dy = F['ETA day'] as number, hr = F['ETA hour'] as number, mi = F['ETA minute'] as number;
      this.fleet.statics(d.mmsi, 'norway', {
        name: F['Vessel name'] as string, callSign: F['Call sign'] as string, imo: (F['IMO number'] as number) || undefined, shipType: F['Ship type'] as number,
        a: F['Dimension to bow A'] as number, b: F['Dimension to stern B'] as number, c: F['Dimension to port C'] as number, d: F['Dimension to starboard D'] as number,
        draught: (F['Draught'] as number) || undefined, destination: F['Destination'] as string, eta: decodeEta((mo << 16) | (dy << 11) | (hr << 6) | mi), cls: 'A',
      });
    } else if (d.type === 24) {
      if (F['Part number'] === 0) this.fleet.statics(d.mmsi, 'norway', { name: F['Vessel name'] as string, cls: 'B' });
      else this.fleet.statics(d.mmsi, 'norway', { shipType: F['Ship type'] as number, callSign: F['Call sign'] as string, a: F['Dimension to bow A'] as number, b: F['Dimension to stern B'] as number, c: F['Dimension to port C'] as number, d: F['Dimension to starboard D'] as number, cls: 'B' });
    }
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
