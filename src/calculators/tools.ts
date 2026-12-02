import type { CalculatorSpec, Status } from './types';
import { f, num } from '../lib/format';
import { svg, tag, text, line as ln, circle, arrow, poly, path, esc } from '../lib/svg';
import { cpa, greatCircle, rhumb, radioRange, norm360 } from '../lib/nav';
import { mmsiInfo, imoValid } from '../lib/ais/codes';

const T = 'Tools';

/* ================================================================== */
/* CPA / TCPA                                                           */
/* ================================================================== */
export const cpaSpec: CalculatorSpec = {
  key: 'cpa', base: 'tools', title: 'CPA / TCPA', section: T,
  summary: 'Closest point of approach and time to it · relative motion plot · bearing and range now',
  description: 'CPA and TCPA calculator for two ships on steady course and speed: closest point of approach, time to it, range and bearing now, relative course and speed, with a radar-style relative motion plot.',
  valueCount: 10, stepCount: 4, hasSide: true, hasMeter: true,
  inputs: [
    { kind: 'number', id: 'lat1', label: 'Own ship latitude', unit: '°', default: 60.1, min: -85, max: 85, step: 0.0001, callout: 1 },
    { kind: 'number', id: 'lon1', label: 'Own ship longitude', unit: '°', default: 24.9, min: -180, max: 180, step: 0.0001, callout: 1 },
    { kind: 'number', id: 'sog1', label: 'Own speed', unit: 'kn', default: 12, min: 0, step: 0.1, callout: 2 },
    { kind: 'number', id: 'cog1', label: 'Own course', unit: '°', default: 270, min: 0, max: 360, step: 1, callout: 2 },
    { kind: 'number', id: 'lat2', label: 'Target latitude', unit: '°', default: 60.03, min: -85, max: 85, step: 0.0001, callout: 3 },
    { kind: 'number', id: 'lon2', label: 'Target longitude', unit: '°', default: 24.62, min: -180, max: 180, step: 0.0001, callout: 3 },
    { kind: 'number', id: 'sog2', label: 'Target speed', unit: 'kn', default: 10, min: 0, step: 0.1, callout: 4 },
    { kind: 'number', id: 'cog2', label: 'Target course', unit: '°', default: 15, min: 0, max: 360, step: 1, callout: 4 },
    { kind: 'number', id: 'lim', label: 'CPA limit', unit: 'NM', default: 1, min: 0.05, step: 0.1, hint: 'Your passing distance limit' },
    { kind: 'number', id: 'tlim', label: 'TCPA horizon', unit: 'min', default: 30, min: 1, step: 1 },
  ],
  compute(v) {
    const a = { lat: num(v.lat1), lon: num(v.lon1), sog: num(v.sog1), cog: num(v.cog1) }, b = { lat: num(v.lat2), lon: num(v.lon2), sog: num(v.sog2), cog: num(v.cog2) };
    const lim = num(v.lim) ?? 1, tlim = num(v.tlim) ?? 30;
    if ([a.lat, a.lon, b.lat, b.lon].some((x) => x === null)) return { error: 'Enter both positions' };
    if ([a.sog, a.cog, b.sog, b.cog].some((x) => x === null)) return { error: 'Enter both speeds and courses' };
    const A = a as { lat: number; lon: number; sog: number; cog: number }, B = b as typeof A;
    const r = cpa(A, B);
    if (r.range > 60) return { error: `Ships are ${f(r.range, 0)} NM apart — CPA is meaningful within a few tens of miles` };
    const ahead = r.tcpa > 0 && isFinite(r.tcpa), danger = ahead && r.cpa < lim && r.tcpa <= tlim;
    const status: Status = danger ? 'fail' : ahead && r.cpa < lim ? 'warn' : 'pass';
    const passTime = ahead ? new Date(Date.now() + r.tcpa * 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—';
    return {
      status,
      verdict: !isFinite(r.tcpa) ? 'Same course and speed — range stays constant' : !ahead ? 'Ships are opening — the closest approach has passed'
        : danger ? `Close-quarters: CPA ${f(r.cpa, 2)} NM in ${f(r.tcpa, 1)} min` : r.cpa < lim ? `CPA ${f(r.cpa, 2)} NM is inside the limit, but beyond ${f(tlim, 0)} min` : `Passes clear: CPA ${f(r.cpa, 2)} NM`,
      detail: `Range ${f(r.range, 2)} NM bearing ${f(r.bearing, 0)}° · relative motion ${f(r.relCourse, 0)}° at ${f(r.relSpeed, 1)} kn`,
      hero: { label: 'CPA', value: f(r.cpa, 2), unit: 'NM', sub: '' },
      side: { label: 'TCPA', value: isFinite(r.tcpa) ? f(r.tcpa, 1) : '∞', sub: ahead ? `min · at ${passTime}` : 'min (past)' },
      meter: { label: 'CPA limit vs CPA', ratio: r.cpa > 0 ? lim / r.cpa : 2, text: `limit ${f(lim, 2)} vs CPA ${f(r.cpa, 2)} NM`, warnAt: 0.8 },
      values: [
        { group: 'Now', label: 'Range', value: f(r.range, 2), unit: 'NM' },
        { group: 'Now', label: 'True bearing of target', value: f(r.bearing, 1), unit: '°' },
        { group: 'Now', label: 'Relative bearing', value: f(norm360(r.bearing - A.cog), 1), unit: '°' },
        { group: 'Relative motion', label: 'Relative course', value: f(r.relCourse, 1), unit: '°' },
        { group: 'Relative motion', label: 'Relative speed', value: f(r.relSpeed, 2), unit: 'kn' },
        { group: 'Closest approach', label: 'CPA', value: f(r.cpa, 3), unit: 'NM' },
        { group: 'Closest approach', label: 'CPA', value: f(r.cpa * 1852, 0), unit: 'm' },
        { group: 'Closest approach', label: 'TCPA', value: isFinite(r.tcpa) ? f(r.tcpa, 1) : '∞', unit: 'min' },
        { group: 'Closest approach', label: 'Clock time (local)', value: passTime, unit: '' },
        { group: 'Closest approach', label: 'Own distance run to CPA', value: ahead ? f((A.sog * r.tcpa) / 60, 2) : '—', unit: 'NM' },
      ],
      steps: [
        { expr: `target relative to own ship: Δx = Δλ·60·cos φ, Δy = Δφ·60`, result: `(${f(r.dx, 2)}, ${f(r.dy, 2)}) NM` },
        { expr: `relative velocity v_r = v_target − v_own`, result: `${f(r.relSpeed, 2)} kn @ ${f(r.relCourse, 0)}°` },
        { expr: `TCPA = −(d · v_r) / |v_r|²`, result: `${isFinite(r.tcpa) ? f(r.tcpa, 2) : '∞'} min` },
        { expr: `CPA = |d + v_r·TCPA|`, result: `${f(r.cpa, 3)} NM` },
      ],
      data: { ...r, lim, cog1: A.cog, sog1: A.sog, cog2: B.cog, sog2: B.sog },
    };
  },
  diagram(_v, r) {
    const W = 680, H = 330;
    if (!r) return svg(W, H, 'Relative motion plot', text(W / 2, H / 2, 'Enter both ships', 'cap mid'));
    const d = r.data as ReturnType<typeof cpa> & { lim: number; cog1: number; sog1: number; cog2: number; sog2: number };
    const cx = 200, cy = 165, R = 140;
    const span = Math.max(d.range * 1.15, d.lim * 2.2, 1), k = R / span;
    let b = '';
    for (let i = 1; i <= 4; i++) b += circle(cx, cy, (R * i) / 4, 'ring') + text(cx + 3, cy - (R * i) / 4 + 11, `${f((span * i) / 4, span < 4 ? 1 : 0)}`, 'legend');
    b += circle(cx, cy, d.lim * k, 'limit');
    for (let a = 0; a < 360; a += 30) { const t = (a * Math.PI) / 180; b += ln(cx + Math.sin(t) * (R - 4), cy - Math.cos(t) * (R - 4), cx + Math.sin(t) * R, cy - Math.cos(t) * R, 'grid'); }
    b += text(cx, cy - R - 6, '000°', 'legend mid');
    const tx = cx + d.dx * k, ty = cy - d.dy * k;
    // relative motion line through the target, out to CPA and beyond
    const tc = isFinite(d.tcpa) ? Math.max(0, d.tcpa / 60) : 0, ex = tx + d.rvx * k * Math.max(tc * 1.6, 0.3), ey = ty - d.rvy * k * Math.max(tc * 1.6, 0.3);
    b += `<line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" class="rml"/>`;
    if (d.tcpa > 0 && isFinite(d.tcpa)) {
      const px = tx + d.rvx * k * tc, py = ty - d.rvy * k * tc;
      b += ln(cx, cy, px, py, 'k2 stroke-only dash') + circle(px, py, 5, 'k2') + text(px + 8, py + 4, `CPA ${f(d.cpa, 2)} NM`, 'mono');
    }
    // true vectors (12 min)
    const vec = (x: number, y: number, sog: number, cog: number, kk: 1 | 2 | 3 | 4) => { const L = (sog / 5) * k, t = (cog * Math.PI) / 180; return arrow(x, y, x + Math.sin(t) * L, y - Math.cos(t) * L, kk); };
    b += vec(cx, cy, d.sog1, d.cog1, 2) + vec(tx, ty, d.sog2, d.cog2, 4);
    b += poly([[cx, cy - 9], [cx + 6, cy + 7], [cx - 6, cy + 7]], 'own') + poly([[tx, ty - 8], [tx + 6, ty + 6], [tx - 6, ty + 6]], 'tgt');
    b += tag(1, cx - 18, cy + 18) + tag(3, tx - 16, ty + 16);
    // legend
    const lx = 380;
    b += text(lx, 50, 'Relative motion plot (own ship fixed at centre)', 'cap');
    b += `<line x1="${lx}" y1="78" x2="${lx + 28}" y2="78" class="rml"/>` + text(lx + 36, 82, 'relative motion of target', 'legend');
    b += `<line x1="${lx}" y1="100" x2="${lx + 28}" y2="100" class="k2 stroke-only dash"/>` + text(lx + 36, 104, 'closest point of approach', 'legend');
    b += circle(lx + 14, 122, 8, 'limit') + text(lx + 36, 126, `CPA limit ${f(d.lim, 2)} NM`, 'legend');
    b += text(lx, 160, 'Arrows: true course and speed, 12-minute vectors', 'legend');
    b += text(lx, 190, `Range rings every ${f(span / 4, span < 4 ? 2 : 1)} NM`, 'legend');
    b += tag(2, lx + 10, 220) + text(lx + 26, 224, 'own ship vector', 'legend') + tag(4, lx + 10, 246) + text(lx + 26, 250, 'target vector', 'legend');
    return svg(W, H, 'Relative motion plot showing CPA', b);
  },
  note: 'Assumes both ships hold course and speed, on a local flat-earth frame (accurate within a few tens of miles). AIS positions and courses can lag or be wrong — this is a planning aid, not a substitute for radar plotting and a proper lookout under the COLREGs.',
  next: [{ href: '/tools/distance/', label: 'Distance & ETA' }, { href: '/', label: 'Pick ships on the live map' }],
};

/* ================================================================== */
/* Distance & ETA                                                       */
/* ================================================================== */
const gcPoint = (lat1: number, lon1: number, lat2: number, lon2: number, t: number) => {
  const r = Math.PI / 180, p1 = lat1 * r, l1 = lon1 * r, p2 = lat2 * r, l2 = lon2 * r;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  if (d < 1e-9) return [lat1, lon1];
  const A = Math.sin((1 - t) * d) / Math.sin(d), B = Math.sin(t * d) / Math.sin(d);
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2), y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2), z = A * Math.sin(p1) + B * Math.sin(p2);
  return [Math.atan2(z, Math.hypot(x, y)) / r, Math.atan2(y, x) / r];
};
export const distanceSpec: CalculatorSpec = {
  key: 'distance', base: 'tools', title: 'Distance & ETA', section: T,
  summary: 'Great-circle and rhumb-line distance · initial and constant course · passage time and arrival',
  description: 'Sea distance calculator: great-circle and rhumb-line distance between two positions, initial and constant course, the saving on the great circle, passage time and ETA at a given speed.',
  valueCount: 10, stepCount: 4, hasSide: true,
  inputs: [
    { kind: 'number', id: 'lat1', label: 'From latitude', unit: '°', default: 18.94, min: -85, max: 85, step: 0.0001, callout: 1, hint: 'Mumbai' },
    { kind: 'number', id: 'lon1', label: 'From longitude', unit: '°', default: 72.84, min: -180, max: 180, step: 0.0001, callout: 1 },
    { kind: 'number', id: 'lat2', label: 'To latitude', unit: '°', default: 1.26, min: -85, max: 85, step: 0.0001, callout: 2, hint: 'Singapore' },
    { kind: 'number', id: 'lon2', label: 'To longitude', unit: '°', default: 103.83, min: -180, max: 180, step: 0.0001, callout: 2 },
    { kind: 'number', id: 'v', label: 'Speed', unit: 'kn', default: 14, min: 0.1, step: 0.1, callout: 3 },
    { kind: 'number', id: 'add', label: 'Allowance for routing', unit: '%', default: 0, min: 0, max: 100, step: 1, hint: 'Land, traffic schemes, weather' },
  ],
  compute(v) {
    const la1 = num(v.lat1), lo1 = num(v.lon1), la2 = num(v.lat2), lo2 = num(v.lon2), sp = num(v.v), add = num(v.add) ?? 0;
    if ([la1, lo1, la2, lo2].some((x) => x === null)) return { error: 'Enter both positions' };
    if (!sp || sp <= 0) return { error: 'Enter a speed above 0' };
    const g = greatCircle(la1!, lo1!, la2!, lo2!), rh = rhumb(la1!, lo1!, la2!, lo2!);
    const dist = g.d * (1 + add / 100), hrs = dist / sp, eta = new Date(Date.now() + hrs * 3600000);
    const final = norm360(greatCircle(la2!, lo2!, la1!, lo1!).brg + 180);
    return {
      status: 'info',
      verdict: `${f(dist, 0)} NM · ${Math.floor(hrs / 24) ? `${Math.floor(hrs / 24)} d ` : ''}${f(hrs % 24, 1)} h at ${f(sp, 1)} kn`,
      detail: `Great circle saves ${f(rh.d - g.d, 1)} NM (${f(((rh.d - g.d) / rh.d) * 100, 2)} %) over the rhumb line`,
      hero: { label: 'Great-circle distance', value: f(g.d, 1), unit: 'NM', sub: '' },
      side: { label: 'ETA (your time zone)', value: eta.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), sub: eta.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) },
      values: [
        { group: 'Great circle', label: 'Distance', value: f(g.d, 1), unit: 'NM' },
        { group: 'Great circle', label: 'Distance', value: f(g.d * 1.852, 0), unit: 'km' },
        { group: 'Great circle', label: 'Initial course', value: f(g.brg, 1), unit: '°' },
        { group: 'Great circle', label: 'Final course', value: f(final, 1), unit: '°' },
        { group: 'Rhumb line', label: 'Distance', value: f(rh.d, 1), unit: 'NM' },
        { group: 'Rhumb line', label: 'Constant course', value: f(rh.brg, 1), unit: '°' },
        { group: 'Passage', label: 'With allowance', value: f(dist, 1), unit: 'NM' },
        { group: 'Passage', label: 'Time', value: f(hrs, 1), unit: 'h' },
        { group: 'Passage', label: 'Days', value: f(hrs / 24, 2), unit: 'd' },
        { group: 'Passage', label: 'Day\'s run', value: f(sp * 24, 0), unit: 'NM' },
      ],
      steps: [
        { expr: 'haversine: a = sin²(Δφ/2) + cos φ₁·cos φ₂·sin²(Δλ/2); d = 2R·asin √a', result: `${f(g.d, 2)} NM` },
        { expr: 'rhumb: Δψ = ln(tan(π/4 + φ₂/2)/tan(π/4 + φ₁/2)); d = √(Δφ² + q²Δλ²)·R', result: `${f(rh.d, 2)} NM` },
        { expr: `t = d·(1 + ${f(add, 0)} %) / ${f(sp, 1)} kn`, result: `${f(hrs, 2)} h` },
        { expr: 'ETA = now + t', result: eta.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) },
      ],
      data: { la1, lo1, la2, lo2 },
    };
  },
  diagram(_v, r) {
    const W = 680, H = 320;
    if (!r) return svg(W, H, 'Route', text(W / 2, H / 2, 'Enter two positions', 'cap mid'));
    const { la1, lo1, la2, lo2 } = r.data as Record<string, number>;
    const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));
    const gc = Array.from({ length: 65 }, (_, i) => gcPoint(la1, lo1, la2, lo2, i / 64));
    let dl = lo2 - lo1; if (Math.abs(dl) > 180) dl -= Math.sign(dl) * 360;
    const unwrap = (lo: number) => { let x = lo - lo1; if (x > 180) x -= 360; if (x < -180) x += 360; return lo1 + x; };
    const all = [...gc.map(([a, b]) => [a, unwrap(b)]), [la1, lo1], [la2, lo1 + dl]];
    const xs = all.map((p) => p[1]), ys = all.map((p) => merc(p[0]));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = 40, sx = (W - 2 * pad) / Math.max(1e-6, (x1 - x0) * Math.PI / 180), sy = (H - 2 * pad) / Math.max(1e-6, y1 - y0), s = Math.min(sx, sy);
    const X = (lo: number) => pad + ((lo - x0) * Math.PI / 180) * s + ((W - 2 * pad) - (x1 - x0) * Math.PI / 180 * s) / 2;
    const Y = (la: number) => H - pad - (merc(la) - y0) * s - ((H - 2 * pad) - (y1 - y0) * s) / 2;
    let b = `<rect x="${pad / 2}" y="${pad / 2}" width="${W - pad}" height="${H - pad}" class="frame"/>`;
    for (let lo = Math.ceil(x0 / 5) * 5; lo <= x1; lo += 5) b += ln(X(lo), pad / 2, X(lo), H - pad / 2, 'grid') + text(X(lo), H - pad / 2 - 4, `${((lo + 540) % 360) - 180}°`, 'legend mid');
    b += `<polyline points="${gc.map(([a, o]) => `${X(unwrap(o)).toFixed(1)},${Y(a).toFixed(1)}`).join(' ')}" class="curve"/>`;
    b += ln(X(lo1), Y(la1), X(lo1 + dl), Y(la2), 'curve2');
    b += circle(X(lo1), Y(la1), 6, 'own') + circle(X(lo1 + dl), Y(la2), 6, 'tgt') + tag(1, X(lo1) - 16, Y(la1) - 14) + tag(2, X(lo1 + dl) + 16, Y(la2) - 14);
    b += `<line x1="${W - 230}" y1="40" x2="${W - 205}" y2="40" class="curve"/>` + text(W - 198, 44, 'great circle (shortest)', 'legend') + `<line x1="${W - 230}" y1="60" x2="${W - 205}" y2="60" class="curve2"/>` + text(W - 198, 64, 'rhumb line (constant course)', 'legend');
    b += text(pad / 2 + 6, pad / 2 + 16, 'Mercator projection', 'legend');
    return svg(W, H, 'Great circle and rhumb line on a Mercator chart', b);
  },
  note: 'Spherical Earth (mean radius 3440.065 NM): accurate to about 0.5 % against the ellipsoid. Real routes go round land and follow traffic separation schemes — use the allowance for that.',
};

/* ================================================================== */
/* AIS radio range                                                      */
/* ================================================================== */
export const radioSpec: CalculatorSpec = {
  key: 'radio-range', base: 'tools', title: 'AIS Radio Range', section: T,
  summary: 'VHF radio horizon between a ship\'s AIS antenna and a receiver · will a receiver hear the sea lane?',
  description: 'AIS VHF range calculator: radio horizon between the ship antenna and a shore receiver from both heights (4/3 Earth radius), and whether a sea lane at a given distance is within reach.',
  valueCount: 7, stepCount: 3, hasSide: true, hasMeter: true,
  inputs: [
    { kind: 'number', id: 'h1', label: 'Ship antenna height', unit: 'm', default: 25, min: 0, step: 1, callout: 1, hint: 'Large ship 25–40 · small craft 3–6' },
    { kind: 'number', id: 'h2', label: 'Receiver antenna height', unit: 'm', default: 15, min: 0, step: 1, callout: 2, hint: 'Above sea level: ground elevation + mast' },
    { kind: 'number', id: 'dist', label: 'Distance to the sea lane', unit: 'NM', default: 30, min: 0, step: 1, callout: 3 },
  ],
  compute(v) {
    const h1 = num(v.h1), h2 = num(v.h2), dist = num(v.dist) ?? 0;
    if (h1 === null || h2 === null) return { error: 'Enter both antenna heights' };
    const R = radioRange(h1, h2), d1 = 2.22 * Math.sqrt(h1), d2 = 2.22 * Math.sqrt(h2);
    const ok = dist <= R;
    return {
      status: ok ? (dist <= R * 0.8 ? 'pass' : 'warn') : 'fail',
      verdict: ok ? `The lane at ${f(dist, 0)} NM is inside the ${f(R, 1)} NM horizon` : `The lane at ${f(dist, 0)} NM is beyond the ${f(R, 1)} NM horizon`,
      detail: 'Line-of-sight estimate; terrain, buildings, cable losses and antenna gain change real reception',
      hero: { label: 'Radio horizon', value: f(R, 1), unit: 'NM', sub: '' },
      side: { label: 'In km', value: f(R * 1.852, 0), sub: 'km' },
      meter: { label: 'Lane distance vs horizon', ratio: R > 0 ? dist / R : 2, text: `${f(dist, 0)} of ${f(R, 1)} NM`, warnAt: 0.8 },
      values: [
        { group: 'Horizons', label: 'Ship antenna alone', value: f(d1, 1), unit: 'NM' },
        { group: 'Horizons', label: 'Receiver alone', value: f(d2, 1), unit: 'NM' },
        { group: 'Horizons', label: 'Combined', value: f(R, 1), unit: 'NM' },
        { group: 'For a small craft (h = 4 m)', label: 'Combined horizon', value: f(radioRange(4, h2), 1), unit: 'NM' },
        { group: 'To reach the lane', label: 'Receiver height needed', value: dist > d1 ? f(((dist - d1) / 2.22) ** 2, 0) : '0', unit: 'm' },
        { group: 'To reach the lane', label: 'Margin', value: f(R - dist, 1), unit: 'NM' },
        { group: 'To reach the lane', label: 'Lane distance', value: f(dist * 1.852, 0), unit: 'km' },
      ],
      steps: [
        { expr: `d₁ = 2.22·√h₁ = 2.22·√${f(h1, 0)}`, result: `${f(d1, 2)} NM` },
        { expr: `d₂ = 2.22·√h₂ = 2.22·√${f(h2, 0)}`, result: `${f(d2, 2)} NM` },
        { expr: 'range = d₁ + d₂ (4/3 Earth radius for VHF)', result: `${f(R, 2)} NM` },
      ],
      data: { h1, h2, R, d1, d2, dist },
    };
  },
  diagram(_v, r) {
    const W = 680, H = 280;
    if (!r) return svg(W, H, 'Radio horizon', text(W / 2, H / 2, 'Enter the heights', 'cap mid'));
    const d = r.data as { h1: number; h2: number; R: number; d1: number; d2: number; dist: number };
    const cx = W / 2, cy = 1500, Rr = 1300, span = Math.max(d.R, d.dist) * 1.1, ang = (x: number) => ((x / span) * 0.42);
    const pt = (x: number, h = 0) => { const a = ang(x); return [cx + Math.sin(a) * (Rr + h), cy - Math.cos(a) * (Rr + h)]; };
    const shipX = -d.d1, recX = d.d2;
    let b = path(`M${pt(-span)[0]} ${pt(-span)[1]} A${Rr} ${Rr} 0 0 1 ${pt(span)[0]} ${pt(span)[1]} L${W} ${H} L0 ${H} Z`, 'sea');
    const [sx, sy] = pt(shipX), [rx, ry] = pt(recX), mh = (h: number) => 14 + h * 1.6;
    const [sx2, sy2] = pt(shipX, mh(d.h1)), [rx2, ry2] = pt(recX, mh(d.h2));
    b += ln(sx, sy, sx2, sy2, 'mast') + poly([[sx - 18, sy], [sx + 18, sy], [sx + 12, sy + 9], [sx - 12, sy + 9]], 'own') + circle(sx2, sy2, 4, 'k1');
    b += ln(rx, ry, rx2, ry2, 'mast') + circle(rx2, ry2, 4, 'k2') + `<rect x="${rx - 10}" y="${ry - 6}" width="20" height="10" class="frame"/>`;
    b += ln(sx2, sy2, rx2, ry2, 'k5 stroke-only dash');
    const [tx, ty] = pt(0); b += circle(tx, ty, 3, 'k5');
    b += tag(1, sx2 - 18, sy2 - 6) + tag(2, rx2 + 16, ry2 - 6);
    b += text(sx, sy + 26, `ship ${f(d.h1, 0)} m`, 'legend mid') + text(rx, ry + 26, `receiver ${f(d.h2, 0)} m`, 'legend mid');
    b += text(cx, 40, `radio horizon ${f(d.R, 1)} NM (${f(d.d1, 1)} + ${f(d.d2, 1)})`, 'mono mid');
    if (d.dist > 0) { const [lx, ly] = pt(recX - d.dist); b += ln(lx, ly - 30, lx, ly + 8, 'k3 stroke-only') + text(lx, ly - 34, `lane ${f(d.dist, 0)} NM`, 'legend mid') + tag(3, lx, ly + 22); }
    return svg(W, H, 'Ship and receiver antennas with the radio horizon', b);
  },
  note: 'Uses the standard 4/3-Earth-radius radio horizon (2.22·√h NM, h in metres). Real AIS reception often reaches a little further over water and much less behind terrain. Useful when planning your own AIS receiver.',
};

/* ================================================================== */
/* MMSI & IMO                                                           */
/* ================================================================== */
export const mmsiSpec: CalculatorSpec = {
  key: 'mmsi', base: 'tools', title: 'MMSI & IMO Check', section: T,
  summary: 'Station type and flag from an MMSI · IMO number check digit',
  description: 'MMSI decoder and IMO number checker: what an MMSI identifies (ship, coast station, AtoN, SART, EPIRB), its Maritime Identification Digits and flag, and whether an IMO number passes its check digit.',
  valueCount: 8, stepCount: 4, hasSide: true,
  inputs: [
    { kind: 'number', id: 'mmsi', label: 'MMSI', unit: '9 digits', default: 419001234, min: 0, step: 1, callout: 1 },
    { kind: 'number', id: 'imo', label: 'IMO number', unit: '7 digits', default: 9441350, min: 0, step: 1, callout: 2 },
  ],
  compute(v) {
    const m = num(v.mmsi), imo = num(v.imo);
    if (m === null || m <= 0 || m > 999999999) return { error: 'Enter a 9-digit MMSI' };
    const info = mmsiInfo(Math.round(m));
    const okImo = imo ? imoValid(Math.round(imo)) : null;
    const dg = imo ? String(Math.round(imo)).split('').map(Number) : [];
    const sum = dg.length === 7 ? dg.slice(0, 6).reduce((s, x, i) => s + x * (7 - i), 0) : 0;
    return {
      status: info.valid && okImo !== false ? 'pass' : 'warn',
      verdict: `${info.kind}${info.country ? ` · ${info.country}` : ''}`,
      detail: okImo === null ? 'No IMO number entered' : okImo ? `IMO ${Math.round(imo!)} passes the check digit` : `IMO ${Math.round(imo!)} fails the check digit — likely a typing or broadcast error`,
      hero: { label: 'Flag', value: info.country || '—', unit: '', sub: '' },
      side: { label: 'MID', value: info.mid || '—', sub: 'maritime identification digits' },
      values: [
        { group: 'MMSI', label: 'Number', value: String(Math.round(m)).padStart(9, '0'), unit: '' },
        { group: 'MMSI', label: 'Station type', value: info.kind, unit: '' },
        { group: 'MMSI', label: 'MID', value: info.mid || '—', unit: '' },
        { group: 'MMSI', label: 'Country / area', value: info.country || 'not allocated', unit: '' },
        { group: 'IMO', label: 'Number', value: imo ? String(Math.round(imo)) : '—', unit: '' },
        { group: 'IMO', label: 'Weighted sum', value: dg.length === 7 ? String(sum) : '—', unit: '' },
        { group: 'IMO', label: 'Check digit', value: dg.length === 7 ? `${sum % 10} vs ${dg[6]}` : '—', unit: '' },
        { group: 'IMO', label: 'Result', value: okImo === null ? '—' : okImo ? 'valid' : 'invalid', unit: '' },
      ],
      steps: [
        { expr: 'Ship station: MID = first 3 digits; 00 coast, 0 group, 111 SAR aircraft, 99 AtoN, 970/972/974 SART/MOB/EPIRB', result: info.mid || '—' },
        { expr: 'MID → ITU allocation table', result: info.country || 'unknown' },
        { expr: dg.length === 7 ? `${dg.slice(0, 6).map((x, i) => `${x}×${7 - i}`).join(' + ')}` : 'IMO: digits 1–6 weighted 7…2', result: dg.length === 7 ? String(sum) : '—' },
        { expr: 'last digit of the sum must equal the 7th digit', result: okImo === null ? '—' : okImo ? 'match' : 'no match' },
      ],
      data: { m: String(Math.round(m)).padStart(9, '0'), mid: info.mid, imo: dg },
    };
  },
  diagram(_v, r) {
    const W = 680, H = 230;
    if (!r) return svg(W, H, 'MMSI digits', text(W / 2, H / 2, 'Enter an MMSI', 'cap mid'));
    const d = r.data as { m: string; mid: string; imo: number[] };
    const midAt = d.mid ? d.m.indexOf(d.mid) : -1;
    let b = text(40, 34, 'MMSI', 'cap') + tag(1, 90, 30);
    d.m.split('').forEach((c, i) => {
      const x = 40 + i * 52, inMid = midAt >= 0 && i >= midAt && i < midAt + 3;
      b += `<rect x="${x}" y="46" width="44" height="50" rx="8" class="${inMid ? 'digit mid' : 'digit'}"/>` + text(x + 22, 78, c, 'mono mid big');
    });
    if (midAt >= 0) b += ln(40 + midAt * 52, 106, 40 + midAt * 52 + 148, 106, 'k1 stroke-only') + text(40 + midAt * 52 + 74, 124, `MID ${d.mid}`, 'legend mid');
    if (d.imo.length === 7) {
      b += text(40, 158, 'IMO', 'cap') + tag(2, 80, 154);
      d.imo.forEach((x, i) => { const X = 40 + i * 52; b += `<rect x="${X}" y="166" width="44" height="40" rx="8" class="${i === 6 ? 'digit chk' : 'digit'}"/>` + text(X + 22, 192, String(x), 'mono mid big') + (i < 6 ? text(X + 22, 222, `×${7 - i}`, 'legend mid') : text(X + 22, 222, 'check', 'legend mid')); });
    }
    return svg(W, H, 'MMSI digits with the MID highlighted and the IMO check digit', b);
  },
  note: 'MID table from the ITU allocation (as listed on Wikipedia, Dec 2026). AIS identities are entered by the crew and are sometimes wrong — a failing IMO check digit is a common sign.',
};

export const toolSpecs = [cpaSpec, distanceSpec, radioSpec, mmsiSpec];
export { esc };
