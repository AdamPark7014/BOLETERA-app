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
  generateFromPlan,
  sanitizePlanBrief,
  auditAccessibility,
} = require('../dist/index.js');

// Planos leídos por la IA (formato PlanBrief, coordenadas 0–1000): teatro con balcón y arena con pista.
const PLAN_TEATRO = {
  capacity: 3000,
  stage: { x: 350, y: 37, width: 300, height: 100 },
  zones: [
    {
      name: 'Oro Izq',
      points: [
        [120, 175],
        [310, 175],
        [292, 400],
        [90, 375],
      ],
      seated: true,
      level: 0,
      priceRank: 2,
    },
    {
      name: 'VIP',
      points: [
        [329, 175],
        [670, 175],
        [688, 400],
        [311, 400],
      ],
      seated: true,
      level: 0,
      priceRank: 1,
    },
    {
      name: 'Oro Der',
      points: [
        [690, 175],
        [881, 175],
        [910, 375],
        [708, 400],
      ],
      seated: true,
      level: 0,
      priceRank: 2,
    },
    {
      name: 'Plata',
      points: [
        [89, 420],
        [910, 420],
        [930, 650],
        [70, 650],
      ],
      seated: true,
      level: 0,
      priceRank: 3,
    },
    {
      name: 'Balcón',
      points: [
        [60, 700],
        [940, 700],
        [980, 950],
        [20, 950],
      ],
      seated: true,
      level: 1,
      priceRank: 4,
    },
  ],
};
const PLAN_ARENA = {
  capacity: 12000,
  stage: { x: 400, y: 60, width: 200, height: 90 },
  zones: [
    {
      name: 'Pista',
      points: [
        [330, 180],
        [670, 180],
        [670, 620],
        [330, 620],
      ],
      seated: false,
      level: 0,
      priceRank: 1,
    },
    {
      name: 'Lateral A',
      points: [
        [120, 160],
        [300, 160],
        [300, 700],
        [120, 700],
      ],
      seated: true,
      level: 1,
      priceRank: 2,
    },
    {
      name: 'Lateral B',
      points: [
        [700, 160],
        [880, 160],
        [880, 700],
        [700, 700],
      ],
      seated: true,
      level: 1,
      priceRank: 2,
    },
    {
      name: 'Cabecera',
      points: [
        [200, 730],
        [800, 730],
        [860, 940],
        [140, 940],
      ],
      seated: true,
      level: 2,
      priceRank: 3,
    },
  ],
};
const PLANS = [
  ['plano teatro 3,000', PLAN_TEATRO, 3000],
  ['plano arena 12,000', PLAN_ARENA, 12000],
  ['plano teatro 800', PLAN_TEATRO, 800],
];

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
  ...PLANS.map(([n, plan, cap]) => [n, () => generateFromPlan(sanitizePlanBrief(plan, cap))]),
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
// Un mapa desde plano da exactamente el aforo pedido (butacas + pista de pie).
for (const [n, plan, cap] of PLANS) {
  const map = generateFromPlan(sanitizePlanBrief(plan, cap));
  const total = map.sections.reduce(
    (a, s) => a + (s.seats?.length ? s.seats.length : (s.capacity ?? 0)),
    0
  );
  const ok = total === cap;
  console.log(`${ok ? 'OK  ' : 'FAIL'} aforo ${n}: ${total} de ${cap}`);
  if (!ok) failed++;
  // Nace con el cupo legal de sillas de ruedas (si no, el editor no deja guardarlo).
  const acc = auditAccessibility(map);
  const accOk = acc.wheelchairSpaces >= acc.requiredWheelchairSpaces;
  console.log(
    `${accOk ? 'OK  ' : 'FAIL'} accesibles ${n}: ${acc.wheelchairSpaces} de ${acc.requiredWheelchairSpaces}`
  );
  if (!accOk) failed++;
}
// Un plano basura no rompe el motor: se limpia o se rechaza.
const junk = sanitizePlanBrief({ capacity: 'x', zones: [{ points: [[1, 2]] }, 'hola'] }, 500);
console.log(`${junk === null || junk.zones.length === 0 ? 'OK  ' : 'FAIL'} plano basura rechazado`);
if (!(junk === null || junk.zones.length === 0)) failed++;
process.exit(failed ? 1 : 0);
