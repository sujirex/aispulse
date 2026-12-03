import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, histogram, gridStep, SPEED_EDGES } from '../src/lib/stats.ts';
import { Fleet } from '../src/lib/ais/model.ts';
import { IndiaSim } from '../src/lib/sim.ts';

const NOW = Date.UTC(2026, 11, 3, 12);
function fleet() {
  const f = new Fleet();
  // 419 = India, 230 = Finland, 538 = Marshall Islands
  f.position(419000001, 'india-west', { lat: 21.0, lon: 70.0, t: NOW - 60_000, sog: 12.4, navStat: 0 });
  f.statics(419000001, 'india-west', { shipType: 70, a: 150, b: 30, c: 15, d: 15, imo: 9134270, destination: 'KANDLA', cls: 'A' });
  f.position(419000002, 'india-west', { lat: 21.02, lon: 70.03, t: NOW - 3 * 60_000, sog: 0.1, navStat: 1 });
  f.statics(419000002, 'india-west', { shipType: 84, a: 200, b: 40, cls: 'A' });
  f.position(230000003, 'india-west', { lat: 21.5, lon: 70.4, t: NOW - 45 * 60_000, sog: 0, navStat: 5 });
  f.statics(230000003, 'india-west', { shipType: 37, a: 8, b: 4, cls: 'B' });
  f.position(538000004, 'india-west', { lat: 22.0, lon: 71.0, t: NOW - 200 * 60_000, sog: 31, navStat: 0 });
  return f.list();
}

test('histogram: open-ended last bin, values below the first edge ignored', () => {
  const b = histogram([0.2, 0.5, 2.9, 3, 29.9, 30, 45], SPEED_EDGES);
  assert.equal(b[0].label, '0.5–3'); assert.equal(b[0].n, 2);      // 0.5 and 2.9; 0.2 ignored
  assert.equal(b[1].n, 1);                                         // 3
  assert.equal(b.at(-2)!.n, 1);                                     // 29.9 in 22–30
  assert.equal(b.at(-1)!.label, '30+'); assert.equal(b.at(-1)!.n, 2);
  assert.equal(b.reduce((a, x) => a + x.n, 0), 6);
});

test('counts, classes, completeness and medians', () => {
  const s = computeStats(fleet(), NOW);
  assert.equal(s.total, 4); assert.equal(s.moving, 2); assert.equal(s.anchored, 1); assert.equal(s.moored, 1);
  assert.equal(s.classA, 2); assert.equal(s.classB, 1); assert.equal(s.classUnknown, 1);
  assert.equal(s.withImo, 1); assert.equal(s.withDims, 3); assert.equal(s.withDest, 1);
  assert.equal(s.fresh, 2);                                          // 1 and 3 min; 45 and 200 min are stale
  assert.equal(s.medianSog, (12.4 + 31) / 2);
  assert.equal(s.medianAgeMin, (3 + 45) / 2);
});

test('categories keep their fixed order; navigational status and flags ranked', () => {
  const s = computeStats(fleet(), NOW);
  assert.deepEqual(s.byCat.map((c) => c.key).slice(0, 3), ['cargo', 'tanker', 'passenger']);
  assert.equal(s.byCat.find((c) => c.key === 'cargo')!.n, 1);
  assert.equal(s.byCat.find((c) => c.key === 'pleasure')!.n, 1);
  assert.equal(s.byCat.find((c) => c.key === 'other')!.n, 1);
  assert.equal(s.byNav[0].label, 'Under way using engine'); assert.equal(s.byNav[0].n, 2);
  assert.deepEqual(s.flags.map((f) => [f.label, f.n]), [['India', 2], ['Finland', 1], ['Marshall Islands', 1]]);
  assert.equal(s.lengths.find((b) => b.label === '150–200')!.n, 1);  // 180 m
  assert.equal(s.lengths.find((b) => b.label === '0–20')!.n, 1);     // 12 m
});

test('density grid covers every vessel inside the box and counts movers', () => {
  const s = computeStats(fleet(), NOW);
  assert.equal(s.grid.cells.reduce((a, c) => a + c.n, 0), 4);
  assert.equal(s.grid.cells.reduce((a, c) => a + c.moving, 0), 2);
  assert.ok(s.grid.max >= 1 && s.grid.step > 0);
  assert.ok(gridStep(0.4) === 0.05 && gridStep(5) === 0.25 && gridStep(30) === 2);
});

test('empty fleet and the India simulation', () => {
  const e = computeStats([], NOW);
  assert.equal(e.total, 0); assert.equal(e.medianSog, null); assert.equal(e.grid.cells.length, 0);
  const f = new Fleet(); const sim = new IndiaSim(f); sim.init(); sim.step(60);
  const s = computeStats(f.list('india'));
  assert.equal(s.total, sim.count); assert.ok(s.moving > 0); assert.ok(s.byCat.reduce((a, c) => a + c.n, 0) === s.total);
});
