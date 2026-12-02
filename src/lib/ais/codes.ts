/** AIS code tables (ITU-R M.1371) and identity helpers. */
import { MID } from './mid';

export const NAV_STATUS: Record<number, string> = {
  0: 'Under way using engine', 1: 'At anchor', 2: 'Not under command', 3: 'Restricted manoeuvrability',
  4: 'Constrained by draught', 5: 'Moored', 6: 'Aground', 7: 'Engaged in fishing', 8: 'Under way sailing',
  9: 'Reserved (HSC)', 10: 'Reserved (WIG)', 11: 'Power-driven vessel towing astern', 12: 'Power-driven vessel pushing / towing alongside',
  13: 'Reserved', 14: 'AIS-SART / MOB / EPIRB active', 15: 'Not defined',
};

/** Broad categories used for colours and filters */
export type Category = 'cargo' | 'tanker' | 'passenger' | 'fishing' | 'tug' | 'hsc' | 'special' | 'pleasure' | 'other';
export const CATEGORIES: { key: Category; label: string; colour: string }[] = [
  { key: 'cargo', label: 'Cargo', colour: '#2E9E5B' },
  { key: 'tanker', label: 'Tanker', colour: '#D6453D' },
  { key: 'passenger', label: 'Passenger', colour: '#2F6FDB' },
  { key: 'fishing', label: 'Fishing', colour: '#E08A1E' },
  { key: 'tug', label: 'Tug / pilot / SAR', colour: '#14A3B8' },
  { key: 'hsc', label: 'High-speed craft', colour: '#C4A11A' },
  { key: 'special', label: 'Special / dredger', colour: '#8A5CD6' },
  { key: 'pleasure', label: 'Pleasure / sailing', colour: '#D04F9A' },
  { key: 'other', label: 'Other / unknown', colour: '#8A93A6' },
];
export const catColour = (c: Category) => CATEGORIES.find((x) => x.key === c)!.colour;

export function shipCategory(t: number | null | undefined): Category {
  if (t == null) return 'other';
  if (t >= 70 && t <= 79) return 'cargo';
  if (t >= 80 && t <= 89) return 'tanker';
  if (t >= 60 && t <= 69) return 'passenger';
  if (t === 30) return 'fishing';
  if (t === 31 || t === 32 || t === 52 || t === 50 || t === 51 || t === 53 || t === 54) return 'tug';
  if (t >= 40 && t <= 49) return 'hsc';
  if (t === 33 || t === 34 || t === 35 || t === 55 || t === 58 || t === 59) return 'special';
  if (t === 36 || t === 37) return 'pleasure';
  return 'other';
}

const HAZ = ['', 'hazardous cat. A (X)', 'hazardous cat. B (Y)', 'hazardous cat. C (Z)', 'hazardous cat. D (OS)'];
export function shipTypeText(t: number | null | undefined): string {
  if (t == null || t === 0) return 'Not available';
  const second = t % 10, h = second >= 1 && second <= 4 ? `, ${HAZ[second]}` : '';
  if (t >= 20 && t <= 29) return `Wing in ground${h}`;
  if (t >= 40 && t <= 49) return `High-speed craft${h}`;
  if (t >= 60 && t <= 69) return `Passenger${h}`;
  if (t >= 70 && t <= 79) return `Cargo${h}`;
  if (t >= 80 && t <= 89) return `Tanker${h}`;
  if (t >= 90 && t <= 99) return `Other type${h}`;
  const fixed: Record<number, string> = {
    30: 'Fishing', 31: 'Towing', 32: 'Towing, length > 200 m or breadth > 25 m', 33: 'Dredging or underwater operations',
    34: 'Diving operations', 35: 'Military operations', 36: 'Sailing', 37: 'Pleasure craft', 50: 'Pilot vessel',
    51: 'Search and rescue vessel', 52: 'Tug', 53: 'Port tender', 54: 'Anti-pollution equipment', 55: 'Law enforcement',
    58: 'Medical transport', 59: 'Non-combatant ship (RR Res. 18)',
  };
  return fixed[t] ?? `Reserved (${t})`;
}

/** What an MMSI identifies, and the flag from its MID */
export function mmsiInfo(mmsi: number) {
  const s = String(mmsi).padStart(9, '0');
  let kind = 'Ship station', mid = s.slice(0, 3);
  if (s.startsWith('00')) { kind = 'Coast station'; mid = s.slice(2, 5); }
  else if (s.startsWith('0')) { kind = 'Group of ships'; mid = s.slice(1, 4); }
  else if (s.startsWith('111')) { kind = 'SAR aircraft'; mid = s.slice(3, 6); }
  else if (s.startsWith('99')) { kind = 'Aid to navigation'; mid = s.slice(2, 5); }
  else if (s.startsWith('98')) { kind = 'Craft associated with a parent ship'; mid = s.slice(2, 5); }
  else if (s.startsWith('970')) return { kind: 'AIS-SART (search and rescue transmitter)', mid: '', country: '', valid: true };
  else if (s.startsWith('972')) return { kind: 'MOB (man overboard) device', mid: '', country: '', valid: true };
  else if (s.startsWith('974')) return { kind: 'EPIRB with AIS', mid: '', country: '', valid: true };
  else if (s.startsWith('8')) { kind = 'Handheld VHF with DSC/AIS'; mid = s.slice(1, 4); }
  const country = MID[mid] ?? '';
  return { kind, mid, country, valid: s.length === 9 && !!country };
}

/** IMO number check digit (7 digits: weights 7..2 on the first six) */
export function imoValid(imo: number | null | undefined) {
  if (!imo || imo < 1000000 || imo > 9999999) return false;
  const d = String(imo).split('').map(Number);
  const sum = d.slice(0, 6).reduce((s, x, i) => s + x * (7 - i), 0);
  return sum % 10 === d[6];
}

/** Digitraffic / AIS ETA packing: month(4) day(5) hour(5) minute(6) */
export function decodeEta(eta: number | null | undefined, ref = new Date()) {
  if (!eta) return null;
  const month = (eta >> 16) & 0xf, day = (eta >> 11) & 0x1f, hour = (eta >> 6) & 0x1f, minute = eta & 0x3f;
  if (!month || !day || month > 12 || hour > 23 || minute > 59) return null;
  let y = ref.getUTCFullYear();
  if (month < ref.getUTCMonth() + 1 - 6) y += 1;   // early next year
  return new Date(Date.UTC(y, month - 1, day, hour, minute));
}
