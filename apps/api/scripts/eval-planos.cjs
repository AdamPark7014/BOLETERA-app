/**
 * Eval del lector de planos (venue-ai.ts → readPlanWithAi) con planos reales.
 *
 * Los planos y la respuesta esperada son datos de clientes: viven fuera del repo, en una carpeta con
 * `esperado.json` (ver C:\dev\datos\proyectos-claude\black-ticket\eval-planos-2026-12-18).
 *
 * Uso (desde apps/api, con el token de la puerta en ANTHROPIC_API_KEY y ANTHROPIC_BASE_URL):
 *   node scripts/eval-planos.cjs <carpeta> [vueltas=1] [filtro]
 *
 * Mide por plano: número de zonas dentro del rango, nombres encontrados, lado del escenario,
 * izquierda/derecha, priceRank cerca/lejos y polígonos encimados. Guarda el detalle en <carpeta>/resultados.
 */
const fs = require('fs');
const path = require('path');

require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'commonjs', esModuleInterop: true },
});
const { readPlanWithAi } = require('../src/modules/venue-layout/venue-ai.ts');

const dir = process.argv[2];
const rounds = Number(process.argv[3] || 1);
const only = process.argv[4] || '';
if (!dir) {
  console.error('Uso: node scripts/eval-planos.cjs <carpeta> [vueltas] [filtro]');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(path.join(dir, 'esperado.json'), 'utf8'));
const outDir = path.join(dir, 'resultados');
fs.mkdirSync(outDir, { recursive: true });

const logger = {
  warn: (m) => console.log('   aviso:', m),
  log: () => {},
  error: (m) => console.log('   error:', m),
};
const norm = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
const centroid = (pts) => {
  const n = pts.length;
  return [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n];
};
function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
/** Zona cuyo nombre coincide exacto (o, si no hay, la que lo contiene). */
function find(zones, name) {
  const n = norm(name);
  return zones.find((z) => norm(z.name) === n) || zones.find((z) => norm(z.name).includes(n));
}

function score(p, brief) {
  const checks = {};
  const zones = brief ? brief.zones : [];
  checks.leyo = Boolean(brief);
  checks.zonas = zones.length >= p.zonas[0] && zones.length <= p.zonas[1];
  const found = p.nombres.filter((n) => find(zones, n));
  checks.nombres = found.length / p.nombres.length;
  if (brief) {
    const cy = brief.stage.y + brief.stage.height / 2;
    checks.escenario =
      p.escenario === 'arriba'
        ? cy < 350
        : p.escenario === 'abajo'
          ? cy > 650
          : cy >= 250 && cy <= 750;
  } else checks.escenario = false;
  checks.izqDer = (p.izqDer || []).every(([l, r]) => {
    const a = find(zones, l);
    const b = find(zones, r);
    return a && b && centroid(a.points)[0] < centroid(b.points)[0];
  });
  if (p.rangoCerca) {
    const a = find(zones, p.rangoCerca[0]);
    const b = find(zones, p.rangoCerca[1]);
    checks.rango = Boolean(a && b && (a.priceRank ?? 9) < (b.priceRank ?? 9));
  }
  // Encimadas: el centro de una zona cae dentro de otra. En un arco el promedio de vértices queda fuera
  // del propio arco; ese caso no se cuenta (no dice nada de la otra zona).
  let overlaps = 0;
  zones.forEach((z, i) => {
    const [x, y] = centroid(z.points);
    if (!inside(x, y, z.points)) return;
    if (zones.some((o, j) => j !== i && inside(x, y, o.points))) overlaps++;
  });
  checks.encimadas = overlaps;
  const pass =
    checks.leyo &&
    checks.zonas &&
    checks.nombres >= 0.8 &&
    checks.escenario &&
    checks.izqDer &&
    checks.rango !== false &&
    overlaps === 0;
  return { pass, checks, got: zones.length };
}

(async () => {
  const rows = [];
  for (const p of spec.planos) {
    if (only && !p.archivo.includes(only)) continue;
    const buf = fs.readFileSync(path.join(dir, p.archivo));
    const ext = path.extname(p.archivo).toLowerCase();
    const mediaType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    for (let r = 0; r < rounds; r++) {
      const t0 = Date.now();
      const brief = await readPlanWithAi(
        logger,
        { mediaType, data: buf.toString('base64') },
        p.aforo,
        ''
      );
      const ms = Date.now() - t0;
      const s = score(p, brief);
      const tag = `${path.basename(p.archivo)}#${r + 1}`;
      fs.writeFileSync(
        path.join(outDir, `${tag.replace(/[^\w.-]/g, '_')}.json`),
        JSON.stringify(brief, null, 1)
      );
      rows.push({ tag, ms, ...s });
      console.log(
        `${s.pass ? 'PASA ' : 'FALLA'} ${tag.padEnd(34)} ${String(Math.round(ms / 1000)).padStart(3)} s  zonas ${s.got} (${p.zonas.join('-')})  nombres ${Math.round(s.checks.nombres * 100)} %  escenario ${s.checks.escenario ? 'ok' : 'mal'}  izq/der ${s.checks.izqDer ? 'ok' : 'mal'}${s.checks.rango === undefined ? '' : `  rango ${s.checks.rango ? 'ok' : 'mal'}`}  encimadas ${s.checks.encimadas}`
      );
    }
  }
  const ok = rows.filter((r) => r.pass).length;
  console.log(
    `\nResultado: ${ok}/${rows.length} pasan · ${Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length / 1000)} s promedio`
  );
  fs.writeFileSync(path.join(outDir, `resumen-${Date.now()}.json`), JSON.stringify(rows, null, 1));
})();
