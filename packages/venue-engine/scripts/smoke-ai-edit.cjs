const assert = require('node:assert/strict');
const {
  applyMapEdits,
  generateLayoutTemplate,
  sanitizeEditOps,
  summarizeMapForEdit,
} = require('../dist/index.js');

const cap = (m) => m.sections.reduce((s, z) => s + (z.seats.length || z.capacity || 0), 0);
const base = generateLayoutTemplate('theater', { capacity: 600, idPrefix: 't' });
const total = cap(base);
const first = base.sections[0];
const run = (ops, map = base) =>
  applyMapEdits(map, sanitizeEditOps(ops, map.sections.length), { idPrefix: 'n' });
const noRepeats = (m) => {
  const ids = m.sections.flatMap((z) => [z.id, ...z.seats.map((s) => s.id)]);
  assert.equal(new Set(ids).size, ids.length, 'identificadores repetidos');
  for (const z of m.sections) {
    const labels = z.seats.map((s) => s.label);
    assert.equal(new Set(labels).size, labels.length, `butacas repetidas en ${z.name}`);
  }
};
const boxOf = (z) => {
  const p = z.seats.length ? z.seats.map((s) => [s.x, s.y]) : z.shape.points;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

const zones = summarizeMapForEdit(base);
assert.equal(zones.length, base.sections.length);
assert.equal(zones[0].capacity, first.seats.length);

// Aforo: sube y baja al número exacto, sin tocar el mapa original.
let r = run([{ op: 'set_capacity', zone: 'z1', count: first.seats.length + 37 }]);
assert.equal(cap(r.map), total + 37);
noRepeats(r.map);
r = run([{ op: 'set_capacity', zone: 'z1', count: 25 }]);
assert.equal(r.map.sections[0].seats.length, 25);
assert.equal(cap(base), total);

// Filas: agregar y quitar deja igual.
r = run([{ op: 'add_rows', zone: 'z1', count: 2, side: 'back' }]);
assert.ok(r.map.sections[0].seats.length > first.seats.length);
noRepeats(r.map);
r = run([{ op: 'remove_rows', zone: 'z1', count: 2, side: 'back' }], r.map);
assert.equal(r.map.sections[0].seats.length, first.seats.length);

// Crecer nunca encima de la zona de atrás: se recorre y conserva su separación.
const scale = base.venue?.scale ?? 40;
const near = (m) => {
  let hits = 0;
  m.sections.forEach((a, i) => {
    for (const b of m.sections.slice(i + 1))
      for (const s of a.seats)
        for (const t of b.seats) if (Math.hypot(s.x - t.x, s.y - t.y) < 0.4 * scale) hits += 1;
  });
  return hits;
};
const tight = {
  version: 3,
  sections: ['a', 'b', 'c'].map((id, k) => ({
    id,
    name: id,
    slug: 'igual',
    color: '#ffffff',
    seats: Array.from({ length: 30 }, (_, i) => ({
      id: `${id}${i}`,
      label: `${Math.floor(i / 10) + 1}-${(i % 10) + 1}`,
      row: String(Math.floor(i / 10) + 1),
      x: (i % 10) * 22,
      y: 100 + (k * 3 + Math.floor(i / 10)) * 36,
    })),
  })),
  viewport: { width: 400, height: 500 },
  venue: { scale: 40, stage: { x: 50, y: 0, width: 100, depth: 60 } },
};
for (const op of [
  { op: 'set_capacity', zone: 'z1', count: 55 },
  { op: 'add_rows', zone: 'z2', count: 2, side: 'back' },
  { op: 'add_rows', zone: 'z2', count: 1, side: 'front' },
  { op: 'add_rows', zone: 'z1', count: 2, side: 'front' },
]) {
  r = run([op], tight);
  assert.equal(near(r.map), 0, `encimadas con ${JSON.stringify(op)}`);
  assert.equal(r.skipped.length, 0);
  assert.equal(
    new Set(r.map.sections.map((z) => z.slug)).size,
    3,
    'identificadores de zona repetidos'
  );
}
r = run([{ op: 'accessible' }]);
assert.ok(/silla de ruedas/.test(r.done[0]));
assert.equal(cap(r.map), total);

// Zonas nuevas: aforo exacto y nunca encima de otra.
for (const side of ['front', 'back', 'left', 'right']) {
  r = run([
    { op: 'add_zone', name: 'Palco VIP', seated: true, count: 43, zone: 'z1', side },
    { op: 'add_zone', name: 'Pista', seated: false, count: 300, side },
  ]);
  assert.equal(cap(r.map), total + 343);
  noRepeats(r.map);
  for (const z of r.map.sections.slice(-2)) {
    const a = boxOf(z);
    for (const o of r.map.sections) {
      if (o === z) continue;
      const b = boxOf(o);
      const hit = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      assert.ok(!hit, `${z.name} (${side}) encima de ${o.name}`);
    }
  }
}

// De butacas a de pie y de regreso.
r = run([{ op: 'convert', zone: 'z1', seated: false, count: 500 }]);
assert.equal(r.map.sections[0].seats.length, 0);
assert.equal(r.map.sections[0].capacity, 500);
r = run([{ op: 'convert', zone: 'z1', seated: true, count: 80 }], r.map);
assert.equal(r.map.sections[0].seats.length, 80);
noRepeats(r.map);

// Unir no pierde lugares; las claves hablan del mapa original aunque antes se quite una zona.
assert.ok(base.sections.length > 1);
r = run([{ op: 'merge', zones: ['z1', 'z2'], name: 'Luneta' }]);
assert.equal(r.map.sections.length, base.sections.length - 1);
assert.equal(cap(r.map), total);
noRepeats(r.map);
r = run([
  { op: 'remove', zone: 'z1' },
  { op: 'rename', zone: 'z2', name: 'Única' },
]);
assert.equal(r.map.sections[0].name, 'Única');

// Mover hacia atrás y regresar deja la butaca en su sitio.
r = run([
  { op: 'move', zone: 'z1', side: 'from_stage', meters: 3 },
  { op: 'move', zone: 'z1', side: 'to_stage', meters: 3 },
]);
assert.ok(Math.abs(r.map.sections[0].seats[0].y - first.seats[0].y) < 1e-6);

// Lo bloqueado no se toca y lo inventado se descarta.
const locked = {
  ...base,
  sections: base.sections.map((z, i) => (i ? z : { ...z, locked: true })),
};
r = run(
  [
    { op: 'remove', zone: 'z1' },
    { op: 'rebuild', template: 'arena', count: 900 },
  ],
  locked
);
assert.equal(r.map, locked);
assert.equal(r.skipped.length, 2);
assert.deepEqual(
  sanitizeEditOps(
    [
      { op: 'remove', zone: 'z99' },
      { op: 'borrar todo' },
      null,
      { op: 'move', zone: 'z1', side: 'left', meters: 9999 },
      { op: 'recolor', zone: 'z1', color: 'red' },
      { op: 'set_capacity', zone: 'z1' },
    ],
    3
  ),
  []
);
r = run([{ op: 'rebuild', template: 'arena', count: 900, names: ['Pista'] }]);
assert.equal(r.map.sections[0].name, 'Pista');
noRepeats(r.map);

// Leer un plano: con poco aforo ninguna zona desaparece, y la que trae aforo escrito lo conserva.
const { generateFromPlan } = require('../dist/index.js');
const rect = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const plan = generateFromPlan({
  capacity: 400,
  stage: { x: 400, y: 50, width: 200, height: 100 },
  zones: [
    { name: 'VIP', points: rect(300, 200, 400, 200), seated: true, priceRank: 1, capacity: 90 },
    { name: 'Oro', points: rect(200, 450, 600, 200), seated: true, priceRank: 2 },
    { name: 'Grada', points: rect(850, 300, 60, 300), seated: true, priceRank: 5 },
  ],
});
assert.equal(cap(plan), 400);
assert.equal(plan.sections.length, 3);
assert.equal(plan.sections[0].seats.length, 90);

console.log('smoke-ai-edit OK');
