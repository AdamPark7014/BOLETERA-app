/**
 * Las plantillas no deben encimar butacas ni meterlas en el escenario.
 * Falla si dos butacas quedan a menos de MIN_GAP unidades del mapa o si una cae dentro del escenario.
 */
const {
  generateArenaTemplate,
  generateTheaterTemplate,
  generateStadiumTemplate,
  generateFestivalTemplate,
  generateRealVenue,
  REAL_VENUES,
} = require('../dist/index.js');

const MIN_GAP = 14; // el paso entre butacas es ~22; menos de 14 se ve encimado
const CASES = [
  ['arena', generateArenaTemplate],
  ['arena 18,000', (o) => generateArenaTemplate({ ...o, capacity: 18000 })],
  ['teatro', generateTheaterTemplate],
  [
    'teatro 900 en 6 zonas',
    (o) => generateTheaterTemplate({ ...o, capacity: 900, sectionCount: 6 }),
  ],
  [
    'teatro 2,500 en 5 zonas',
    (o) => generateTheaterTemplate({ ...o, capacity: 2500, sectionCount: 5 }),
  ],
  ['estadio', generateStadiumTemplate],
  ['festival', generateFestivalTemplate],
  ['festival 3,000', (o) => generateFestivalTemplate({ ...o, capacity: 3000 })],
  ...REAL_VENUES.map((v) => [`real ${v.id}`, () => generateRealVenue(v.id)]),
];

let failed = 0;
for (const [name, gen] of CASES) {
  const map = gen({});
  const seats = map.sections.flatMap((s) => s.seats.map((seat) => ({ ...seat, sec: s.id })));
  const cell = MIN_GAP;
  const grid = new Map();
  let close = 0;
  let example = '';
  for (const s of seats) {
    const gx = Math.floor(s.x / cell);
    const gy = Math.floor(s.y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const o of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d < MIN_GAP) {
            close++;
            if (!example) example = `${o.sec}/${o.label} y ${s.sec}/${s.label} a ${d.toFixed(1)}`;
          }
        }
      }
    }
    const k = `${gx},${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s);
  }
  const st = map.venue?.stage;
  let inStage = 0;
  if (st) {
    const depth = st.depth ?? st.height ?? 0;
    for (const s of seats) {
      if (s.x > st.x && s.x < st.x + st.width && s.y > st.y && s.y < st.y + depth) inStage++;
    }
  }
  const ok = close === 0 && inStage === 0 && seats.length > 0;
  console.log(
    `${ok ? 'OK  ' : 'FAIL'} ${name}: ${seats.length} butacas, ${close} encimadas, ${inStage} en el escenario o la cancha${example ? ` (p. ej. ${example})` : ''}`
  );
  if (!ok) failed++;
}
// Los recintos reales deben dar su aforo oficial exacto.
for (const v of REAL_VENUES) {
  // Butacas numeradas + aforo de las zonas de pie (pista general).
  const n = generateRealVenue(v.id).sections.reduce(
    (a, s) => a + (s.seats?.length ? s.seats.length : (s.capacity ?? 0)),
    0
  );
  const ok = n === v.officialCapacity;
  console.log(`${ok ? 'OK  ' : 'FAIL'} aforo ${v.id}: ${n} de ${v.officialCapacity}`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
