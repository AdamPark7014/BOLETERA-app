const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { eventWhen, eventZoneNote, sameClockAsPlatform } = require('../dist/event-when.js');

// 21 dic 2026: Ciudad de México UTC-6, Cancún UTC-5 (sin horario de verano), Tijuana UTC-8.
const ahora = new Date('2026-12-21T20:00:00Z'); // 14:00 CDMX, 15:00 Cancún, 12:00 Tijuana

describe('event-when', () => {
  it('Ciudad de México, Monterrey y Mérida llevan el mismo reloj: sin etiqueta', () => {
    for (const zone of ['America/Mexico_City', 'America/Monterrey', 'America/Merida']) {
      assert.equal(sameClockAsPlatform(zone, ahora), true, zone);
      assert.equal(eventZoneNote(zone, ahora), null, zone);
    }
  });

  it('Cancún y Tijuana se dicen con su ciudad', () => {
    assert.equal(sameClockAsPlatform('America/Cancun', ahora), false);
    assert.equal(eventZoneNote('America/Cancun', ahora), 'hora de Cancún');
    assert.equal(eventZoneNote('America/Tijuana', ahora), 'hora de Tijuana');
  });

  it('sin zona o con una zona que no existe vale Ciudad de México', () => {
    assert.equal(eventZoneNote(null, ahora), null);
    assert.equal(eventZoneNote('', ahora), null);
    assert.equal(eventZoneNote('No/Existe', ahora), null);
  });

  it('la hora de la función es la del recinto, no la del equipo', () => {
    const start = '2026-12-22T02:00:00Z'; // 20:00 CDMX, 21:00 Cancún, 18:00 Tijuana
    assert.equal(eventWhen(start, { timezone: 'America/Mexico_City' }, ahora).time, '20:00');
    assert.equal(eventWhen(start, { timezone: 'America/Cancun' }, ahora).time, '21:00');
    assert.equal(eventWhen(start, { timezone: 'America/Tijuana' }, ahora).time, '18:00');
  });

  it('«hoy» es el día del recinto: las 23:00 de Tijuana ya son mañana en Ciudad de México', () => {
    const start = '2026-12-22T07:00:00Z'; // 23:00 del 21 en Tijuana; 01:00 del 22 en CDMX
    assert.equal(eventWhen(start, { timezone: 'America/Tijuana' }, ahora).today, true);
    assert.equal(eventWhen(start, { timezone: 'America/Mexico_City' }, ahora).today, false);
  });

  it('«hoy» de un evento de la madrugada en Cancún cuenta el día de Cancún', () => {
    const start = '2026-12-22T05:30:00Z'; // 00:30 del 22 en Cancún; 23:30 del 21 en CDMX
    const ahoraCancun = new Date('2026-12-22T04:50:00Z'); // 23:50 del 21 en Cancún; 22:50 del 21 en CDMX
    assert.equal(eventWhen(start, { timezone: 'America/Cancun' }, ahoraCancun).today, false);
    assert.equal(eventWhen(start, { timezone: 'America/Mexico_City' }, ahoraCancun).today, true);
  });

  it('la zona del evento manda sobre la del recinto, y sin ella la del recinto', () => {
    const start = '2026-12-22T02:00:00Z';
    const a = eventWhen(
      start,
      { timezone: 'America/Tijuana', venue: { timezone: 'America/Cancun' } },
      ahora
    );
    assert.equal(a.zone, 'America/Tijuana');
    const b = eventWhen(start, { timezone: '', venue: { timezone: 'America/Cancun' } }, ahora);
    assert.equal(b.zone, 'America/Cancun');
    assert.equal(b.note, 'hora de Cancún');
    const c = eventWhen(start, { venue: null }, ahora);
    assert.equal(c.zone, 'America/Mexico_City');
    assert.equal(c.note, null);
  });

  it('sin fecha válida no hay nada que decir', () => {
    assert.equal(eventWhen(null, { timezone: 'America/Cancun' }, ahora), null);
    assert.equal(eventWhen('no es fecha', { timezone: 'America/Cancun' }, ahora), null);
  });
});
