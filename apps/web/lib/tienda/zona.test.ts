import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fechaConAnio, horaCorta } from './fechas.ts';
import { ZONA_PLATAFORMA, esOtraZona, zonaDelEvento, zonaValida } from './zona.ts';
import {
  dayKey,
  formatEventDate,
  formatEventDateTime,
  formatEventLong,
  formatTime,
} from '../../../../packages/ui/src/lib/format.ts';

// 02:00 UTC del 2 de enero de 2027: Ciudad de México 20:00 (1 ene), Cancún 21:00 (1 ene), Tijuana 18:00 (1 ene).
const INSTANTE = '2027-01-02T02:00:00Z';
// 05:30 UTC: México 23:30 del 1 ene, Cancún 00:30 del 2 ene.
const MEDIANOCHE = '2027-01-02T05:30:00Z';

test('la zona sale del evento, luego del recinto, y si no hay, de la plataforma', () => {
  assert.equal(zonaDelEvento({ timezone: 'America/Cancun' }), 'America/Cancun');
  assert.equal(zonaDelEvento({ venue: { timezone: 'America/Tijuana' } }), 'America/Tijuana');
  assert.equal(
    zonaDelEvento({ timezone: 'America/Cancun', venue: { timezone: 'America/Tijuana' } }),
    'America/Cancun'
  );
  assert.equal(zonaDelEvento({}), ZONA_PLATAFORMA);
  assert.equal(zonaDelEvento(null), ZONA_PLATAFORMA);
  assert.equal(zonaDelEvento(undefined), ZONA_PLATAFORMA);
});

test('una zona que Intl no conoce nunca revienta: cae en la de la plataforma', () => {
  assert.equal(zonaValida('Mars/Olympus'), ZONA_PLATAFORMA);
  assert.equal(zonaValida('  '), ZONA_PLATAFORMA);
  assert.equal(zonaValida(null), ZONA_PLATAFORMA);
  assert.equal(horaCorta(INSTANTE, 'Mars/Olympus'), '20:00');
  assert.equal(formatTime(INSTANTE, 'Mars/Olympus'), '20:00');
});

test('«hora de Cancún» solo si el evento no es de la Ciudad de México', () => {
  assert.equal(esOtraZona('America/Mexico_City'), false);
  assert.equal(esOtraZona(undefined), false);
  assert.equal(esOtraZona('Mars/Olympus'), false);
  assert.equal(esOtraZona('America/Cancun'), true);
  assert.equal(esOtraZona('America/Tijuana'), true);
});

test('la hora de la tienda es la del recinto, no la del navegador ni la de México', () => {
  assert.equal(horaCorta(INSTANTE), '20:00');
  assert.equal(horaCorta(INSTANTE, 'America/Mexico_City'), '20:00');
  assert.equal(horaCorta(INSTANTE, 'America/Cancun'), '21:00');
  assert.equal(horaCorta(INSTANTE, 'America/Tijuana'), '18:00');
  assert.equal(formatTime(INSTANTE, 'America/Cancun'), '21:00');
  assert.equal(formatTime(INSTANTE, 'America/Tijuana'), '18:00');
  assert.equal(formatTime(INSTANTE), '20:00');
});

test('el día también cambia con la zona del evento', () => {
  assert.equal(dayKey(MEDIANOCHE), '2027-01-01');
  assert.equal(dayKey(MEDIANOCHE, 'America/Cancun'), '2027-01-02');
  assert.match(fechaConAnio(MEDIANOCHE), /viernes 1 de enero de 2027/i);
  assert.match(fechaConAnio(MEDIANOCHE, 'America/Cancun'), /sábado 2 de enero de 2027/i);
  assert.equal(formatEventDate(MEDIANOCHE, 'America/Cancun'), 'Sáb 2 de ene');
  assert.equal(formatEventDate(MEDIANOCHE), 'Vie 1 de ene');
});

test('los formatos de evento de @boletera/ui llevan la hora del recinto', () => {
  assert.equal(formatEventDateTime(INSTANTE), 'Vie 1 de ene · 20:00');
  assert.equal(formatEventDateTime(INSTANTE, 'America/Cancun'), 'Vie 1 de ene · 21:00');
  assert.equal(formatEventDateTime(INSTANTE, 'America/Tijuana'), 'Vie 1 de ene · 18:00');
  assert.equal(formatEventLong(MEDIANOCHE, 'America/Cancun'), 'Sábado, 2 de enero, 00:30');
  assert.equal(formatEventLong(MEDIANOCHE), 'Viernes, 1 de enero, 23:30');
});

test('Tijuana cambia de horario junto con Estados Unidos, México ya no: se lee la del recinto en cada fecha', () => {
  // En verano Tijuana (PDT, UTC-7) va a la par de la hora de México (CST fija, UTC-6)... una hora antes.
  assert.equal(horaCorta('2027-07-02T02:00:00Z', 'America/Tijuana'), '19:00');
  assert.equal(horaCorta('2027-07-02T02:00:00Z'), '20:00');
  // En invierno (PST, UTC-8) son dos horas antes.
  assert.equal(horaCorta('2027-01-02T02:00:00Z', 'America/Tijuana'), '18:00');
});

test('el recinto puede venir como nombre (cuenta, billetera): ahí no hay zona y se lee en México', () => {
  assert.equal(zonaDelEvento({ venue: 'Foro Cancún' }), ZONA_PLATAFORMA);
  assert.equal(
    zonaDelEvento({ timezone: 'America/Cancun', venue: 'Foro Cancún' }),
    'America/Cancun'
  );
});
