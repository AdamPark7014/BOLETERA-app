import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cartelDe, destacadoDe } from './datos.ts';
import { claveDia, cuandoEs, etiquetaDia, partesFecha } from './fechas.ts';
import type { EventoInicio } from './tipos.ts';

const t = {
  hoy: 'Hoy',
  enDias: (n: number) => (n === 1 ? 'Mañana' : `En ${n} días`),
  enSemanas: (n: number) => `En ${n} semanas`,
};

// 02:00 UTC del 2 de enero: México 20:00 (1 ene), Cancún 21:00 (1 ene), Tijuana 18:00 (1 ene).
const INSTANTE = '2027-01-02T02:00:00Z';
// 05:30 UTC: México 23:30 del 1 ene; Cancún 00:30 del 2 ene.
const MEDIANOCHE = '2027-01-02T05:30:00Z';

const ev = (startsAt: string, extra: Partial<EventoInicio> = {}): EventoInicio => ({
  id: 'e1',
  slug: 'evento',
  title: 'Evento',
  startsAt,
  category: 'MUSIC',
  venue: { name: 'Recinto', city: 'Cancún' },
  ...extra,
});

test('sin zona todo sigue en la hora de México', () => {
  const p = partesFecha(INSTANTE);
  assert.equal(p.hora, '20:00');
  assert.equal(p.dia, '1');
});

test('con la zona del evento se lee la hora de su recinto', () => {
  assert.equal(partesFecha(INSTANTE, 'America/Cancun').hora, '21:00');
  assert.equal(partesFecha(INSTANTE, 'America/Tijuana').hora, '18:00');
});

test('el día y la etiqueta cambian con la zona (00:30 del sábado en Cancún)', () => {
  assert.equal(claveDia(MEDIANOCHE), '2027-01-01');
  assert.equal(claveDia(MEDIANOCHE, 'America/Cancun'), '2027-01-02');
  assert.equal(etiquetaDia(MEDIANOCHE, 'America/Cancun'), 'Sáb 2');
  assert.equal(etiquetaDia(MEDIANOCHE), 'Vie 1');
});

test('«Hoy» es el de México y el día del evento es el de su recinto', () => {
  const ahora = new Date('2027-01-01T20:00:00Z'); // 14:00 del 1 ene en México
  assert.equal(cuandoEs(MEDIANOCHE, ahora, t), 'Hoy');
  assert.equal(cuandoEs(MEDIANOCHE, ahora, t, 'America/Cancun'), 'Mañana');
});

test('una zona inventada cae en México', () => {
  assert.equal(partesFecha(INSTANTE, 'Mars/Olympus').hora, '20:00');
  assert.equal(claveDia(INSTANTE, 'Mars/Olympus'), '2027-01-01');
});

test('el cartel de un evento de Cancún trae su hora y su zona', () => {
  const c = cartelDe(
    ev(INSTANTE, { timezone: 'America/Cancun' }),
    new Date('2026-12-21T18:00:00Z')
  );
  assert.equal(c.fecha.hora, '21:00');
  assert.equal(c.fecha.zona, 'America/Cancun');
  assert.equal(c.fecha.dia, '2027-01-01');
});

test('la zona del recinto vale cuando el evento no trae la suya', () => {
  const c = cartelDe(
    ev(INSTANTE, { venue: { name: 'Foro', city: 'Tijuana', timezone: 'America/Tijuana' } }),
    new Date('2026-12-21T18:00:00Z')
  );
  assert.equal(c.fecha.hora, '18:00');
  assert.equal(c.fecha.zona, 'America/Tijuana');
});

test('un evento de México queda exactamente como antes', () => {
  const c = cartelDe(ev(INSTANTE), new Date('2026-12-21T18:00:00Z'));
  assert.equal(c.fecha.hora, '20:00');
  assert.equal(c.fecha.zona, 'America/Mexico_City');
});

test('el destacado de Tijuana lee la hora y el día de su recinto', () => {
  const d = destacadoDe(
    ev(INSTANTE, { timezone: 'America/Tijuana' }),
    new Date('2026-12-21T18:00:00Z')
  );
  assert.equal(d.fecha.hora, '18:00');
  assert.equal(d.fecha.zona, 'America/Tijuana');
  assert.match(d.fecha.largo, /18:00/);
});
