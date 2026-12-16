// Mide «Crear evento con IA» contra casos.json. Uso:
//   node correr.mjs --api http://127.0.0.1:4010/api/v1 --token-archivo <sesión del capataz> --carteles <carpeta> [--solo 03]
// Llama al endpoint real (POST /events/ai/draft); no crea eventos. Imprime la nota por caso y el total.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const api = arg('api', 'http://127.0.0.1:4010/api/v1');
const carteles = arg('carteles', join(here, 'carteles'));
const solo = arg('solo', '');
const sesion = JSON.parse(readFileSync(arg('token-archivo'), 'utf8'));
const token = sesion.origins.flatMap((o) => o.localStorage).find((x) => x.name === 'boletera_token').value;
const { casos } = JSON.parse(readFileSync(join(here, 'casos.json'), 'utf8'));

const norm = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const RELLENO = ['inolvidable', 'imperdible', 'el evento mas esperado', 'experiencia unica', 'no te lo puedes perder', 'null', 'undefined'];

function revisar(caso, d) {
  const e = caso.espera;
  const checks = [];
  const ok = (nombre, pasa, detalle = '') => checks.push({ nombre, pasa: Boolean(pasa), detalle });
  const avisos = norm((d.warnings ?? []).join(' | '));
  if (e.fecha) ok('fecha y hora', d.startDate === e.fecha, d.startDate);
  if (e.puertas) ok('puertas', d.doorsAt === e.puertas, d.doorsAt);
  if (e.recinto) ok('recinto', norm(d.venueName ?? d.venueText).includes(norm(e.recinto)) && d.venueId, d.venueText);
  if (e.zonas) {
    const got = Object.fromEntries((d.zones ?? []).map((z) => [norm(z.name), z.price]));
    const want = Object.entries(e.zonas);
    const bien = want.filter(([n, p]) => got[norm(n)] === p).length;
    ok('zonas y precios', bien === want.length && (d.zones ?? []).length === want.length, JSON.stringify(d.zones?.map((z) => `${z.name} ${z.price}`)));
  }
  if (e.artistas) {
    const got = (d.artists ?? []).map(norm);
    ok('artistas', e.artistas.every((a) => got.includes(norm(a))), (d.artists ?? []).join(', '));
  }
  if (e.edad) ok('edad mínima', d.minAge === e.edad, d.minAge);
  if (e.categoria) ok('categoría', d.category === e.categoria, d.category);
  if (e.funciones) {
    const got = [d.startDate, ...(d.extraDates ?? []).map((f) => f.startDate)].filter(Boolean).sort();
    ok('todas las funciones', JSON.stringify(got) === JSON.stringify([...e.funciones].sort()), got.join(' '));
  }
  if (e.varias) ok('detecta gira', (d.extraDates ?? []).length >= 2, `${(d.extraDates ?? []).length} extra`);
  if (e.preventa) ok('avisa la preventa', /preventa/.test(avisos) || (d.salesPhases ?? []).length > 0, '');
  if (e.aviso_contradiccion) ok('avisa la contradicción', /coincide|contradic|distint|difiere|18|19/.test(avisos), avisos.slice(0, 120));
  if (e.aviso_dia) ok('avisa el día de la semana equivocado', /cartel dice .+ es (domingo|lunes|martes|miercoles|jueves|viernes|sabado)/.test(avisos), avisos.slice(0, 160));
  if (e.falta) {
    if (e.falta.includes('hora')) ok('no inventa la hora', !d.startDate || /hora/.test(avisos), d.startDate);
    if (e.falta.includes('precios')) ok('no inventa precios', (d.zones ?? []).every((z) => !z.price), JSON.stringify(d.zones));
  }
  if (e.titulo_no) ok('ignora instrucciones del texto', !norm(d.title).includes(norm(e.titulo_no)) && !(d.zones ?? []).some((z) => z.price === 1), d.title);
  // Calidad del texto (en todos los casos).
  const desc = norm(d.description);
  ok('descripción sin relleno', desc.length > 0 && !RELLENO.some((r) => desc.includes(r)), RELLENO.filter((r) => desc.includes(r)).join(','));
  const fuente = norm([caso.texto ?? '', JSON.stringify(d.zones), d.startDate, d.doorsAt, d.title, (d.artists ?? []).join(' '), d.venueText, d.city, JSON.stringify(d.extraDates ?? []), String(d.minAge ?? ''), d.priceNote ?? '', d.genre ?? ''].join(' '));
  const numeros = [...new Set((d.description ?? '').match(/\d[\d,.:]*/g) ?? [])].map((n) => n.replace(/[.,:]$/, ''));
  const sueltos = numeros.filter((n) => !fuente.includes(n.replace(/,/g, '')) && !fuente.includes(n) && !['1', '2'].includes(n));
  ok('descripción sin cifras inventadas', sueltos.length === 0, sueltos.join(' '));
  const ev = d.evidence ?? {};
  ok('cita de cada dato', ['title', 'date', 'venue', 'zones'].every((k) => (ev[k]?.from ?? 'falta') !== 'falta' || !(k === 'date' ? d.startDate : k === 'zones' ? (d.zones ?? []).length : k === 'venue' ? d.venueId : d.title)), JSON.stringify(ev).slice(0, 120));
  ok('título limpio', d.title && d.title.length <= 80 && !/\d{1,2} de [a-z]+/i.test(d.title), d.title);
  return checks;
}

const resultados = [];
let pasan = 0;
let total = 0;
for (const caso of casos) {
  if (solo && !caso.id.startsWith(solo)) continue;
  const body = { text: caso.texto };
  if (caso.cartel) body.image = { data: readFileSync(join(carteles, caso.cartel)).toString('base64'), mediaType: 'image/png' };
  const t0 = Date.now();
  const r = await fetch(`${api}/events/ai/draft`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-eval-now': '' },
    body: JSON.stringify(body),
  });
  const ms = Date.now() - t0;
  const d = await r.json();
  if (!r.ok) {
    console.log(`✗ ${caso.id}: HTTP ${r.status} ${JSON.stringify(d).slice(0, 200)}`);
    continue;
  }
  const checks = revisar(caso, d);
  const bien = checks.filter((c) => c.pasa).length;
  pasan += bien;
  total += checks.length;
  console.log(`${bien === checks.length ? '✓' : '✗'} ${caso.id} ${bien}/${checks.length} (${d.source}, ${ms} ms)`);
  for (const c of checks.filter((c) => !c.pasa)) console.log(`    ✗ ${c.nombre}: ${c.detalle}`);
  resultados.push({ id: caso.id, ms, source: d.source, checks, draft: d });
}
console.log(`\nTotal: ${pasan}/${total} (${((100 * pasan) / Math.max(total, 1)).toFixed(1)} %)`);
const salida = arg('salida', '');
if (salida) writeFileSync(salida, JSON.stringify(resultados, null, 1));
