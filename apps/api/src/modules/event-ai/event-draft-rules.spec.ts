import {
  addMinutesLocal,
  draftFromRules,
  guessCategory,
  matchVenue,
  parseDate,
  parseMoney,
  parseTime,
  parseZones,
  parseZonesDetailed,
  titleFromText,
} from './event-draft-rules';
import { cleanTitle, mergeClaudeDraft, weekdayIndex, zonedLocalToUtc } from './event-ai.service';
import type { ClaudeEventFacts } from './event-ai.claude';
import {
  allowedNumbers,
  composeCopy,
  groundCopy,
  sinNombreRepetido,
  smartCase,
  type CopyFacts,
} from './event-draft-copy';

const NOW = new Date('2026-12-16T20:00:00Z');
const VENUES = [
  { id: 'v1', name: 'Auditorio Metropolitano', city: 'Puebla' },
  { id: 'v2', name: 'Teatro Principal', city: 'Puebla' },
];

describe('nombre repetido en el texto generado', () => {
  const artista = 'Daniel Boaventura';

  it('«X se presenta en el X Gira» queda «X presenta Gira»', () => {
    expect(
      sinNombreRepetido('Daniel Boaventura se presenta en el Daniel Boaventura En Casa Tour.', [
        artista,
      ])
    ).toBe('Daniel Boaventura presenta En Casa Tour.');
  });

  it('el nombre pegado dos veces se dice una sola', () => {
    expect(sinNombreRepetido('Daniel Boaventura Daniel Boaventura En Casa Tour', [artista])).toBe(
      'Daniel Boaventura En Casa Tour'
    );
    expect(sinNombreRepetido('daniel boaventura · Daniel Boaventura', [artista])).toBe(
      'daniel boaventura'
    );
  });

  it('no toca un texto sin repeticiones ni nombres de otra persona', () => {
    const texto = 'Daniel Boaventura presenta su gira En Casa Tour.\n\nLa cita es el viernes.';
    expect(sinNombreRepetido(texto, [artista])).toBe(texto);
    expect(sinNombreRepetido('Ana se presenta en el Ana Foro', ['Jo'])).toBe(
      'Ana se presenta en el Ana Foro'
    );
  });

  it('con varios artistas arregla el que se repite', () => {
    expect(
      sinNombreRepetido('Los Ángeles Azules se presentan en los Los Ángeles Azules Tour.', [
        'Los Ángeles Azules',
      ])
    ).toBe('Los Ángeles Azules presenta Tour.');
  });
});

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

describe('respaldo por reglas con frases reales de promotor', () => {
  const RECINTOS = [
    { id: 'metro', name: 'Auditorio Metropolitano', city: 'Puebla' },
    { id: 'tciudad', name: 'Teatro de la Ciudad', city: 'Puebla' },
    { id: 'arenamx', name: 'Arena México', city: 'Ciudad de México' },
    { id: 'estadio', name: 'Estadio Ciudad de los Deportes', city: 'Ciudad de México' },
    { id: 'telcel', name: 'Teatro Telcel', city: 'Ciudad de México' },
    { id: 'telmex', name: 'Auditorio Telmex', city: 'Zapopan' },
  ];
  const zonas = (d: { zones: Array<{ name: string; price: number }> }) =>
    d.zones.map((z) => `${z.name} ${z.price}`);

  const FRASES: Array<{
    frase: string;
    title: string;
    startDate: string;
    venueId: string;
    zones: string[];
    category: string;
  }> = [
    {
      frase: 'Concierto de Los Angeles Azules el 14 de marzo a las 8 pm, general 650 y VIP 1800',
      title: 'Los Angeles Azules',
      startDate: '2027-03-14T20:00',
      venueId: '',
      zones: ['General 650', 'VIP 1800'],
      category: 'MUSIC',
    },
    {
      frase:
        'Café Tacvba en el Auditorio Metropolitano el sábado 20 de febrero a las 9 pm. Platea $1,200, General $650',
      title: 'Café Tacvba',
      startDate: '2027-02-20T21:00',
      venueId: 'metro',
      zones: ['Platea 1200', 'General 650'],
      category: 'MUSIC',
    },
    {
      frase: 'Stand up con Franco Escamilla, 15 de abril 2027, 8:30 pm, boletos a 650',
      title: 'Franco Escamilla',
      startDate: '2027-04-15T20:30',
      venueId: '',
      zones: ['General 650'],
      category: 'STANDUP',
    },
    {
      frase: 'Obra de teatro Mamma Mia! viernes 5 de marzo 7 pm en el Teatro Telcel, 1200 pesos',
      title: 'Mamma Mia!',
      startDate: '2027-03-05T19:00',
      venueId: 'telcel',
      zones: ['General 1200'],
      category: 'THEATER',
    },
    {
      frase: 'Festival Vive Latino 2027 el 20 de marzo, abono $3,500, un día $1,800',
      title: 'Festival Vive Latino 2027',
      startDate: '2027-03-20T20:00',
      venueId: '',
      zones: ['Abono 3500', 'Un día 1800'],
      category: 'FESTIVAL',
    },
    {
      frase:
        'Lucha libre CMLL el viernes 12 de marzo, 7:30 pm, Arena Mexico, ringside 900 y general 250',
      title: 'Lucha libre CMLL',
      startDate: '2027-03-12T19:30',
      venueId: 'arenamx',
      zones: ['Ringside 900', 'General 250'],
      category: 'SPORTS',
    },
    {
      frase:
        'Los Tigres del Norte 28 de mayo 2027 en el Estadio Ciudad de los Deportes a las 21:00 h VIP $2,500 Preferente $1,500 General $800',
      title: 'Los Tigres del Norte',
      startDate: '2027-05-28T21:00',
      venueId: 'estadio',
      zones: ['VIP 2500', 'Preferente 1500', 'General 800'],
      category: 'MUSIC',
    },
    {
      frase:
        'Conferencia de liderazgo con Simon Sinek, 9 de octubre a las 10 de la mañana, entrada general $2,000',
      title: 'Conferencia de liderazgo con Simon Sinek',
      startDate: '2027-10-09T10:00',
      venueId: '',
      zones: ['Entrada general 2000'],
      category: 'CONFERENCE',
    },
    {
      frase:
        'Sinfónica de Puebla: Noche de Beethoven, 3 de julio, 8 pm, teatro de la ciudad, boleto 450',
      title: 'Sinfónica de Puebla: Noche de Beethoven',
      startDate: '2027-07-03T20:00',
      venueId: 'tciudad',
      zones: ['General 450'],
      category: 'MUSIC',
    },
    {
      frase:
        'Gran Baile de Gala por la Fundación Esperanza el 12/06/2027 a las 20:30, mesa $15,000, boleto individual $1,800',
      title: 'Gran Baile de Gala por la Fundación Esperanza',
      startDate: '2027-06-12T20:30',
      venueId: '',
      zones: ['Mesa 15000', 'Boleto individual 1800'],
      category: 'MUSIC',
    },
  ];

  it('son 10 frases distintas', () => {
    expect(new Set(FRASES.map((f) => f.frase)).size).toBe(10);
  });

  for (const f of FRASES) {
    it(`entiende «${f.frase.slice(0, 58)}…»`, () => {
      const d = draftFromRules(f.frase, RECINTOS, NOW);
      expect(d.title).toBe(f.title);
      expect(d.startDate).toBe(f.startDate);
      expect(d.venueId).toBe(f.venueId);
      expect(zonas(d)).toEqual(f.zones);
      expect(d.category).toBe(f.category);
      expect(d.source).toBe('reglas');
      // Lo que no venía se avisa, no se inventa: sin recinto en la frase, ninguno elegido y aviso.
      if (!f.venueId) expect(d.warnings.join(' ')).toMatch(/recinto/);
      expect(d.title).not.toMatch(/\$|\d{1,2}:\d{2}| pm\b|\bgeneral \d/i);
    });
  }

  it('el ejemplo del promotor: título, zonas, fecha y hora', () => {
    const d = draftFromRules(FRASES[0].frase, RECINTOS, NOW);
    expect(d.title).toBe('Los Angeles Azules');
    expect(d.zones).toEqual([
      { name: 'General', price: 650, capacity: null },
      { name: 'VIP', price: 1800, capacity: null },
    ]);
    expect(d.startDate).toBe('2027-03-14T20:00');
    expect(d.warnings.join(' ')).not.toMatch(/precios/);
    expect(d.warnings.join(' ')).not.toMatch(/fecha/);
  });

  it('lee el dinero como lo escriben: «$1,200», «1200 pesos», «a 650», «general 650»', () => {
    expect(parseZones('Platea $1,200')).toEqual([{ name: 'Platea', price: 1200, capacity: null }]);
    expect(parseZones('general 650 y VIP 1800')).toEqual([
      { name: 'General', price: 650, capacity: null },
      { name: 'VIP', price: 1800, capacity: null },
    ]);
    expect(parseZonesDetailed('boletos a 650')).toEqual({ zones: [], unnamed: [650] });
    expect(parseZonesDetailed('1200 pesos')).toEqual({ zones: [], unnamed: [1200] });
    expect(parseZonesDetailed('cuesta $650')).toEqual({ zones: [], unnamed: [650] });
    expect(parseZones('Preferente 1,200 pesos')).toEqual([
      { name: 'Preferente', price: 1200, capacity: null },
    ]);
  });

  it('no toma por precio la fecha, la hora, el año, la edad ni el cupo', () => {
    const t =
      'Concierto el 14 de marzo de 2027 a las 8 pm, puertas 19:30 h, +18, 2 horas, 120 minutos, cupo 500 personas, 300 lugares';
    expect(parseZonesDetailed(t)).toEqual({ zones: [], unnamed: [] });
    const d = draftFromRules(t, RECINTOS, NOW);
    expect(d.zones).toEqual([]);
    expect(d.warnings.join(' ')).toMatch(/precios/);
  });

  it('con varios precios sin zona no elige: avisa y los lista', () => {
    const d = draftFromRules(
      'Noche de Jazz el 3 de abril a las 9 pm, boletos a 450 o a 800',
      RECINTOS,
      NOW
    );
    expect(d.zones).toEqual([]);
    expect(d.warnings.join(' ')).toMatch(/\$450, \$800/);
  });

  it('con un solo precio sin zona lo llama General y lo avisa', () => {
    const d = draftFromRules(
      'Noche de Jazz el 3 de abril a las 9 pm, boletos a 450',
      RECINTOS,
      NOW
    );
    expect(d.zones).toEqual([{ name: 'General', price: 450, capacity: null }]);
    expect(d.warnings.join(' ')).toMatch(/sin nombre de zona/);
  });

  it('«a las 8» sin am/pm se toma como la noche y se avisa; con «de la mañana» no', () => {
    expect(parseTime('el 14 a las 8')).toEqual({ h: 20, m: 0, assumed: true });
    expect(parseTime('a las 10 de la mañana')).toEqual({ h: 10, m: 0 });
    expect(parseTime('a las 8 de la noche')).toEqual({ h: 20, m: 0 });
  });

  it('el recinto por nombre parecido: «el Metropolitano», una letra de más o de menos, sin ambigüedad', () => {
    expect(matchVenue('el 14 en el Metropolitano', RECINTOS)?.id).toBe('metro');
    expect(matchVenue('en el auditorio metropolitan', RECINTOS)?.id).toBe('metro');
    expect(matchVenue('en el teatro de la ciudad', RECINTOS)?.id).toBe('tciudad');
    expect(matchVenue('en el Telmex', RECINTOS)?.id).toBe('telmex');
    expect(matchVenue('Foro Sol', RECINTOS)).toBeNull();
    // Una palabra suelta sin contexto de lugar no es un recinto.
    expect(
      matchVenue('entrada principal por la puerta', [
        { id: 'p', name: 'Teatro Principal', city: 'Puebla' },
      ])
    ).toBeNull();
    // Dos recintos igual de parecidos: ninguno.
    expect(
      matchVenue('en el Metropolitano', [
        { id: 'a', name: 'Auditorio Metropolitano', city: 'Puebla' },
        { id: 'b', name: 'Teatro Metropolitano', city: 'Puebla' },
      ])
    ).toBeNull();
  });

  it('un título que ya viene limpio no se toca', () => {
    expect(titleFromText('Noche de Salsa en el Patio')).toBe('Noche de Salsa en el Patio');
    expect(titleFromText('Daniel Boaventura')).toBe('Daniel Boaventura');
    expect(titleFromText('Concierto de Navidad')).toBe('Concierto de Navidad');
    expect(titleFromText('Concierto de prueba')).toBe('Concierto de prueba');
    expect(titleFromText('Dr. Simi en vivo')).toBe('Dr. Simi en vivo');
    expect(titleFromText('Noche de Salsa en el Patio el 3 de abril')).toBe(
      'Noche de Salsa en el Patio'
    );
  });

  it('un texto de carteles de varias líneas sigue igual', () => {
    const d = draftFromRules(
      'Daniel Boaventura · En Casa Tour\nAuditorio Metropolitano · 28 de febrero · 20:00 h\nVIP $1,800 / General $650',
      RECINTOS,
      NOW
    );
    expect(d.title).toBe('Daniel Boaventura');
    expect(d.venueId).toBe('metro');
    expect(zonas(d)).toEqual(['VIP 1800', 'General 650']);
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
