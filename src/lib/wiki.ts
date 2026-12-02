/**
 * Free-licence vessel facts and photos: Wikidata by IMO number (P458), image (P18) from Wikimedia Commons
 * with author and licence. Results are cached per IMO in this page session.
 */
export interface WikiShip {
  item: string; label?: string; description?: string; article?: string;
  built?: string; builder?: string; operator?: string; owner?: string; flag?: string; homePort?: string;
  gt?: string; length?: string; beam?: string; vesselClass?: string; status?: string;
  photo?: { thumb: string; page: string; author: string; licence: string; licenceUrl?: string };
}

const cache = new Map<number, Promise<WikiShip | null>>();
const strip = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return (d.textContent ?? '').trim().replace(/\s+/g, ' '); };

async function sparql(q: string) {
  const r = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { Accept: 'application/sparql-results+json' } });
  if (!r.ok) throw new Error(`wikidata ${r.status}`);
  return (await r.json()).results.bindings as Record<string, { value: string }>[];
}

export function wikiShip(imo: number): Promise<WikiShip | null> {
  if (!cache.has(imo)) cache.set(imo, load(imo).catch(() => null));
  return cache.get(imo)!;
}

async function load(imo: number): Promise<WikiShip | null> {
  const rows = await sparql(`SELECT ?item ?itemLabel ?itemDescription ?image ?article ?built ?builderLabel ?operatorLabel ?ownerLabel ?flagLabel ?portLabel ?gt ?len ?beam ?classLabel ?statusLabel WHERE {
    ?item wdt:P458 "${imo}" .
    OPTIONAL { ?item wdt:P18 ?image }
    OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
    OPTIONAL { ?item wdt:P729 ?svc } OPTIONAL { ?item wdt:P571 ?inc } BIND(COALESCE(?inc, ?svc) AS ?built)
    OPTIONAL { ?item wdt:P176 ?builder } OPTIONAL { ?item wdt:P137 ?operator } OPTIONAL { ?item wdt:P127 ?owner }
    OPTIONAL { ?item wdt:P8047 ?flag } OPTIONAL { ?item wdt:P532 ?port }
    OPTIONAL { ?item wdt:P1093 ?gt } OPTIONAL { ?item wdt:P2043 ?len } OPTIONAL { ?item wdt:P2261 ?beam }
    OPTIONAL { ?item wdt:P289 ?class } OPTIONAL { ?item wdt:P5817 ?status }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  } LIMIT 1`);
  if (!rows.length) return null;
  const r = rows[0], v = (k: string) => r[k]?.value;
  const ship: WikiShip = {
    item: v('item')!, label: v('itemLabel'), description: v('itemDescription'), article: v('article'),
    built: v('built')?.slice(0, 4), builder: v('builderLabel'), operator: v('operatorLabel'), owner: v('ownerLabel'),
    flag: v('flagLabel'), homePort: v('portLabel'), gt: v('gt'), length: v('len'), beam: v('beam'), vesselClass: v('classLabel'), status: v('statusLabel'),
  };
  for (const k of Object.keys(ship) as (keyof WikiShip)[]) if (typeof ship[k] === 'string' && /^Q\d+$|^http.*genid/.test(ship[k] as string)) delete ship[k];
  const img = v('image');
  if (img) {
    const file = decodeURIComponent(img.split('/Special:FilePath/')[1] ?? '');
    if (file) {
      const j = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&titles=${encodeURIComponent('File:' + file)}`).then((x) => x.json());
      const page = Object.values(j?.query?.pages ?? {})[0] as { imageinfo?: { thumburl: string; descriptionurl: string; extmetadata: Record<string, { value: string }> }[] } | undefined;
      const ii = page?.imageinfo?.[0];
      if (ii?.thumburl && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(ii.thumburl)) {
        ship.photo = {
          thumb: ii.thumburl, page: ii.descriptionurl,
          author: strip(ii.extmetadata.Artist?.value ?? 'Unknown author'),
          licence: strip(ii.extmetadata.LicenseShortName?.value ?? 'see file page'),
          licenceUrl: ii.extmetadata.LicenseUrl?.value,
        };
      }
    }
  }
  return ship;
}
