/**
 * Los textos del cartel, ya limpios: el nombre una sola vez, sin «(función de prueba)», la fecha y la hora
 * en la zona del recinto. Es lo que `art-compose.ts` dibuja.
 */
import { cleanSubjectName, normalizeName } from './name-match';

export type PosterInfo = {
  title: string;
  /** Artista principal; si falta se usa el título. */
  headliner?: string;
  /** Abridores o invitados. */
  support?: string[];
  startsAt: Date;
  timeZone: string;
  venueName: string;
  city?: string;
  category?: string;
  brand?: string;
};

export type PosterTexts = {
  kicker: string;
  headline: string;
  subtitle: string;
  guests: string;
  /** «SÁBADO 27 DE FEBRERO 2027». */
  date: string;
  time: string;
  place: string;
  brand: string;
};

const KICKER: Record<string, string> = {
  MUSIC: 'EN CONCIERTO',
  FESTIVAL: 'FESTIVAL',
  COMEDY: 'STAND-UP',
  STANDUP: 'STAND-UP',
  THEATER: 'TEATRO',
  SPORTS: 'DEPORTES',
  FAMILY: 'PARA TODA LA FAMILIA',
  CONFERENCE: 'CONFERENCIA',
  WORKSHOP: 'TALLER',
  CINEMA: 'CINE',
};

export function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone });
    return timeZone;
  } catch {
    return 'America/Mexico_City';
  }
}

/** «SÁBADO 27 DE FEBRERO 2027» y «21:00» en la hora del recinto. */
export function posterDate(startsAt: Date, timeZone: string): { day: string; time: string } {
  const tz = safeZone(timeZone);
  const day = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: tz,
  })
    .format(startsAt)
    .replace(',', '')
    .replace(/ de (\d{4})$/, ' $1');
  const time = new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  }).format(startsAt);
  return { day: day.toUpperCase(), time };
}

/**
 * El título sin el artista y sin marcas de prueba, para el renglón de abajo del nombre:
 * «Daniel Boaventura · En Casa Tour (función de prueba)» → «En Casa Tour».
 */
export function subtitleOf(info: Pick<PosterInfo, 'title' | 'headliner'>): string {
  const head = (info.headliner || '').trim();
  const title = cleanSubjectName(info.title);
  const strip = (v: string) =>
    v
      .replace(/^[\s·:\-–—|]+/, '')
      .replace(/[\s·:\-–—|]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  if (!head) return strip(title);
  const nh = normalizeName(head);
  if (normalizeName(title) === nh) return '';
  // El artista al principio del título, aunque cambien acentos o mayúsculas.
  for (let k = Math.max(1, head.length - 3); k <= Math.min(title.length, head.length + 3); k++) {
    if (normalizeName(title.slice(0, k)) === nh) return strip(title.slice(k));
  }
  return strip(title);
}

/** El renglón de abajo no repite el nombre ni dice lo mismo que el rótulo («Daniel Rodríguez en concierto»). */
function redundantSubtitle(subtitle: string, headline: string, kicker: string): boolean {
  const s = normalizeName(subtitle);
  if (!s) return true;
  if (s === normalizeName(headline) || s === normalizeName(kicker)) return true;
  return ['concierto', 'en concierto', 'en vivo', 'live'].includes(s);
}

/** «ESTADIO CIUDAD DE LOS DEPORTES · CIUDAD DE MÉXICO» → «… · CDMX», para los bloques angostos. */
export function compactPlace(place: string): string {
  return place.replace(/CIUDAD DE M[ÉE]XICO$/i, 'CDMX');
}

/** ¿El título del evento empieza con ese nombre (sin importar acentos ni mayúsculas)? */
function titleStartsWith(title: string, name: string): boolean {
  const nh = normalizeName(name);
  if (!nh) return false;
  const clean = cleanSubjectName(title);
  for (let k = Math.max(1, name.length - 3); k <= Math.min(clean.length, name.length + 3); k++) {
    if (normalizeName(clean.slice(0, k)) === nh) return true;
  }
  return false;
}

export function posterTexts(info: PosterInfo): PosterTexts {
  // El título grande es el del evento, tal como lo escribió el promotor: el artista principal solo se usa si el
  // título empieza con su nombre (Daniel Boaventura · En Casa Tour). Un partido o un evento con otro nombre
  // («México vs Estados Unidos · Amistoso») no cambia su título por el del equipo o el artista de la foto.
  const fromTitle = info.title.split(/\s[·|–—-]\s|:\s/)[0];
  const headliner = info.headliner?.trim();
  const headline = cleanSubjectName(
    headliner && titleStartsWith(info.title, headliner) ? headliner : fromTitle
  );
  const subtitle = subtitleOf({ title: info.title, headliner: headline });
  const { day, time } = posterDate(info.startsAt, info.timeZone);
  const support = (info.support ?? []).filter(Boolean).slice(0, 3);
  const place = [info.venueName, info.city].filter(Boolean).join(' · ').toUpperCase();
  const kicker = KICKER[info.category ?? ''] ?? 'EN VIVO';
  return {
    kicker,
    headline: headline.toUpperCase(),
    subtitle: redundantSubtitle(subtitle, headline, kicker) ? '' : subtitle.toUpperCase(),
    guests: support.length ? `con ${support.join(', ')}` : '',
    date: day,
    time: `${time} H`,
    place,
    brand: (info.brand || 'Black Ticket').toUpperCase(),
  };
}
