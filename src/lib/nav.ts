/** Navigation maths: distances in nautical miles, bearings in degrees true, speeds in knots. */
const R_NM = 3440.065;              // mean Earth radius in NM
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
export const norm360 = (x: number) => ((x % 360) + 360) % 360;

/** Great-circle distance (haversine) and initial bearing */
export function greatCircle(lat1: number, lon1: number, lat2: number, lon2: number) {
  const p1 = rad(lat1), p2 = rad(lat2), dp = p2 - p1, dl = rad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const d = 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(a)));
  const brg = norm360(deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))));
  return { d, brg };
}

/** Rhumb line (constant course) distance and course */
export function rhumb(lat1: number, lon1: number, lat2: number, lon2: number) {
  const p1 = rad(lat1), p2 = rad(lat2), dp = p2 - p1;
  let dl = rad(lon2 - lon1);
  if (Math.abs(dl) > Math.PI) dl = dl > 0 ? -(2 * Math.PI - dl) : 2 * Math.PI + dl;
  const dpsi = Math.log(Math.tan(Math.PI / 4 + p2 / 2) / Math.tan(Math.PI / 4 + p1 / 2));
  const q = Math.abs(dpsi) > 1e-12 ? dp / dpsi : Math.cos(p1);
  return { d: Math.sqrt(dp * dp + q * q * dl * dl) * R_NM, brg: norm360(deg(Math.atan2(dl, dpsi))) };
}

/** Point reached from (lat, lon) after dist NM on a course (rhumb) */
export function travel(lat: number, lon: number, course: number, dist: number) {
  const d = dist / R_NM, p1 = rad(lat), th = rad(course);
  const p2 = p1 + d * Math.cos(th);
  const dpsi = Math.log(Math.tan(Math.PI / 4 + p2 / 2) / Math.tan(Math.PI / 4 + p1 / 2));
  const q = Math.abs(dpsi) > 1e-12 ? (p2 - p1) / dpsi : Math.cos(p1);
  const l2 = rad(lon) + (d * Math.sin(th)) / q;
  return { lat: deg(p2), lon: ((deg(l2) + 540) % 360) - 180 };
}

/**
 * Closest point of approach between two ships on steady course and speed.
 * Flat-earth local frame (good within a few tens of miles). Returns CPA (NM) and TCPA (minutes, negative = past).
 */
export function cpa(a: { lat: number; lon: number; sog: number; cog: number }, b: { lat: number; lon: number; sog: number; cog: number }) {
  const mLat = rad((a.lat + b.lat) / 2);
  const dx = (b.lon - a.lon) * 60 * Math.cos(mLat), dy = (b.lat - a.lat) * 60;            // NM, B relative to A
  const vax = a.sog * Math.sin(rad(a.cog)), vay = a.sog * Math.cos(rad(a.cog));
  const vbx = b.sog * Math.sin(rad(b.cog)), vby = b.sog * Math.cos(rad(b.cog));
  const rvx = vbx - vax, rvy = vby - vay, rv2 = rvx * rvx + rvy * rvy;                     // relative velocity, kn
  const range = Math.hypot(dx, dy), bearing = norm360(deg(Math.atan2(dx, dy)));
  if (rv2 < 1e-9) return { cpa: range, tcpa: Infinity, range, bearing, relSpeed: 0, relCourse: 0, dx, dy, rvx, rvy };
  const t = -(dx * rvx + dy * rvy) / rv2;                                                  // hours
  const cx = dx + rvx * t, cy = dy + rvy * t;
  return { cpa: Math.hypot(cx, cy), tcpa: t * 60, range, bearing, relSpeed: Math.sqrt(rv2), relCourse: norm360(deg(Math.atan2(rvx, rvy))), dx, dy, rvx, rvy };
}

/** VHF radio horizon (NM) for antenna heights in metres: 2.22·(√h1 + √h2) */
export const radioRange = (h1: number, h2: number) => 2.22 * (Math.sqrt(Math.max(0, h1)) + Math.sqrt(Math.max(0, h2)));

export const fmtLat = (x: number) => `${Math.floor(Math.abs(x))}° ${((Math.abs(x) % 1) * 60).toFixed(3)}′ ${x >= 0 ? 'N' : 'S'}`;
export const fmtLon = (x: number) => `${Math.floor(Math.abs(x))}° ${((Math.abs(x) % 1) * 60).toFixed(3)}′ ${x >= 0 ? 'E' : 'W'}`;
