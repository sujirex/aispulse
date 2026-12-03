/** Every AISPulse page in one place: the sidebar, search and home page read this. */
export interface Tool { key: string; title: string; href: string; section: string; keywords?: string; desc: string }

export const SECTIONS = ['Live', 'Navigation tools', 'AIS tools', 'Reference'] as const;

export const TOOLS: Tool[] = [
  { key: 'fleet', title: 'Fleet table', href: '/fleet/', section: 'Live', keywords: 'list table export csv kml', desc: 'Every vessel in a region as a sortable table, with CSV export.' },
  { key: 'stats', title: 'Traffic analytics', href: '/stats/', section: 'Live', keywords: 'statistics density chart speed flag type', desc: 'Live statistics per region: ship types, status, speeds, lengths, flags, data age and a density grid.' },
  { key: 'cpa', title: 'CPA / TCPA', href: '/tools/cpa/', section: 'Navigation tools', keywords: 'collision closest point approach colregs', desc: 'Closest point of approach and time to it for two ships on steady courses.' },
  { key: 'distance', title: 'Distance & ETA', href: '/tools/distance/', section: 'Navigation tools', keywords: 'great circle rhumb line passage time', desc: 'Great-circle and rhumb-line distance, course and arrival time.' },
  { key: 'radio-range', title: 'AIS Radio Range', href: '/tools/radio-range/', section: 'Navigation tools', keywords: 'vhf horizon antenna height receiver', desc: 'VHF horizon between two antennas — how far a receiver will hear ships.' },
  { key: 'mmsi', title: 'MMSI & IMO Check', href: '/tools/mmsi/', section: 'AIS tools', keywords: 'mid flag country check digit', desc: 'Flag and station type from an MMSI, and the IMO number check digit.' },
  { key: 'decoder', title: 'NMEA Decoder', href: '/tools/decoder/', section: 'AIS tools', keywords: 'aivdm payload bits message 1 5 18 24', desc: 'Paste !AIVDM sentences and see every field and its bits.' },
  { key: 'guide', title: 'AIS Guide', href: '/guide/', section: 'Reference', keywords: 'class a b reporting interval navigational status ship type', desc: 'How AIS works: classes, messages, reporting rates, codes and data sources.' },
];

export const toolsBySection = () => SECTIONS.map((s) => ({ section: s, tools: TOOLS.filter((t) => t.section === s) }));
