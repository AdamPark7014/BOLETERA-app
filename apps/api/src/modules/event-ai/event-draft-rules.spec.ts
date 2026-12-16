import {
  addMinutesLocal,
  draftFromRules,
  guessCategory,
  matchVenue,
  parseDate,
  parseMoney,
  parseTime,
  parseZones,
} from './event-draft-rules';
import { cleanTitle, mergeClaudeDraft, weekdayIndex, zonedLocalToUtc } from './event-ai.service';
import type { ClaudeEventFacts } from './event-ai.claude';
import {
  allowedNumbers,
  composeCopy,
  groundCopy,
  smartCase,
  type CopyFacts,
} from './event-draft-copy';

const NOW = new Date('2026-12-16T20:00:00Z');
const VENUES = [
  { id: 'v1', name: 'Auditorio Metropolitano', city: 'Puebla' },
  { id: 'v2', name: 'Teatro Principal', city: 'Puebla' },
];

describe('reglas del borrador de evento', () => {
  it('lee dinero mexicano', () => {
    expect(parseMoney('$1,800')).toBe(1800);
    expect(parseMoney('1.800')).toBe(1800);
    expect(parseMoney('650.50')).toBe(650.5);
    expect(parseMoney('abc')).toBe(0);
  });

  it('lee horas en 24 h, a. m./p. m. y «h»', () => {
    expect(parseTime('20:30 hrs')).toEqual({ h: 20, m: 30 });
    expect(parseTime('8 pm')).toEqual({ h: 20, m: 0 });
    expect(parseTime('8:30 p. m.')).toEqual({ h: 20, m: 30 });
    expect(parseTime('12 am')).toEqual({ h: 0, m: 0 });
    expect(parseTime('21 h')).toEqual({ h: 21, m: 0 });
    expect(parseTime('sin hora')).toBeNull();
  });

  it('una fecha sin año ya pasada va al año siguiente', () => {
    expect(parseDate('14 de febrero', NOW)).toEqual({ y: 2027, mo: 2, d: 14 });
    expect(parseDate('20 de diciembre', NOW)).toEqual({ y: 2026, mo: 12, d: 20 });
    expect(parseDate('Sáb 7 Mar 2027', NOW)).toEqual({ y: 2027, mo: 3, d: 7 });
    expect(parseDate('07/03/2027', NOW)).toEqual({ y: 2027, mo: 3, d: 7 });
  });

  it('saca zonas con precio sin inventar', () => {
    expect(parseZones('VIP $1,800 / General $650 · Precios más cargos')).toEqual([
      { name: 'VIP', price: 1800, capacity: null },
      { name: 'General', price: 650, capacity: null },
    ]);
    expect(parseZones('Boletos en taquilla')).toEqual([]);
  });

  it('reconoce el recinto propio aunque venga con ciudad', () => {
    expect(matchVenue('auditorio metropolitano de puebla', VENUES)?.id).toBe('v1');
    expect(matchVenue('Foro Sol', VENUES)).toBeNull();
  });

  it('adivina la categoría por palabras', () => {
    expect(guessCategory('Festival Cumbre 2027')).toBe('FESTIVAL');
    expect(guessCategory('Obra: La casa de Bernarda Alba')).toBe('THEATER');
    expect(guessCategory('Algo')).toBe('MUSIC');
  });

  it('arma el borrador completo desde una línea', () => {
    const draft = draftFromRules(
      'Los Ángeles Azules en concierto\nAuditorio Metropolitano · 14 de febrero · 21:00 h · Puertas 19:30\nVIP $1,800 / General $650 · +18',
      VENUES,
      NOW
    );
    expect(draft.title).toBe('Los Ángeles Azules en concierto');
    expect(draft.startDate).toBe('2027-02-14T21:00');
    expect(draft.doorsAt).toBe('2027-02-14T19:30');
    expect(draft.venueId).toBe('v1');
    expect(draft.zones.map((z) => z.name)).toEqual(['VIP', 'General']);
    expect(draft.minAge).toBe(18);
    expect(draft.source).toBe('reglas');
    expect(draft.warnings).toEqual([]);
  });

  it('avisa lo que falta en vez de inventarlo', () => {
    const draft = draftFromRules('Noche de jazz', VENUES, NOW);
    expect(draft.startDate).toBe('');
    expect(draft.zones).toEqual([]);
    expect(draft.warnings.join(' ')).toMatch(/fecha/);
    expect(draft.warnings.join(' ')).toMatch(/precios/);
    expect(draft.warnings.join(' ')).toMatch(/recinto/);
  });

  it('suma minutos cruzando la medianoche', () => {
    expect(addMinutesLocal('2027-02-14T23:30', 90)).toBe('2027-02-15T01:00');
  });
});

describe('unión de los datos de la IA', () => {
  const ev = (from: string, quote = '') => ({ from, quote });
  const base: ClaudeEventFacts = {
    title: 'Los Ángeles Azules null',
    artists: ['Los Ángeles Azules'],
    category: 'MUSIC',
    genre: 'Cumbia',
    functions: [
      {
        date: '2027-02-14',
        weekday: '',
        time: '21:00',
        doorsTime: '19:30',
        endTime: '00:30',
        venueText: 'Auditorio Metropolitano',
        city: 'Puebla',
      },
    ],
    zones: [
      { name: 'VIP', price: 1800, capacity: 0 },
      { name: 'General', price: 650, capacity: 2000 },
    ],
    priceNote: 'Precios más cargos',
    salesPhases: [],
    minAge: 0,
    durationMinutes: 0,
    color: '#1a2b3c',
    evidence: {
      title: ev('cartel', 'LOS ÁNGELES AZULES'),
      date: ev('cartel', '14 DE FEBRERO'),
      doors: ev('cartel', 'Puertas 19:30'),
      venue: ev('cartel', 'AUDITORIO METROPOLITANO'),
      zones: ev('cartel', 'VIP $1,800'),
      artists: ev('cartel', 'LOS ÁNGELES AZULES'),
      minAge: ev('cartel', '+18'),
    },
    doubts: [],
  };

  it('valida, cruza la medianoche y nunca deja «null»', () => {
    const draft = mergeClaudeDraft(base, '', VENUES, NOW);
    expect(draft.title).toBe('Los Ángeles Azules');
    expect(draft.startDate).toBe('2027-02-14T21:00');
    expect(draft.endDate).toBe('2027-02-15T00:30');
    expect(draft.doorsAt).toBe('2027-02-14T19:30');
    expect(draft.venueId).toBe('v1');
    expect(draft.zones[0]).toEqual({ name: 'VIP', price: 1800, capacity: null });
    expect(draft.zones[1].capacity).toBe(2000);
    expect(draft.color).toBe('#1A2B3C');
    expect(draft.minAge).toBeNull();
    expect(draft.priceNote).toBe('Precios más cargos');
    expect(draft.source).toBe('ia');
  });

  it('la evidencia no puede decir «cartel» de un dato que no hay', () => {
    const draft = mergeClaudeDraft(base, '', VENUES, NOW);
    expect(draft.evidence.minAge).toEqual({ from: 'falta', quote: '' });
    expect(draft.evidence.date).toEqual({ from: 'cartel', quote: '14 DE FEBRERO' });
  });

  it('una gira se vuelve funciones extra, ordenadas y sin fechas pasadas', () => {
    const draft = mergeClaudeDraft(
      {
        ...base,
        functions: [
          { ...base.functions[0], date: '2027-05-22', venueText: 'Teatro Principal' },
          { ...base.functions[0], date: '2027-05-08' },
          { ...base.functions[0], date: '2026-01-01' },
        ],
      },
      '',
      VENUES,
      NOW
    );
    expect(draft.startDate).toBe('2027-05-08T21:00');
    expect(draft.extraDates).toHaveLength(1);
    expect(draft.extraDates[0]).toMatchObject({ startDate: '2027-05-22T21:00', venueId: 'v2' });
  });

  it('lee la preventa y la venta general termina al empezar el evento', () => {
    const draft = mergeClaudeDraft(
      {
        ...base,
        salesPhases: [
          {
            name: 'Preventa Banamex',
            kind: 'PRESALE',
            startDate: '2027-02-10',
            startTime: '',
            endDate: '2027-02-11',
            endTime: '',
            note: 'Tarjetas Banamex',
          },
          {
            name: 'Venta general',
            kind: 'PUBLIC',
            startDate: '2027-02-12',
            startTime: '',
            endDate: '',
            endTime: '',
            note: '',
          },
        ],
      },
      '',
      VENUES,
      NOW
    );
    expect(draft.salesPhases[0]).toMatchObject({
      kind: 'PRESALE',
      startsAt: '2027-02-10T10:00',
      endsAt: '2027-02-11T23:59',
    });
    expect(draft.salesPhases[1].endsAt).toBe('2027-02-14T21:00');
    expect(draft.salesStartAt).toBe('2027-02-10T10:00');
  });

  it('avisa si la fecha del cartel no coincide con la del texto', () => {
    const draft = mergeClaudeDraft(base, 'Es el 21 de febrero', VENUES, NOW);
    expect(draft.warnings.join(' ')).toMatch(/no coincide/);
  });

  it('avisa del recinto que no es de la organización', () => {
    const draft = mergeClaudeDraft(
      { ...base, functions: [{ ...base.functions[0], venueText: 'Foro Sol' }] },
      '',
      VENUES,
      NOW
    );
    expect(draft.venueId).toBe('');
    expect(draft.warnings.join(' ')).toMatch(/Foro Sol/);
  });

  it('una categoría fuera de la lista cae en la adivinada', () => {
    const draft = mergeClaudeDraft(
      { ...base, category: 'ROCK', title: 'Festival X' },
      '',
      VENUES,
      NOW
    );
    expect(draft.category).toBe('FESTIVAL');
  });
});

describe('limpieza del título y día de la semana', () => {
  it('quita fecha, recinto y ciudad que se cuelan en el título', () => {
    expect(
      cleanTitle('Noche de jazz con el Cuarteto Ramírez en el Teatro Degollado, 4 de abril', [
        'Teatro Degollado',
      ])
    ).toBe('Noche de jazz con el Cuarteto Ramírez');
    expect(cleanTitle('Vive Latino · sáb 14 de marzo 2027', [])).toBe('Vive Latino');
    expect(cleanTitle('Siddhartha - Arena Monterrey', ['Arena Monterrey'])).toBe('Siddhartha');
    expect(cleanTitle('Blink-182', [])).toBe('Blink-182');
  });

  it('entiende el día de la semana del cartel', () => {
    expect(weekdayIndex('SÁB')).toBe(6);
    expect(weekdayIndex('domingo')).toBe(0);
    expect(weekdayIndex('Mié.')).toBe(3);
    expect(weekdayIndex('')).toBeNull();
  });

  it('avisa si el día de la semana del cartel no cuadra con la fecha', () => {
    const draft = mergeClaudeDraft(
      {
        title: 'Banda MS',
        artists: ['Banda MS'],
        category: 'MUSIC',
        genre: '',
        functions: [
          {
            date: '2027-09-19',
            weekday: 'sábado',
            time: '21:00',
            doorsTime: '',
            endTime: '',
            venueText: 'Auditorio Metropolitano',
            city: '',
          },
        ],
        zones: [{ name: 'General', price: 1100, capacity: 0 }],
        priceNote: '',
        salesPhases: [],
        minAge: 0,
        durationMinutes: 0,
        color: '',
        evidence: {} as ClaudeEventFacts['evidence'],
        doubts: ['Falta la hora de inicio.', 'Fuente solo texto, sin cartel.'],
      },
      '',
      VENUES,
      NOW
    );
    expect(draft.warnings[0]).toBe(
      'El cartel dice sábado, pero el 19 de septiembre de 2027 es domingo. Revisa la fecha.'
    );
    expect(draft.warnings.join(' ')).not.toMatch(/solo texto/);
  });
});

describe('mayúsculas del cartel', () => {
  it('pasa a tipo título sin romper siglas ni nombres ya escritos', () => {
    expect(smartCase('SONORA DINAMITA')).toBe('Sonora Dinamita');
    expect(smartCase('BANDA MS')).toBe('Banda MS');
    expect(smartCase('LA CASA DE BERNARDA ALBA')).toBe('La Casa de Bernarda Alba');
    expect(smartCase('Café Tacvba')).toBe('Café Tacvba');
  });
});

describe('textos sin datos inventados', () => {
  const facts: CopyFacts = {
    title: 'Sonora Dinamita',
    artists: ['Sonora Dinamita'],
    startDate: '2027-03-06T20:30',
    doorsAt: '2027-03-06T19:00',
    venueName: 'Teatro Degollado',
    city: 'Guadalajara',
    zones: [
      { name: 'Platea', price: 950, capacity: null },
      { name: 'Galería', price: 420, capacity: null },
    ],
    minAge: null,
    extraDates: [],
  };

  it('quita la frase con una cifra que los datos no respaldan', () => {
    const { text, removed } = groundCopy(
      'Sonora Dinamita llega al Teatro Degollado el 6 de marzo de 2027 a las 20:30 h. El show dura 120 minutos. Puertas a las 19:00.',
      allowedNumbers(facts)
    );
    expect(removed).toBe(1);
    expect(text).not.toMatch(/120/);
    expect(text).toMatch(/20:30/);
    expect(text).toMatch(/19:00/);
  });

  it('quita el relleno', () => {
    const { text } = groundCopy(
      'Una noche inolvidable. Sonora Dinamita en Guadalajara.',
      allowedNumbers(facts)
    );
    expect(text).toBe('Sonora Dinamita en Guadalajara.');
  });

  it('el texto sin IA dice día de la semana, fecha, hora, puertas y precios', () => {
    const copy = composeCopy(facts);
    expect(copy.description).toMatch(/sábado 6 de marzo de 2027 a las 20:30 h/);
    expect(copy.description).toMatch(/puertas abren a las 19:00 h/);
    expect(copy.description).toMatch(/Platea \$950/);
    expect(copy.summary).toBe('Sonora Dinamita · Guadalajara · 6 de marzo desde $420');
    expect(copy.metaDescription.length).toBeLessThanOrEqual(160);
  });
});

describe('hora local de México a UTC', () => {
  it('Ciudad de México es UTC−6 sin horario de verano', () => {
    expect(zonedLocalToUtc('2027-02-14T21:00').toISOString()).toBe('2027-02-15T03:00:00.000Z');
    expect(zonedLocalToUtc('2027-07-14T21:00').toISOString()).toBe('2027-07-15T03:00:00.000Z');
  });

  it('Tijuana sí cambia de horario', () => {
    expect(zonedLocalToUtc('2027-07-14T21:00', 'America/Tijuana').toISOString()).toBe(
      '2027-07-15T04:00:00.000Z'
    );
  });
});
