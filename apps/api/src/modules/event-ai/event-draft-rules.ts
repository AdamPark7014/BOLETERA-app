import { composeCopy } from './event-draft-copy';
import type {
  EventAiCategory,
  EventDraft,
  EventDraftEvidence,
  EventDraftZone,
  VenueOption,
} from './event-draft.types';

/**
 * Intérprete por reglas: lo que la IA haría, sin IA. Sirve cuando la puerta no
 * responde y para validar lo que devuelve el modelo (fechas, precios, recinto).
 * Entiende carteles y textos de México: «14 de febrero 2027 · 20:00 h»,
 * «VIP $1,800 / General $650», «Auditorio Metropolitano, Puebla», «+18».
 */

const MONTHS: Record<string, number> = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sep: 9,
  sept: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};

const CATEGORY_WORDS: Array<[EventAiCategory, RegExp]> = [
  ['FESTIVAL', /\bfest(ival)?\b/i],
  ['STANDUP', /\bstand[\s-]?up\b|\bcomediante\b/i],
  ['COMEDY', /\bcomedia\b|\bimpro\b/i],
  ['THEATER', /\bteatro\b|\bobra\b|\bmusical\b|\b[óo]pera\b|\bballet\b/i],
  ['SPORTS', /\bfutbol\b|\bfútbol\b|\bbox\b|\blucha libre\b|\bpartido\b|\bbeisbol\b|\bbéisbol\b/i],
  ['FAMILY', /\binfantil\b|\bniños\b|\bfamiliar\b|\bcirco\b/i],
  ['CONFERENCE', /\bconferencia\b|\bcongreso\b|\bfutur[oe]\b|\bforo\b|\bsummit\b/i],
  ['WORKSHOP', /\btaller\b|\bcurso\b|\bworkshop\b/i],
  ['CINEMA', /\bcine\b|\bpel[ií]cula\b|\bproyecci[óo]n\b/i],
  ['MUSIC', /\bconcierto\b|\btour\b|\bgira\b|\bbanda\b|\bmariachi\b|\bsinf[óo]nic/i],
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** «1,800», «1800.50», «$ 650» → número. */
export function parseMoney(raw: string): number {
  const clean = raw.replace(/[^\d.,]/g, '');
  if (!clean) return 0;
  // «1,800» y «1.800» son miles; «650.50» son centavos.
  const thousands = /^\d{1,3}([.,]\d{3})+$/.test(clean);
  const value = thousands ? Number(clean.replace(/[.,]/g, '')) : Number(clean.replace(/,/g, ''));
  return Number.isFinite(value) ? value : 0;
}

/** Hora del texto cercano: «20:00», «8 pm», «8:30 p. m.», «21 h». */
export function parseTime(text: string): { h: number; m: number } | null {
  const t = normalize(text);
  const ampm = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)/);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = Number(ampm[2] ?? 0);
    const pm = ampm[3].startsWith('p');
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
    if (h <= 23 && m <= 59) return { h, m };
  }
  const hhmm = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hhmm) return { h: Number(hhmm[1]), m: Number(hhmm[2]) };
  const hs = t.match(/\b([01]?\d|2[0-3])\s*(?:h|hrs?|horas)\b/);
  if (hs) return { h: Number(hs[1]), m: 0 };
  return null;
}

/**
 * Primera fecha del texto. Sin año, toma el próximo que aún no pasa respecto a
 * `now` (un cartel de «14 de febrero» leído en diciembre es del año siguiente).
 */
export function parseDate(text: string, now: Date): { y: number; mo: number; d: number } | null {
  const t = normalize(text);
  const monthNames = Object.keys(MONTHS)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const long = new RegExp(
    `\\b(\\d{1,2})\\s*(?:de\\s+)?(${monthNames})\\.?(?:\\s*(?:de|del)?\\s*(\\d{4}))?`
  ).exec(t);
  if (long) {
    const d = Number(long[1]);
    const mo = MONTHS[long[2]];
    let y = long[3] ? Number(long[3]) : now.getFullYear();
    if (!long[3]) {
      const candidate = new Date(y, mo - 1, d, 23, 59);
      if (candidate.getTime() < now.getTime()) y += 1;
    }
    if (d >= 1 && d <= 31) return { y, mo, d };
  }
  const numeric = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(t);
  if (numeric) {
    const d = Number(numeric[1]);
    const mo = Number(numeric[2]);
    let y = Number(numeric[3]);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return { y, mo, d };
  }
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (iso) return { y: Number(iso[1]), mo: Number(iso[2]), d: Number(iso[3]) };
  return null;
}

/** «VIP $1,800», «General: 650», «Preferente 1200 pesos». Nunca inventa zonas. */
export function parseZones(text: string): EventDraftZone[] {
  const zones: EventDraftZone[] = [];
  const seen = new Set<string>();
  const re =
    /([A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ.]*(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ.]*){0,2})\s*[:\-–]?\s*\$\s?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)(?:\s*(?:mxn|pesos))?/gi;
  for (const match of text.matchAll(re)) {
    const name = match[1].trim().replace(/\s+/g, ' ');
    const price = parseMoney(match[2]);
    const key = normalize(name);
    if (!price || seen.has(key) || /^(desde|precio|precios|boletos?|de|a)$/i.test(name)) continue;
    seen.add(key);
    zones.push({ name: name.charAt(0).toUpperCase() + name.slice(1), price, capacity: null });
  }
  return zones;
}

/** Recinto de la organización mencionado en el texto (el nombre más largo gana). */
export function matchVenue(text: string, venues: VenueOption[]): VenueOption | null {
  const t = normalize(text);
  let best: VenueOption | null = null;
  let bestScore = 0;
  for (const venue of venues) {
    const name = normalize(venue.name);
    if (name.length < 4) continue;
    if (t.includes(name)) {
      if (name.length > bestScore) {
        best = venue;
        bestScore = name.length;
      }
      continue;
    }
    // Coincidencia por palabras: «Auditorio Metropolitano» en «auditorio metropolitano de puebla».
    const words = name.split(/\s+/).filter((w) => w.length > 3);
    if (words.length >= 2 && words.every((w) => t.includes(w))) {
      const score = words.join(' ').length;
      if (score > bestScore) {
        best = venue;
        bestScore = score;
      }
    }
  }
  return best;
}

export function guessCategory(text: string): EventAiCategory {
  for (const [category, re] of CATEGORY_WORDS) if (re.test(text)) return category;
  return 'MUSIC';
}

function firstMeaningfulLine(text: string): string {
  const line = text
    .split(/\n|·|\|/)
    .map((l) => l.trim())
    .find((l) => l.length >= 3 && !/\$|\d{1,2}:\d{2}/.test(l));
  return (line ?? '').replace(/\s+/g, ' ').slice(0, 120);
}

export function localIso(y: number, mo: number, d: number, h: number, m: number): string {
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(m)}`;
}

/** Suma minutos a una fecha local «YYYY-MM-DDTHH:mm» sin pasar por zonas horarias. */
export function addMinutesLocal(local: string, minutes: number): string {
  const [date, time] = local.split('T');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, m] = time.split(':').map(Number);
  const value = new Date(Date.UTC(y, mo - 1, d, h, m) + minutes * 60_000);
  return localIso(
    value.getUTCFullYear(),
    value.getUTCMonth() + 1,
    value.getUTCDate(),
    value.getUTCHours(),
    value.getUTCMinutes()
  );
}

export function draftFromRules(
  text: string,
  venues: VenueOption[],
  now: Date = new Date()
): EventDraft {
  const warnings: string[] = [];
  const title = firstMeaningfulLine(text);
  if (!title) warnings.push('No encontré el nombre del evento.');

  const date = parseDate(text, now);
  const time = parseTime(text);
  let startDate = '';
  if (date) {
    const t = time ?? { h: 20, m: 0 };
    if (!time) warnings.push('No venía la hora: puse 20:00; corrígela si es otra.');
    startDate = localIso(date.y, date.mo, date.d, t.h, t.m);
  } else {
    warnings.push('No encontré la fecha.');
  }

  const doorsMatch = /puertas?[^\d]{0,20}(\d{1,2}(?::\d{2})?\s*(?:h|hrs|[ap]\.?\s*m\.?)?)/i.exec(
    text
  );
  const doorsTime = doorsMatch
    ? parseTime(doorsMatch[1].includes(':') ? doorsMatch[1] : `${doorsMatch[1]} h`)
    : null;
  const doorsAt =
    date && doorsTime ? localIso(date.y, date.mo, date.d, doorsTime.h, doorsTime.m) : '';

  const zones = parseZones(text);
  if (!zones.length) warnings.push('No encontré precios: agrega al menos una zona con su precio.');

  const venue = matchVenue(text, venues);
  if (!venue) warnings.push('No reconocí el recinto entre los tuyos: elígelo de la lista.');

  const age = /(?:\+|mayores de\s*)(\d{1,2})\b/i.exec(text);
  const minAge = age ? Number(age[1]) : null;
  const duration = /(\d{2,3})\s*min(?:utos)?\b/i.exec(text);

  const category = guessCategory(text);
  const found = (quote: string): EventDraftEvidence => ({
    from: 'texto',
    quote: quote.slice(0, 80),
  });
  const missing: EventDraftEvidence = { from: 'falta', quote: '' };
  const evidence: EventDraft['evidence'] = {
    title: title ? found(title) : missing,
    date: date ? found(text.slice(0, 80)) : missing,
    doors: doorsMatch ? found(doorsMatch[0]) : missing,
    venue: venue ? found(venue.name) : missing,
    zones: zones.length ? found(zones.map((z) => `${z.name} $${z.price}`).join(' / ')) : missing,
    artists: missing,
    minAge: age ? found(age[0]) : missing,
  };
  const copy = composeCopy({
    title,
    artists: [],
    startDate,
    doorsAt,
    venueName: venue?.name ?? '',
    city: venue?.city ?? '',
    zones,
    minAge,
    extraDates: [],
  });
  return {
    title,
    description: copy.description,
    summary: copy.summary,
    metaDescription: copy.metaDescription,
    category,
    genre: '',
    tags: [],
    artists: [],
    startDate,
    endDate: '',
    doorsAt,
    salesStartAt: '',
    venueText: venue?.name ?? '',
    city: venue?.city ?? '',
    venueId: venue?.id ?? '',
    zones,
    minAge,
    durationMinutes: duration ? Number(duration[1]) : null,
    color: '',
    extraDates: [],
    salesPhases: [],
    priceNote: /m[aá]s cargos/i.test(text) ? 'Precios más cargos por servicio' : '',
    evidence,
    warnings,
    source: 'reglas',
  };
}
