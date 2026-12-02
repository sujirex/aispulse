import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Assembler, decode, checksumOk } from '../src/lib/ais/nmea.ts';
import { mmsiInfo, imoValid, decodeEta, shipCategory } from '../src/lib/ais/codes.ts';
import { cpa, greatCircle, rhumb, radioRange } from '../src/lib/nav.ts';
import { route, PORTS, IndiaSim } from '../src/lib/sim.ts';
import { Fleet } from '../src/lib/ais/model.ts';
import { SPECS } from '../src/calculators/index.ts';
const near = (a: number, b: number, tol: number, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} vs ${b}`);

test('type 1 position report (gpsd sample)', () => {
  const s = '!AIVDM,1,1,,A,15RTgt0PAso;90TKcjM8h6g208CQ,0*4A';
  assert.equal(checksumOk(s), true);
  const p = new Assembler().push(s)!; const d = decode(p[0], p[1])!;
  assert.equal(d.type, 1); assert.equal(d.mmsi, 371798000);
  near(d.fields['Speed over ground'] as number, 12.3, 1e-9); near(d.fields['Longitude'] as number, -123.395383, 1e-5); near(d.fields['Latitude'] as number, 48.38163, 1e-5);
  near(d.fields['Course over ground'] as number, 224, 1e-9); assert.equal(d.fields['True heading'], 215);
});
test('type 5 two-part static data (gpsd sample)', () => {
  const a = new Assembler();
  assert.equal(a.push('!AIVDM,2,1,1,A,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1C'), null);
  const p = a.push('!AIVDM,2,2,1,A,88888888880,2*25')!; const d = decode(p[0], p[1])!;
  assert.equal(d.type, 5); assert.equal(d.mmsi, 351759000); assert.equal(d.fields['IMO number'], 9134270);
  assert.equal(d.fields['Call sign'], '3FOF8'); assert.equal(d.fields['Vessel name'], 'EVER DIADEM'); assert.equal(d.fields['Ship type'], 70);
  assert.equal(d.fields['Dimension to bow A'], 225); assert.equal(d.fields['Dimension to stern B'], 70); near(d.fields['Draught'] as number, 12.2, 1e-9);
  assert.equal(d.fields['Destination'], 'NEW YORK');
});
test('codes: MMSI, IMO check digit, ETA packing, categories', () => {
  assert.equal(mmsiInfo(419001234).country, 'India'); assert.equal(mmsiInfo(230175040).country, 'Finland');
  assert.equal(mmsiInfo(970123456).kind.startsWith('AIS-SART'), true); assert.equal(mmsiInfo(992191234).kind, 'Aid to navigation');
  assert.ok(imoValid(9134270)); assert.ok(imoValid(9441350)); assert.ok(!imoValid(9134271));
  const e = decodeEta(794048, new Date(Date.UTC(2026, 11, 2)))!; assert.equal(e.toISOString(), '2026-12-03T23:00:00.000Z');
  assert.equal(shipCategory(84), 'tanker'); assert.equal(shipCategory(52), 'tug'); assert.equal(shipCategory(null), 'other');
});
test('navigation: distances, CPA, radio range', () => {
  const g = greatCircle(18.94, 72.84, 1.26, 103.83), r = rhumb(18.94, 72.84, 1.26, 103.83);
  assert.ok(g.d > 2000 && g.d < 2200, `GC ${g.d}`); assert.ok(r.d >= g.d);
  const head = cpa({ lat: 0, lon: 0, sog: 10, cog: 0 }, { lat: 10 / 60, lon: 0, sog: 10, cog: 180 });
  near(head.cpa, 0, 1e-6); near(head.tcpa, 30, 1e-6);
  const off = cpa({ lat: 0, lon: 0, sog: 10, cog: 0 }, { lat: 10 / 60, lon: 1 / 60, sog: 10, cog: 180 });
  near(off.cpa, 1, 1e-3, 'parallel offset 1 NM');
  near(radioRange(25, 16), 2.22 * (5 + 4), 1e-9);
});
test('India simulation stays on lanes and moves', () => {
  assert.equal(PORTS.length, 12);
  const p = route('kandla', 'haldia'); assert.ok(p.length > 20);
  const f = new Fleet(), s = new IndiaSim(f); s.init();
  const before = f.list('india').map((v) => [v.lat, v.lon]);
  s.step(60);
  const after = f.list('india').map((v) => [v.lat, v.lon]);
  assert.ok(after.some((x, i) => x[0] !== before[i][0]), 'some ships moved');
  assert.ok(f.list('india').every((v) => v.simulated), 'all flagged simulated');
});
test('tool specs compute with defaults and draw clean diagrams', () => {
  for (const spec of SPECS) {
    const d = Object.fromEntries(spec.inputs.map((i) => [i.id, i.default]));
    const r = spec.compute(d);
    assert.ok(!('error' in r), `${spec.key}: ${'error' in r ? r.error : ''}`);
    if (!('error' in r)) { assert.ok(r.values.length <= spec.valueCount); assert.ok(r.steps.length <= spec.stepCount); const s = spec.diagram!(d, r); assert.ok(!/NaN|Infinity/.test(s), `${spec.key} diagram`); }
  }
});
