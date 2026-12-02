/**
 * NMEA 0183 AIS sentence decoder (!AIVDM / !AIVDO and other talkers such as !BSVDM) — ITU-R M.1371 messages 1, 2, 3, 4, 5, 18, 19, 21, 24.
 * Multi-part sentences are assembled by the Assembler. Pure TypeScript, runs in the browser.
 */

export interface Decoded {
  type: number; mmsi: number; repeat: number;
  fields: Record<string, string | number | boolean | null>;
  /** bit layout for the decoder tool: [name, start, length, value] */
  layout: [string, number, number, string | number | boolean | null][];
}

const armour = (c: number) => { let v = c - 48; if (v > 40) v -= 8; return v & 0x3f; };

export class Bits {
  b: Uint8Array; n: number;
  constructor(payload: string, fill = 0) {
    this.n = payload.length * 6 - fill;
    this.b = new Uint8Array(payload.length * 6);
    for (let i = 0; i < payload.length; i++) {
      const v = armour(payload.charCodeAt(i));
      for (let k = 0; k < 6; k++) this.b[i * 6 + k] = (v >> (5 - k)) & 1;
    }
  }
  u(start: number, len: number) { let r = 0; for (let i = 0; i < len; i++) r = r * 2 + (this.b[start + i] ?? 0); return r; }
  s(start: number, len: number) { const u = this.u(start, len); return u >= 2 ** (len - 1) ? u - 2 ** len : u; }
  str(start: number, len: number) {
    let out = '';
    for (let i = 0; i + 6 <= len; i += 6) { const c = this.u(start + i, 6); out += String.fromCharCode(c < 32 ? c + 64 : c); }
    return out.replace(/@+$/g, '').replace(/@/g, ' ').trim();
  }
}

export function checksumOk(line: string) {
  const m = line.match(/^[!$](.*)\*([0-9A-Fa-f]{2})\s*$/);
  if (!m) return null;
  let x = 0; for (const ch of m[1]) x ^= ch.charCodeAt(0);
  return x === parseInt(m[2], 16);
}

/** Reassembles multi-part sentences; returns [payload, fill] when complete */
export class Assembler {
  private parts = new Map<string, { total: number; got: string[]; t: number }>();
  push(line: string): [string, number] | null {
    const i = line.search(/![A-Z]{2}VD[MO],/);
    if (i < 0) return null;
    const s = line.slice(i).trim();
    const f = s.split(',');
    if (f.length < 7) return null;
    const total = +f[1], num = +f[2], seq = f[3], payload = f[5], fill = parseInt(f[6], 10) || 0;
    if (total === 1) return [payload, fill];
    const key = `${seq}-${f[4]}-${total}`;
    let p = this.parts.get(key);
    if (!p || num === 1) { p = { total, got: [], t: Date.now() }; this.parts.set(key, p); }
    p.got[num - 1] = payload;
    if (p.got.filter(Boolean).length === total) { this.parts.delete(key); return [p.got.join(''), fill]; }
    if (this.parts.size > 200) for (const [k, v] of this.parts) if (Date.now() - v.t > 10_000) this.parts.delete(k);
    return null;
  }
}

const lonOf = (x: number) => (x === 181 * 600000 ? null : x / 600000);
const latOf = (x: number) => (x === 91 * 600000 ? null : x / 600000);
const sogOf = (x: number) => (x === 1023 ? null : x / 10);
const cogOf = (x: number) => (x >= 3600 ? null : x / 10);
const hdgOf = (x: number) => (x === 511 ? null : x);
const rotOf = (x: number) => (x === -128 ? null : x === 0 ? 0 : Math.sign(x) * Math.round((x / 4.733) ** 2));

export function decode(payload: string, fill = 0): Decoded | null {
  if (!payload) return null;
  const b = new Bits(payload, fill);
  const type = b.u(0, 6), repeat = b.u(6, 2), mmsi = b.u(8, 30);
  const L: Decoded['layout'] = [['Message type', 0, 6, type], ['Repeat indicator', 6, 2, repeat], ['MMSI', 8, 30, mmsi]];
  const F: Decoded['fields'] = {};
  const put = (name: string, start: number, len: number, val: string | number | boolean | null) => { L.push([name, start, len, val]); F[name] = val; };

  if (type >= 1 && type <= 3) {
    if (b.n < 168) return null;
    put('Navigational status', 38, 4, b.u(38, 4));
    put('Rate of turn', 42, 8, rotOf(b.s(42, 8)));
    put('Speed over ground', 50, 10, sogOf(b.u(50, 10)));
    put('Position accuracy', 60, 1, b.u(60, 1) === 1);
    put('Longitude', 61, 28, lonOf(b.s(61, 28)));
    put('Latitude', 89, 27, latOf(b.s(89, 27)));
    put('Course over ground', 116, 12, cogOf(b.u(116, 12)));
    put('True heading', 128, 9, hdgOf(b.u(128, 9)));
    put('Time stamp (s)', 137, 6, b.u(137, 6));
  } else if (type === 4) {
    put('Year', 38, 14, b.u(38, 14)); put('Month', 52, 4, b.u(52, 4)); put('Day', 56, 5, b.u(56, 5));
    put('Hour', 61, 5, b.u(61, 5)); put('Minute', 66, 6, b.u(66, 6)); put('Second', 72, 6, b.u(72, 6));
    put('Longitude', 79, 28, lonOf(b.s(79, 28))); put('Latitude', 107, 27, latOf(b.s(107, 27)));
  } else if (type === 5) {
    if (b.n < 420) return null;
    put('AIS version', 38, 2, b.u(38, 2));
    put('IMO number', 40, 30, b.u(40, 30) || null);
    put('Call sign', 70, 42, b.str(70, 42));
    put('Vessel name', 112, 120, b.str(112, 120));
    put('Ship type', 232, 8, b.u(232, 8));
    put('Dimension to bow A', 240, 9, b.u(240, 9)); put('Dimension to stern B', 249, 9, b.u(249, 9));
    put('Dimension to port C', 258, 6, b.u(258, 6)); put('Dimension to starboard D', 264, 6, b.u(264, 6));
    put('Position fix type', 270, 4, b.u(270, 4));
    put('ETA month', 274, 4, b.u(274, 4)); put('ETA day', 278, 5, b.u(278, 5)); put('ETA hour', 283, 5, b.u(283, 5)); put('ETA minute', 288, 6, b.u(288, 6));
    put('Draught', 294, 8, b.u(294, 8) / 10);
    put('Destination', 302, 120, b.str(302, 120));
  } else if (type === 18 || type === 19) {
    put('Speed over ground', 46, 10, sogOf(b.u(46, 10)));
    put('Position accuracy', 56, 1, b.u(56, 1) === 1);
    put('Longitude', 57, 28, lonOf(b.s(57, 28)));
    put('Latitude', 85, 27, latOf(b.s(85, 27)));
    put('Course over ground', 112, 12, cogOf(b.u(112, 12)));
    put('True heading', 124, 9, hdgOf(b.u(124, 9)));
    put('Time stamp (s)', 133, 6, b.u(133, 6));
    if (type === 19 && b.n >= 312) {
      put('Vessel name', 143, 120, b.str(143, 120)); put('Ship type', 263, 8, b.u(263, 8));
      put('Dimension to bow A', 271, 9, b.u(271, 9)); put('Dimension to stern B', 280, 9, b.u(280, 9));
      put('Dimension to port C', 289, 6, b.u(289, 6)); put('Dimension to starboard D', 295, 6, b.u(295, 6));
    }
  } else if (type === 21) {
    put('Aid type', 38, 5, b.u(38, 5)); put('Name', 43, 120, b.str(43, 120));
    put('Longitude', 164, 28, lonOf(b.s(164, 28))); put('Latitude', 192, 27, latOf(b.s(192, 27)));
  } else if (type === 24) {
    const part = b.u(38, 2); put('Part number', 38, 2, part);
    if (part === 0) put('Vessel name', 40, 120, b.str(40, 120));
    else {
      put('Ship type', 40, 8, b.u(40, 8)); put('Call sign', 90, 42, b.str(90, 42));
      put('Dimension to bow A', 132, 9, b.u(132, 9)); put('Dimension to stern B', 141, 9, b.u(141, 9));
      put('Dimension to port C', 150, 6, b.u(150, 6)); put('Dimension to starboard D', 156, 6, b.u(156, 6));
    }
  } else return { type, mmsi, repeat, fields: F, layout: L };
  return { type, mmsi, repeat, fields: F, layout: L };
}

export const MESSAGE_NAMES: Record<number, string> = {
  1: 'Position report, Class A (scheduled)', 2: 'Position report, Class A (assigned)', 3: 'Position report, Class A (interrogated)',
  4: 'Base station report', 5: 'Static and voyage data, Class A', 18: 'Position report, Class B', 19: 'Extended position report, Class B',
  21: 'Aid-to-navigation report', 24: 'Static data report, Class B',
};
