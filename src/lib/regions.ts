/** Map regions: one entry per tab. The community boxes must match functions/api/community.ts. */
import type { Source } from './ais/model';

export type RegionKind = 'live' | 'community' | 'sim';
export interface Region { key: Source; label: string; kind: RegionKind; center: [number, number]; zoom: number; attr: string }

/** Wording requested by Open Waters for free non-commercial use (Dec 2026); keep it visible wherever their data is shown. */
const OW = 'Vessel positions: Open Waters AIS (<a href="https://openwaters.io/ais/" target="_blank" rel="noopener">https://openwaters.io/ais/</a>) · community network: AISHub, aisstream.io, volunteer receivers; contains information from the Open Waters AIS volunteer database, ODbL';

export const REGIONS: Region[] = [
  { key: 'baltic', label: 'Baltic', kind: 'live', center: [60.0, 22.0], zoom: 6, attr: 'AIS: <a href="https://www.digitraffic.fi/en/" target="_blank" rel="noopener">Fintraffic / digitraffic.fi</a>, CC BY 4.0' },
  { key: 'norway', label: 'Norway', kind: 'live', center: [64.5, 12.0], zoom: 5, attr: 'AIS: Data delivered by <a href="https://www.barentswatch.no/" target="_blank" rel="noopener">BarentsWatch</a> · Norwegian Coastal Administration, NLOD 2.0' },
  { key: 'india-west', label: 'India West', kind: 'community', center: [21.0, 70.5], zoom: 6, attr: OW },
  { key: 'gulf', label: 'Gulf', kind: 'community', center: [25.8, 54.0], zoom: 6, attr: OW },
  { key: 'singapore', label: 'Singapore', kind: 'community', center: [1.25, 103.85], zoom: 9, attr: OW },
  { key: 'us-east', label: 'New York', kind: 'community', center: [40.55, -73.9], zoom: 9, attr: OW },
  { key: 'india', label: 'India demo', kind: 'sim', center: [15.8, 79.5], zoom: 5, attr: 'Simulated traffic (20× real time) — not real ships' },
];
export const REGION = Object.fromEntries(REGIONS.map((r) => [r.key, r])) as Record<Source, Region>;
export const isRegion = (x: string | null): x is Source => !!x && x in REGION;
export const KIND_LABEL: Record<RegionKind, string> = { live: 'live · official', community: 'live · community', sim: 'simulated' };

/** Detail-panel source line per vessel */
export function sourceNote(source: Source, via?: string) {
  if (source === 'baltic') return 'Fintraffic Digitraffic (CC BY 4.0)';
  if (source === 'norway') return 'BarentsWatch / Norwegian Coastal Administration (NLOD 2.0)';
  return `Vessel positions: Open Waters AIS (https://openwaters.io/ais/)${via ? ` · received via ${via}` : ''}`;
}
