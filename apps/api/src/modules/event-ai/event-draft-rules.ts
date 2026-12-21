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
export function parseTime(text: string): { h: number; m: number; assumed?: boolean } | null {
  const t = normalize(text);
  // «a las 8 de la noche», «8 de la tarde», «10 de la mañana».
  const dayPart = t.match(
    /\b(\d{1,2})(?::(\d{2}))?\s*(?:h|hrs?)?\s+(?:de\s+la\s+|por\s+la\s+|en\s+la\s+)(noche|tarde|manana)\b/
  );
  if (dayPart) {
    let h = Number(dayPart[1]);
    const m = Number(dayPart[2] ?? 0);
    if (dayPart[3] !== 'manana' && h < 12) h += 12;
    if (dayPart[3] === 'manana' && h === 12) h = 0;
    if (h <= 23 && m <= 59) return { h, m };
  }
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
  // «a las 8» sin más: un evento casi nunca empieza a las 8 de la mañana; se toma la tarde-noche y se avisa.
  const bare = t.match(/\ba\s+las?\s+(\d{1,2})\b(?!\s*(?:de|del)\b)/);
  if (bare) {
    const n = Number(bare[1]);
    if (n >= 1 && n <= 23) return { h: n >= 1 && n <= 11 ? n + 12 : n, m: 0, assumed: n <= 11 };
  }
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

const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

/** Quita del texto lo que NO es dinero aunque sea un número: fechas, horas, años, edades, cupos. */
function maskNonMoney(text: string): string {
  const blank = (m: string) => ' '.repeat(m.length);
  return normalize(text)
    .replace(
      new RegExp(
        `\\b\\d{1,2}\\s*(?:y\\s*\\d{1,2}\\s*)?(?:de\\s+)?(?:${MONTH_ALT})\\b\\.?(?:\\s*(?:de|del)?\\s*\\d{4})?`,
        'g'
      ),
      blank
    )
    .replace(/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, blank)
    .replace(/\b\d{1,2}:\d{2}\b/g, blank)
    .replace(/\b\d{1,2}\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)(?=\W|$)/g, blank)
    .replace(/\ba\s+las?\s+\d{1,2}\b/g, blank)
    .replace(/\b\d{1,2}\s*(?:h|hrs?|horas)\b/g, blank)
    .replace(/(?:\+|mayores de\s*)\d{1,2}\b/g, blank)
    .replace(
      /\b\d+\s*(?:min(?:utos)?|personas|lugares|asientos|a[nñ]os|boletos|entradas)\b/g,
      blank
    )
    .replace(/\b(?:19|20)\d{2}\b/g, blank);
}

const ZONE_WORD =
  '(?:general|vip|platea|palco|preferente|preferencial|gold|oro|plata|diamante|balcon|ringside|gradas|cancha|lounge|premium|abono|mesa|estudiantes?|ni[nñ]os|adultos|boletos?|entradas?|individual)';
const ZONE_PHRASE = `(?:entrada\\s+|boleto\\s+|boletos\\s+)?${ZONE_WORD}(?:\\s+(?:general|individual|alta|baja|central|lateral))?`;
const AMOUNT = '(\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d{1,2})?)';

const GENERIC_PRICE_WORD = /^(?:entradas?|boletos?|individual)$/;

export type ParsedZones = { zones: EventDraftZone[]; unnamed: number[] };

/**
 * Zonas con su precio, tal como las dice el promotor: «VIP $1,800», «General: 650», «general 650 y VIP 1800»,
 * «Preferente 1200 pesos». Los números que son fecha, hora, año o edad no cuentan. Un precio suelto («a 650»,
 * «1200 pesos») sin nombre de zona sale en `unnamed`. Nunca inventa zonas.
 */
export function parseZonesDetailed(text: string): ParsedZones {
  const zones: EventDraftZone[] = [];
  const seen = new Set<string>();
  const add = (rawName: string, rawPrice: string): boolean => {
    // «…a las 21:00 h VIP $2,500»: lo que quedó pegado de la hora o de una preposición no es parte del nombre.
    const parts = rawName.trim().split(/\s+/);
    while (
      parts.length > 1 &&
      /^(?:a\.?m\.?|p\.?m\.?|h|hrs?\.?|horas?|de|el|la|los|las|y|e|en|a|al|por|con|desde|precio|precios)$/i.test(
        parts[0]
      )
    ) {
      parts.shift();
    }
    const name = parts.join(' ');
    const price = parseMoney(rawPrice);
    const key = normalize(name);
    if (
      !name ||
      !price ||
      seen.has(key) ||
      /^(desde|precio|precios|costo|cuesta|cuestan|boletos?|entradas?|de|a|por|cada|solo|sólo|total)$/i.test(
        name
      )
    ) {
      return false;
    }
    seen.add(key);
    zones.push({ name: name.charAt(0).toUpperCase() + name.slice(1), price, capacity: null });
    return true;
  };
  // 1) Con «$»: el nombre es lo que lo precede («VIP $1,800», «Entrada general: $2,000»).
  const withSign =
    /([A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ.]*(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ.]*){0,2})\s*[:\-–=]?\s*\$\s?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)(?:\s*(?:mxn|pesos))?/gi;
  const consumed: Array<[number, number]> = [];
  for (const match of text.matchAll(withSign)) {
    const idx = match.index ?? 0;
    // Los avisos sueltos («boletos a $650») no son una zona: el precio queda como suelto.
    if (add(match[1], match[2])) consumed.push([idx, idx + match[0].length]);
  }
  // 2) Sin «$»: una palabra de zona y el número («general 650 y VIP 1800»). Sobre el texto sin fechas ni horas.
  const masked = maskNonMoney(text);
  const bare = new RegExp(
    `\\b(${ZONE_PHRASE})\\s*[:\\-–=]?\\s*\\$?\\s*${AMOUNT}(?![\\d.,]*\\d)`,
    'gi'
  );
  for (const match of masked.matchAll(bare)) {
    const idx = match.index ?? 0;
    if (consumed.some(([a, b]) => idx >= a && idx < b)) continue;
    const price = parseMoney(match[2]);
    if (price < 20) continue;
    // El nombre sale del texto original (con sus acentos y mayúsculas) cuando las longitudes coinciden.
    const name = (masked.length === text.length ? text : masked)
      .slice(idx, idx + match[1].length)
      .trim();
    if (GENERIC_PRICE_WORD.test(normalize(name))) continue; // «boleto 450»: sin zona, va como precio suelto
    if (add(name, match[2])) consumed.push([idx, idx + match[0].length]);
  }
  // 3) Precios sueltos: «a 650», «por $650», «boleto 450», «1200 pesos».
  const unnamed: number[] = [];
  const pushLoose = (raw: string, at: number) => {
    if (consumed.some(([a, b]) => at >= a && at < b)) return;
    const price = parseMoney(raw);
    if (price >= 20 && !unnamed.includes(price) && !zones.some((z) => z.price === price)) {
      unnamed.push(price);
    }
  };
  const loose = [
    new RegExp(
      `\\b(?:a|por|cuesta|cuestan|costo|precio|desde|boletos?\\s+a|boleto|boletos|entrada|entradas)\\s+\\$?\\s*${AMOUNT}(?![\\d.,]*\\d)`,
      'gi'
    ),
    new RegExp(`${AMOUNT}(?![\\d.,]*\\d)\\s*(?:pesos|mxn|mn)\\b`, 'gi'),
  ];
  for (const re of loose) {
    for (const match of masked.matchAll(re)) pushLoose(match[1], match.index ?? 0);
  }
  return { zones, unnamed };
}

export function parseZones(text: string): EventDraftZone[] {
  return parseZonesDetailed(text).zones;
}

const VENUE_STOP = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en', 'al']);
const VENUE_GENERIC = new Set([
  'auditorio',
  'teatro',
  'arena',
  'estadio',
  'foro',
  'centro',
  'palacio',
  'plaza',
  'salon',
  'club',
  'casino',
  'sala',
  'recinto',
  'parque',
  'explanada',
  'palenque',
  'gimnasio',
  'coliseo',
  'cine',
  'museo',
  'domo',
  'expo',
  'convenciones',
  'congresos',
  'cultural',
]);

const words = (text: string): string[] => normalize(text).match(/[a-z0-9ñ]+/g) ?? [];

function editDistanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Misma palabra aunque cambie una letra o la terminación («metropolitan» ~ «metropolitano»). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 6) return false;
  if (Math.abs(a.length - b.length) <= 3 && (a.startsWith(b) || b.startsWith(a))) return true;
  return min >= 7 && editDistanceOne(a, b);
}

/**
 * Recinto de la organización mencionado en el texto. Primero el nombre completo (el más largo gana); si no, el
 * nombre parecido: «en el Metropolitano», «auditorio metropolitan», «teatro de la ciudad». Si dos recintos
 * quedan igual de parecidos no se elige ninguno.
 */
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
  if (best) return best;

  const textWords = words(text);
  const scored: Array<{ venue: VenueOption; score: number }> = [];
  for (const venue of venues) {
    const city = new Set(words(venue.city));
    let own = words(venue.name).filter((w) => !VENUE_STOP.has(w));
    const withoutCity = own.filter((w) => !city.has(w));
    if (withoutCity.length) own = withoutCity;
    const distinctive = own.filter((w) => !VENUE_GENERIC.has(w) && w.length >= 4);
    if (!distinctive.length) continue;
    const at = distinctive.map((w) => textWords.findIndex((x) => sameWord(x, w)));
    if (at.some((n) => n < 0)) continue;
    const matched = own.filter((w) => textWords.some((x) => sameWord(x, w)));
    // Con una sola palabra propia («Metropolitano») hace falta el contexto de un lugar: «en el…», «al…» o el tipo de recinto.
    const first = Math.min(...at);
    const before = textWords.slice(Math.max(0, first - 3), first);
    const placeContext =
      before.some((w) => w === 'en' || w === 'al' || w === 'del') ||
      before.some((w) => VENUE_GENERIC.has(w));
    if (matched.length < own.length && !placeContext) continue;
    scored.push({
      venue,
      score: matched.reduce((n, w) => n + w.length, 0) + (matched.length === own.length ? 100 : 0),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1].score === scored[0].score) return null;
  return scored[0].venue;
}

function matchCategory(text: string): EventAiCategory | null {
  for (const [category, re] of CATEGORY_WORDS) if (re.test(text)) return category;
  return null;
}

export function guessCategory(text: string): EventAiCategory {
  return matchCategory(text) ?? 'MUSIC';
}

/**
 * La categoría sale del nombre del evento primero y del resto del texto después, sin contar el recinto:
 * «Sinfónica de Puebla… en el Teatro de la Ciudad» es música, no teatro.
 */
function categoryOf(title: string, text: string, venue: VenueOption | null): EventAiCategory {
  const fromTitle = matchCategory(title);
  if (fromTitle) return fromTitle;
  const withoutVenue = venue
    ? normalize(text).split(normalize(venue.name)).join(' ')
    : normalize(text);
  return matchCategory(withoutVenue) ?? 'MUSIC';
}

const WEEKDAY_ALT = 'lunes|martes|miercoles|jueves|viernes|sabado|domingo';
// Donde termina el nombre y empieza «el 14 de marzo», «a las 8», «general 650», «boletos a…».
const TITLE_CUT = new RegExp(
  [
    `\\s+(?:el\\s+|este\\s+|el\\s+proximo\\s+)?(?:${WEEKDAY_ALT})\\b(?=\\s+\\d|\\s+a\\s+las?\\b|\\s*,)`,
    `\\s+(?:el\\s+)?\\d{1,2}\\s*(?:de\\s+)?(?:${MONTH_ALT})\\b`,
    `\\s+el\\s+\\d{1,2}[/.-]\\d{1,2}`,
    '\\s+(?:a\\s+las?|a\\s+la)\\s+\\d',
    '\\s+\\$',
    `\\s+${ZONE_WORD}\\s+\\$?\\d`,
    '\\s+(?:boletos?|entradas?|precios?|desde)\\b',
    '\\s+(?:a|por)\\s+\\$?\\d',
    '\\s*[,;]\\s',
    '(?<!\\b(?:dr|dra|lic|ing|sr|sra|mtro|prof))\\s*\\.\\s',
    '\\s+\\d{1,2}\\s*(?:pm|am|p\\.\\s?m\\.|a\\.\\s?m\\.)',
  ].join('|'),
  'i'
);
// «Concierto de», «Show de», «Stand up con», «Obra de teatro»: el tipo de evento, no el nombre.
const TITLE_PREFIX =
  /^(?:(?:un|el|gran|nuestro|nuestra)\s+)?(?:(?:concierto|show|presentacion|espectaculo|funcion|recital)\s+(?:de|del|con)\s+|(?:obra\s+de\s+teatro|obra|stand[\s-]?up|standup)\s+(?:(?:de|del|con)\s+)?)/i;
// Nombres de tema (no de artista): «Concierto de Navidad» se queda como está.
const THEME_WORDS =
  /^(?:(?:la|el|los|las)\s+)?(?:navidad|navideno|navidena|gala|beneficencia|primavera|verano|otono|invierno|aniversario|ano\s+nuevo|fin\s+de\s+ano|graduacion|boda|cumpleanos|prueba|ejemplo|temporada|cierre|apertura|reyes|muertos|independencia|madres|padres|amor|verano|rock|jazz|salsa|cumbia|blues)\b/i;

/**
 * El nombre del evento dentro de una frase de promotor: «Concierto de Los Angeles Azules el 14 de marzo a las
 * 8 pm, general 650 y VIP 1800» → «Los Angeles Azules». Corta donde empiezan la fecha, la hora, los precios o el
 * recinto, y quita el tipo de evento («Concierto de…») solo si lo que sigue es un nombre propio. Un título que ya
 * viene limpio no se toca.
 */
export function titleFromText(line: string, venue: VenueOption | null = null): string {
  let clause = line.replace(/\s+/g, ' ').trim();
  if (!clause) return '';
  const folded = normalize(clause);
  if (folded.length === clause.length) {
    const cut = TITLE_CUT.exec(folded);
    if (cut && cut.index > 0) clause = clause.slice(0, cut.index);
  }
  // «… en el Auditorio Metropolitano»: el recinto no es parte del nombre.
  if (venue) {
    const tail = /\s+(?:en|al)\s+(?:el\s+|la\s+|los\s+|las\s+)?/gi;
    let match: RegExpExecArray | null;
    while ((match = tail.exec(clause))) {
      const rest = clause.slice(match.index + match[0].length);
      if (matchVenue(rest, [venue])) {
        if (match.index > 0) clause = clause.slice(0, match.index);
        break;
      }
    }
  }
  clause = clause.replace(/[\s,;:.\-–—]+$/, '').trim();
  const prefix = TITLE_PREFIX.exec(normalize(clause).length === clause.length ? clause : '');
  if (prefix) {
    const rest = clause.slice(prefix[0].length).trim();
    const nameLike = /^(?:(?:el|la|los|las|de|del)\s+)*[A-ZÁÉÍÓÚÑ]/.test(rest);
    if (rest && nameLike && !THEME_WORDS.test(normalize(rest))) {
      clause = rest.charAt(0).toUpperCase() + rest.slice(1);
    }
  }
  if (clause && clause === clause.toLowerCase()) {
    clause = clause.charAt(0).toUpperCase() + clause.slice(1);
  }
  return clause.slice(0, 120);
}

/**
 * La línea del título. Un cartel trae el nombre solo en su línea; una frase de promotor trae todo junto
 * («Concierto de X el 14 de marzo, general 650»): ahí se toma el nombre de la frase en vez de saltarla.
 */
function firstMeaningfulLine(text: string, venue: VenueOption | null): string {
  const lines = text
    .split(/\n|·|\|/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3);
  const clean = lines.find((l) => !/\$|\d{1,2}:\d{2}/.test(l));
  if (clean) return titleFromText(clean, venue).slice(0, 120);
  for (const line of lines) {
    const title = titleFromText(line, venue);
    if (title.length >= 3 && !/^[\d$]/.test(title)) return title.slice(0, 120);
  }
  return '';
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
  const venue = matchVenue(text, venues);
  const title = firstMeaningfulLine(text, venue);
  if (!title) warnings.push('No encontré el nombre del evento.');

  const date = parseDate(text, now);
  const time = parseTime(text);
  let startDate = '';
  if (date) {
    const t = time ?? { h: 20, m: 0 };
    if (!time) warnings.push('No venía la hora: puse 20:00; corrígela si es otra.');
    else if (time.assumed) {
      warnings.push(`Entendí «a las ${time.h - 12}» como ${pad(time.h)}:00; corrígela si es otra.`);
    }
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

  const parsed = parseZonesDetailed(text);
  const zones = parsed.zones;
  if (!zones.length && parsed.unnamed.length === 1) {
    // Un solo precio sin nombre de zona: es la entrada general; se avisa que el nombre es supuesto.
    zones.push({ name: 'General', price: parsed.unnamed[0], capacity: null });
    warnings.push(`El precio $${parsed.unnamed[0]} venía sin nombre de zona: la llamé General.`);
  } else if (!zones.length && parsed.unnamed.length > 1) {
    warnings.push(
      `Vi precios sin nombre de zona (${parsed.unnamed.map((p) => `$${p}`).join(', ')}): ponles su zona.`
    );
  }
  if (!zones.length && !parsed.unnamed.length) {
    warnings.push('No encontré precios: agrega al menos una zona con su precio.');
  }

  if (!venue) warnings.push('No reconocí el recinto entre los tuyos: elígelo de la lista.');

  const age = /(?:\+|mayores de\s*)(\d{1,2})\b/i.exec(text);
  const minAge = age ? Number(age[1]) : null;
  const duration = /(\d{2,3})\s*min(?:utos)?\b/i.exec(text);

  const category = categoryOf(title, text, venue);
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
