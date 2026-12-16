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
import { mergeClaudeDraft, zonedLocalToUtc } from './event-ai.service';
import type { ClaudeEventDraft } from './event-ai.claude';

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

describe('unión del borrador de la IA', () => {
  const base: ClaudeEventDraft = {
    title: 'Los Ángeles Azules',
    description: 'Llega null a Puebla con sus cumbias.',
    summary: 'Cumbia en el Metropolitano',
    metaDescription: 'Los Ángeles Azules en Puebla, 14 de febrero.',
    category: 'MUSIC',
    genre: 'Cumbia',
    tags: ['cumbia', 'Cumbia', 'puebla'],
    artists: ['Los Ángeles Azules'],
    date: '2027-02-14',
    time: '21:00',
    doorsTime: '19:30',
    endTime: '00:30',
    venueText: 'Auditorio Metropolitano',
    city: 'Puebla',
    zones: [
      { name: 'VIP', price: 1800, capacity: 0 },
      { name: 'General', price: 650, capacity: 2000 },
    ],
    minAge: 0,
    durationMinutes: 0,
    color: '#1a2b3c',
    doubts: [],
  };

  it('valida, cruza la medianoche y nunca deja «null»', () => {
    const draft = mergeClaudeDraft(base, '', VENUES, NOW);
    expect(draft.startDate).toBe('2027-02-14T21:00');
    expect(draft.endDate).toBe('2027-02-15T00:30');
    expect(draft.doorsAt).toBe('2027-02-14T19:30');
    expect(draft.venueId).toBe('v1');
    expect(draft.description).not.toMatch(/null/);
    expect(draft.tags).toEqual(['cumbia', 'puebla']);
    expect(draft.zones[0]).toEqual({ name: 'VIP', price: 1800, capacity: null });
    expect(draft.zones[1].capacity).toBe(2000);
    expect(draft.color).toBe('#1A2B3C');
    expect(draft.minAge).toBeNull();
    expect(draft.source).toBe('ia');
  });

  it('avisa si la fecha del cartel no coincide con la del texto', () => {
    const draft = mergeClaudeDraft(base, 'Es el 21 de febrero', VENUES, NOW);
    expect(draft.warnings.join(' ')).toMatch(/no coincide/);
  });

  it('avisa del recinto que no es de la organización', () => {
    const draft = mergeClaudeDraft({ ...base, venueText: 'Foro Sol' }, '', VENUES, NOW);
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
