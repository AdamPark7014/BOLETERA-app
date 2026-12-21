const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const {
  addFieldDays,
  addFieldMonths,
  dayKeyInZone,
  dayStartDaysAgo,
  eventTimeZone,
  fieldIssue,
  fieldToInstant,
  fieldToIso,
  fieldToIsoKeeping,
  instantToField,
  isFieldValue,
  moveInstantKeepingClock,
  resolveVenueZone,
  zoneCity,
  zoneLabel,
  zoneMismatch,
  zoneNote,
} = require('../dist/event-time.js');

const MX = 'America/Mexico_City';
const TIJUANA = 'America/Tijuana';
const CANCUN = 'America/Cancun';
const MADRID = 'Europe/Madrid';

describe('texto del campo <-> instante, en la zona del recinto', () => {
  const casos = [
    // [zona, texto del campo, instante esperado]
    [MX, '2026-12-22T18:30', '2026-12-23T00:30:00.000Z'],
    [CANCUN, '2026-12-22T18:30', '2026-12-22T23:30:00.000Z'],
    [TIJUANA, '2026-12-22T18:30', '2026-12-23T02:30:00.000Z'],
    [TIJUANA, '2026-07-15T18:30', '2026-07-16T01:30:00.000Z'],
    [MADRID, '2026-12-22T18:30', '2026-12-22T17:30:00.000Z'],
    [MADRID, '2026-07-15T18:30', '2026-07-15T16:30:00.000Z'],
    [TIJUANA, '2026-12-22T00:00', '2026-12-22T08:00:00.000Z'],
    [CANCUN, '2026-12-22T00:00', '2026-12-22T05:00:00.000Z'],
    [MADRID, '2026-12-22T00:00', '2026-12-21T23:00:00.000Z'],
    [MX, '2026-12-22T00:00', '2026-12-22T06:00:00.000Z'],
  ];
  for (const [zona, campo, iso] of casos) {
    it(`${zona} ${campo} -> ${iso} y de vuelta`, () => {
      assert.equal(fieldToIso(campo, zona), iso);
      assert.equal(instantToField(iso, zona), campo);
      assert.equal(fieldToInstant(campo, zona).toISOString(), iso);
    });
  }

  it('sin zona o con zona inválida usa la de la plataforma', () => {
    assert.equal(resolveVenueZone(undefined), MX);
    assert.equal(resolveVenueZone('Mars/Olympus'), MX);
    assert.equal(fieldToIso('2026-12-22T18:30', 'Mars/Olympus'), '2026-12-23T00:30:00.000Z');
  });

  it('valores vacíos o rotos no truenan', () => {
    assert.equal(instantToField('', MX), '');
    assert.equal(instantToField(null, MX), '');
    assert.equal(instantToField('no es fecha', MX), '');
    assert.equal(fieldToIso('', MX), null);
    assert.equal(fieldToIso('2026-02-31T10:00', MX), null);
    assert.equal(fieldToIso('2026-12-22T25:00', MX), null);
    assert.equal(fieldToIso('22/12/2026 18:30', MX), null);
    assert.equal(isFieldValue('2026-12-22T18:30'), true);
    assert.equal(isFieldValue('2026-12-22'), false);
  });
});

describe('abrir y guardar sin tocar nada no mueve la hora', () => {
  const instantes = [
    ['2026-12-23T02:30:00.000Z', TIJUANA],
    ['2026-12-22T23:30:00.000Z', CANCUN],
    ['2026-12-22T17:30:00.000Z', MADRID],
    ['2026-12-22T06:00:00.000Z', MX],
    // Madrugada del cambio de horario de Tijuana: las dos veces que existe la 1:30 del 1-nov-2026.
    ['2026-11-01T08:30:00.000Z', TIJUANA],
    ['2026-11-01T09:30:00.000Z', TIJUANA],
    // Justo antes y después del salto de primavera.
    ['2026-03-08T09:59:00.000Z', TIJUANA],
    ['2026-03-08T10:00:00.000Z', TIJUANA],
  ];
  for (const [iso, zona] of instantes) {
    it(`${zona} ${iso}`, () => {
      const campo = instantToField(iso, zona);
      assert.equal(fieldToIsoKeeping(campo, iso, zona), iso);
    });
  }

  it('si el operador cambia el campo, se convierte lo escrito', () => {
    const iso = '2026-12-23T02:30:00.000Z';
    assert.equal(fieldToIsoKeeping('2026-12-22T19:30', iso, TIJUANA), '2026-12-23T03:30:00.000Z');
    assert.equal(fieldToIsoKeeping('2026-12-22T19:30', null, TIJUANA), '2026-12-23T03:30:00.000Z');
  });

  it('sin el original, la hora repetida resuelve a la primera (convención de espectáculos)', () => {
    assert.equal(fieldToIso('2026-11-01T01:30', TIJUANA), '2026-11-01T08:30:00.000Z');
  });
});

describe('cambio de horario de Tijuana', () => {
  it('la hora que no existe se mueve a la siguiente que sí existe y se avisa', () => {
    assert.equal(fieldIssue('2026-03-08T02:30', TIJUANA), 'gap');
    assert.equal(fieldToIso('2026-03-08T02:30', TIJUANA), '2026-03-08T10:30:00.000Z');
    assert.equal(instantToField('2026-03-08T10:30:00.000Z', TIJUANA), '2026-03-08T03:30');
  });

  it('la hora repetida se avisa como ambigua', () => {
    assert.equal(fieldIssue('2026-11-01T01:30', TIJUANA), 'ambiguous');
    assert.equal(fieldIssue('2026-11-01T02:30', TIJUANA), null);
  });

  it('un día normal no tiene aviso, ni en México ni en Cancún', () => {
    assert.equal(fieldIssue('2026-12-22T18:30', TIJUANA), null);
    assert.equal(fieldIssue('2026-12-22T18:30', MX), null);
    assert.equal(fieldIssue('2026-03-08T02:30', CANCUN), null);
  });

  it('sumar días conserva el reloj aunque haya cambio de horario en medio', () => {
    // Del sábado 7 al domingo 8 de marzo: el show de las 20:00 sigue a las 20:00 y el instante cambia 1 h.
    assert.equal(addFieldDays('2026-03-07T20:00', 1), '2026-03-08T20:00');
    assert.equal(fieldToIso('2026-03-07T20:00', TIJUANA), '2026-03-08T04:00:00.000Z');
    assert.equal(fieldToIso('2026-03-08T20:00', TIJUANA), '2026-03-09T03:00:00.000Z');
    assert.equal(addFieldDays('2026-12-31T20:00', 7), '2027-01-07T20:00');
    assert.equal(addFieldDays('2026-02-23T20:00', 7), '2026-03-02T20:00');
    assert.equal(addFieldDays('2026-12-22T18:30', -22), '2026-11-30T18:30');
  });
});

describe('meses de calendario', () => {
  it('conserva la hora y no se salta de mes', () => {
    assert.equal(addFieldMonths('2026-01-15T20:00', 1), '2026-02-15T20:00');
    assert.equal(addFieldMonths('2026-01-31T20:00', 1), '2026-02-28T20:00');
    assert.equal(addFieldMonths('2028-01-31T20:00', 1), '2028-02-29T20:00');
    assert.equal(addFieldMonths('2026-11-30T18:30', 3), '2027-02-28T18:30');
    assert.equal(addFieldMonths('2026-12-22T18:30', 12), '2027-12-22T18:30');
    assert.equal(addFieldMonths('2026-12-22T18:30', -12), '2025-12-22T18:30');
  });
});

describe('al cambiar de recinto se conserva la hora tecleada y cambia el instante', () => {
  it('18:30 en Tijuana pasa a 18:30 en Cancún: otro instante', () => {
    const texto = '2026-12-22T18:30';
    const enTijuana = fieldToIso(texto, TIJUANA);
    const enCancun = fieldToIso(texto, CANCUN);
    assert.notEqual(enTijuana, enCancun);
    assert.equal(instantToField(enCancun, CANCUN), texto);
  });
});

describe('mover un evento de recinto', () => {
  it('conserva el reloj y cambia el instante', () => {
    // 20:00 en Tijuana (04:00Z del día siguiente) pasa a 20:00 en Cancún (01:00Z del día siguiente).
    assert.equal(
      moveInstantKeepingClock('2026-12-23T04:00:00.000Z', TIJUANA, CANCUN),
      '2026-12-23T01:00:00.000Z'
    );
  });

  it('misma zona, o fecha vacía: no toca nada', () => {
    assert.equal(
      moveInstantKeepingClock('2026-12-23T04:00:00.000Z', TIJUANA, TIJUANA),
      '2026-12-23T04:00:00.000Z'
    );
    assert.equal(moveInstantKeepingClock(null, TIJUANA, CANCUN), null);
    assert.equal(moveInstantKeepingClock('', TIJUANA, CANCUN), null);
  });
});

describe('día y avisos', () => {
  it('el día de calendario es el del recinto, no el de UTC', () => {
    // 18:30 en Tijuana del 22 = 02:30Z del 23.
    assert.equal(dayKeyInZone('2026-12-23T02:30:00.000Z', TIJUANA), '2026-12-22');
    assert.equal(dayKeyInZone('2026-12-23T02:30:00.000Z', MADRID), '2026-12-23');
  });

  it('el aviso de zona solo aparece si el recinto no es de Ciudad de México', () => {
    assert.equal(zoneNote(MX), null);
    assert.equal(zoneNote(undefined), null);
    assert.equal(zoneNote(CANCUN), 'hora de Cancún');
    assert.equal(zoneNote(TIJUANA), 'hora de Tijuana');
    assert.equal(zoneNote(MADRID), 'hora de Madrid');
    assert.equal(zoneNote('America/Argentina/Buenos_Aires'), 'hora de Buenos Aires');
    assert.equal(zoneCity('America/Merida'), 'Mérida');
  });
});

describe('no depende de la zona del navegador ni de la laptop', () => {
  const codigo = `
    const e = require(${JSON.stringify(path.join(__dirname, '../dist/event-time.js'))});
    const salida = [];
    for (const [z, c] of [
      ['America/Tijuana', '2026-12-22T18:30'], ['America/Tijuana', '2026-12-22T00:00'],
      ['America/Tijuana', '2026-11-01T01:30'], ['America/Tijuana', '2026-03-08T02:30'],
      ['America/Cancun', '2026-12-22T18:30'], ['Europe/Madrid', '2026-12-22T18:30'],
      ['Europe/Madrid', '2026-12-22T00:00'], ['America/Mexico_City', '2026-12-22T18:30'],
    ]) {
      const iso = e.fieldToIso(c, z);
      salida.push([z, c, iso, e.instantToField(iso, z), e.fieldToIsoKeeping(e.instantToField(iso, z), iso, z)]);
    }
    console.log(JSON.stringify(salida));
  `;
  const resultados = new Map();
  for (const tz of [
    'America/Tijuana',
    'America/Cancun',
    'Europe/Madrid',
    'UTC',
    'Pacific/Auckland',
  ]) {
    it(`mismo resultado con TZ=${tz}`, () => {
      const r = spawnSync(process.execPath, ['-e', codigo], {
        env: { ...process.env, TZ: tz },
        encoding: 'utf8',
      });
      assert.equal(r.status, 0, r.stderr);
      resultados.set(tz, r.stdout.trim());
      const [primero] = [...resultados.values()];
      assert.equal(r.stdout.trim(), primero);
      for (const fila of JSON.parse(r.stdout)) {
        // Abrir y guardar sin tocar nada devuelve el mismo instante.
        assert.equal(fila[4], fila[2]);
      }
    });
  }
});

describe('dayStartDaysAgo', () => {
  it('es la medianoche de México de hace N días, sin depender del navegador', () => {
    // 22-dic 03:00 UTC = 21-dic 21:00 en México: «hoy» es el 21.
    const ahora = new Date('2026-12-22T03:00:00.000Z');
    assert.equal(dayStartDaysAgo(0, MX, ahora).toISOString(), '2026-12-21T06:00:00.000Z');
    assert.equal(dayStartDaysAgo(30, MX, ahora).toISOString(), '2026-11-21T06:00:00.000Z');
  });

  it('con la zona de otro recinto cuenta sus propios días', () => {
    const ahora = new Date('2026-12-22T03:00:00.000Z');
    // En Madrid ya es 22-dic 04:00: medianoche de Madrid = 21-dic 23:00 UTC.
    assert.equal(dayStartDaysAgo(0, MADRID, ahora).toISOString(), '2026-12-21T23:00:00.000Z');
  });

  it('cruza el cambio de horario de Tijuana sin correr la medianoche', () => {
    // Tijuana pasa a horario de invierno el 01-nov-2026: la medianoche del 25-oct sigue en PDT (UTC-7).
    const ahora = new Date('2026-11-05T20:00:00.000Z');
    assert.equal(dayStartDaysAgo(11, TIJUANA, ahora).toISOString(), '2026-10-25T07:00:00.000Z');
  });
});

describe('zona del evento: manda la guardada, el recinto solo avisa', () => {
  it('eventTimeZone usa Event.timezone aunque el recinto sea de otra zona', () => {
    assert.equal(eventTimeZone({ timezone: MX, venue: { timezone: CANCUN } }), MX);
    assert.equal(eventTimeZone({ timezone: CANCUN, venue: { timezone: MX } }), CANCUN);
  });

  it('solo si falta o no es válida usa la del recinto y al final la de la plataforma', () => {
    assert.equal(eventTimeZone({ timezone: null, venue: { timezone: CANCUN } }), CANCUN);
    assert.equal(eventTimeZone({ timezone: 'No/Existe', venue: { timezone: TIJUANA } }), TIJUANA);
    assert.equal(eventTimeZone({ timezone: '', venue: null }), MX);
    assert.equal(eventTimeZone(null), MX);
    assert.equal(eventTimeZone(undefined), MX);
  });

  it('zoneMismatch avisa con el texto del panel cuando las zonas no equivalen', () => {
    const m = zoneMismatch({
      timezone: MX,
      venue: { timezone: CANCUN },
      startsAt: '2027-02-27T03:00:00.000Z',
    });
    assert.ok(m);
    assert.equal(m.eventZone, MX);
    assert.equal(m.venueZone, CANCUN);
    assert.equal(m.message, 'La hora está en zona de México y el recinto es de Cancún. Revísala.');
    const otra = zoneMismatch({ timezone: TIJUANA, venue: { timezone: MX } });
    assert.equal(
      otra.message,
      'La hora está en zona de Tijuana y el recinto es de México. Revísala.'
    );
  });

  it('no avisa si coinciden, si faltan o si dan la misma hora con otro nombre', () => {
    assert.equal(zoneMismatch({ timezone: MX, venue: { timezone: MX } }), null);
    assert.equal(zoneMismatch({ timezone: MX, venue: null }), null);
    assert.equal(zoneMismatch({ timezone: null, venue: { timezone: CANCUN } }), null);
    // Monterrey y Ciudad de México llevan el mismo reloj todo el año desde 2022.
    assert.equal(
      zoneMismatch({
        timezone: MX,
        venue: { timezone: 'America/Monterrey' },
        startsAt: '2027-02-27T03:00:00.000Z',
      }),
      null
    );
  });

  it('zoneLabel dice México para la zona de la plataforma y la ciudad para las demás', () => {
    assert.equal(zoneLabel(MX), 'México');
    assert.equal(zoneLabel(null), 'México');
    assert.equal(zoneLabel(CANCUN), 'Cancún');
    assert.equal(zoneLabel(MADRID), 'Madrid');
  });
});
