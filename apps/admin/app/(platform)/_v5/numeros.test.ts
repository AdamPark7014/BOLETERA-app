import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cuandoEs, diasHasta } from './numeros.ts';

// Todo se cuenta por día de calendario de México (UTC-6 en diciembre), no por horas corridas.
const MX = (dia: string, hora: string) => Date.parse(`${dia}T${hora}-06:00`);

test('un evento de mañana a las 20:00 es «Mañana» aunque falten 36 horas', () => {
  const ahora = MX('2026-12-21', '08:00:00');
  const inicio = new Date(MX('2026-12-22', '20:00:00')).toISOString();
  assert.equal(diasHasta(inicio, ahora), 1);
  assert.equal(cuandoEs(diasHasta(inicio, ahora)), 'Mañana');
});

test('el mismo día es «Hoy», también pasada la medianoche en UTC', () => {
  // 20:00 en México del 21 = 02:00 UTC del 22: el día en México sigue siendo el 21.
  const ahora = MX('2026-12-21', '20:30:00');
  const inicio = new Date(MX('2026-12-21', '22:00:00')).toISOString();
  assert.equal(diasHasta(inicio, ahora), 0);
  assert.equal(cuandoEs(0), 'Hoy');
});

test('en tres días y hacia atrás', () => {
  const ahora = MX('2026-12-21', '23:59:00');
  assert.equal(diasHasta(new Date(MX('2026-12-24', '00:01:00')).toISOString(), ahora), 3);
  assert.equal(cuandoEs(3), 'En 3 días');
  assert.equal(diasHasta(new Date(MX('2026-12-20', '23:00:00')).toISOString(), ahora), -1);
  assert.equal(cuandoEs(-1), 'Ayer');
  assert.equal(cuandoEs(-4), 'Hace 4 días');
});

test('1 día y 12 h de cuenta regresiva no es «En 2 días»', () => {
  const ahora = MX('2026-12-21', '08:00:00');
  const inicio = MX('2026-12-22', '20:00:00');
  assert.ok(inicio - ahora > 36 * 3_600_000 - 1);
  assert.equal(cuandoEs(diasHasta(inicio, ahora)), 'Mañana');
});

test('fechas rotas no truenan', () => {
  assert.equal(diasHasta('no es fecha', Date.now()), 0);
});
