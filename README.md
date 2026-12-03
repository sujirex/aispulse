# AISPulse — live AIS vessel map and navigation tools (v3)

Static Astro site with one Pages Function, for Cloudflare Pages, served at **aispulse.sujikumar.com**. Replaces the Go app that ran on Render (v1).

## What it does

- **Live map (`/`)**: three regions.
  - **Baltic (live)**: Fintraffic Digitraffic AIS REST API (`meri.digitraffic.fi`), polled every 60 s from the browser. Licence CC BY 4.0.
  - **Norway (live)**: Norwegian Coastal Administration open AIS via the BarentsWatch Live AIS API, fetched by `functions/api/norway.ts` (token from a free BarentsWatch AIS client, result cached 60 s at the edge). Licence NLOD 2.0. Needs Pages variables `BW_CLIENT_ID` and `BW_CLIENT_SECRET` (encrypted).
  - **India West, Gulf, Singapore, New York (live, community)**: Open Waters AIS (AISHub, aisstream.io, volunteer receivers) via `functions/api/community.ts`, fixed regions, cached 60 s. Free for non-commercial use, confirmed by Open Waters (Dec 2026); every map and vessel panel shows "Vessel positions: Open Waters AIS (https://openwaters.io/ais/)" as they asked; optional Pages secret `OW_TOKEN` (free personal token) raises the limits. Ships not heard for 30 min are faded.
  - **India demo (simulated)**: 24 demonstration ships routed between 12 ports on a sea-lane graph, running at 20× real time. Not real ships; every vessel is labelled simulated and gets no photo or registry lookup.
- **Vessel panel**: identity, MID flag, ship type, nav status, dimensions, draught, ETA, speed sparkline, track, follow, CSV/KML export, link to CPA.
  - Photo and facts from Wikidata (matched by IMO, property P458) and Wikimedia Commons, with author and licence shown.
  - To-scale plan and profile drawing generated from the AIS A/B/C/D dimensions.
- **Fleet table (`/fleet/`)**: sortable, filterable, CSV export.
- **Traffic analytics (`/stats/`)**: per region, refreshed with the feed: vessels, moving, at anchor, moored, median speed, Class A/B; ship types, navigational status, speed and length histograms, top flags (from the MID), age of last position, a density grid and data completeness (IMO, dimensions, destination). Pure functions in `src/lib/stats.ts`, tested.
- **Tools index (`/tools/`)**: every page and tool by section.
- **Tools (`/tools/`)**: CPA/TCPA with relative-motion plot, distance and ETA (great circle vs rhumb line), AIS radio range, MMSI and IMO check, NMEA decoder (types 1–5, 18, 19, 21, 24 with a bit-layout view).
- **Guide (`/guide/`)**: Class A and B, reporting rates, message types with the anatomy of an `!AIVDM` sentence and the 168-bit type 1 layout to scale, nav status, ship-type codes, dimensions, MMSI, a data-flow diagram of the sources, licences, limits.

## Develop

```bash
npm ci
npm run dev        # http://localhost:4321 (the Norway function needs `npx wrangler pages dev dist` and a .dev.vars file, never committed)
npm test           # decoder, codes, navigation, simulation, calculator and analytics tests
npm run build      # astro check + build + dist/_headers (CSP) + sitemap
```

## Cloudflare Pages

- Root directory: (empty, repo root)
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `NODE_VERSION=22`
- Functions are picked up from `functions/` automatically.
- Custom domain: `aispulse.sujikumar.com`

## Layout

- `src/lib/ais/`: NMEA decoder, code tables, MID table, vessel model.
- `src/lib/feeds.ts`, `src/lib/sim.ts`: data feeds and the India simulation.
- `src/lib/wiki.ts`, `src/lib/drawing.ts`: photo and facts lookup, vessel drawing.
- `src/lib/nav.ts`: great circle, rhumb line, CPA, radio horizon.
- `src/lib/stats.ts`: traffic analytics (histograms, density grid, completeness).
- `src/calculators/`: one spec per tool page.
- `scripts/headers.mjs`: writes `_headers` (CSP with script hashes) and the sitemap after the build.

## Limits

AIS is self-reported: names, types, dimensions and destinations are entered by crews and are sometimes wrong. Coverage depends on shore receivers. Not for navigation.
