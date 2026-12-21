import type { EventDraftZone } from './event-draft.types';

/**
 * Textos del evento (descripción, resumen y meta para Google) y su candado contra
 * datos inventados. La IA redacta SOLO a partir de los datos ya revisados; aquí se
 * arma el respaldo sin IA y se quita cualquier frase con una cifra que no esté en
 * esos datos (una hora, un precio o un año que el cartel no dice).
 */

export type CopyFacts = {
  title: string;
  artists: string[];
  /** Fecha local `YYYY-MM-DDTHH:mm`, vacía si no se sabe. */
  startDate: string;
  doorsAt: string;
  venueName: string;
  city: string;
  zones: EventDraftZone[];
  minAge: number | null;
  /** Otras funciones: fecha local y recinto. */
  extraDates: Array<{ startDate: string; venueName: string; city: string }>;
  genre?: string;
  priceNote?: string;
};

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function parts(local: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return { y, mo, d, h, mi, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}

/** «sábado 6 de marzo de 2027». */
export function longDate(local: string): string {
  const p = parts(local);
  return p ? `${DAYS[p.dow]} ${p.d} de ${MONTHS[p.mo - 1]} de ${p.y}` : '';
}

/** «20:30 h». */
export function clock(local: string): string {
  const p = parts(local);
  return p ? `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')} h` : '';
}

function money(n: number): string {
  return `$${n.toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;
}

/** Todas las cifras que los datos respaldan, en las formas en que se suelen escribir. */
export function allowedNumbers(f: CopyFacts): Set<string> {
  const out = new Set<string>();
  const add = (v: string | number) => {
    const s = String(v);
    out.add(s);
    out.add(s.replace(/,/g, ''));
  };
  const addDate = (local: string) => {
    const p = parts(local);
    if (!p) return;
    [p.y, p.d, p.mo, p.h, p.mi].forEach(add);
    add(String(p.d).padStart(2, '0'));
    add(String(p.mo).padStart(2, '0'));
    add(`${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`);
    add(`${p.h}:${String(p.mi).padStart(2, '0')}`);
    const h12 = p.h % 12 || 12;
    add(h12);
    add(`${h12}:${String(p.mi).padStart(2, '0')}`);
  };
  addDate(f.startDate);
  addDate(f.doorsAt);
  f.extraDates.forEach((x) => addDate(x.startDate));
  for (const z of f.zones) {
    if (!z.price) continue;
    add(z.price);
    add(z.price.toLocaleString('es-MX'));
    if (z.capacity) add(z.capacity);
  }
  if (f.minAge) add(f.minAge);
  // Cifras que forman parte de un nombre («Gira 2027», «Blink-182»).
  const named = [f.title, f.venueName, f.city, ...f.artists, f.genre ?? '', f.priceNote ?? ''];
  for (const n of named.join(' ').match(/\d+/g) ?? []) add(n);
  return out;
}

/** Quita las frases con cifras que los datos no respaldan y lo que suena a relleno. */
export function groundCopy(text: string, allowed: Set<string>): { text: string; removed: number } {
  const FILLER =
    /\b(inolvidable|imperdible|el evento m[aá]s esperado|experiencia [uú]nica|no te lo puedes perder|noche m[aá]gica)\b/i;
  let removed = 0;
  const paragraphs = text
    .split(/\n+/)
    .map((paragraph) => {
      const sentences: string[] = paragraph.match(/[^.!?]+[.!?]*/g) ?? [];
      const kept = sentences.filter((sentence) => {
        const numbers = (sentence.match(/\d[\d,.:]*\d|\d/g) ?? []).map((n) =>
          n.replace(/[.,]$/, '')
        );
        const ok =
          numbers.every((n) => allowed.has(n) || allowed.has(n.replace(/,/g, ''))) &&
          !FILLER.test(sentence) &&
          !/\bnull\b|\bundefined\b/i.test(sentence);
        if (!ok) removed += 1;
        return ok;
      });
      return kept.join('').trim();
    })
    .filter(Boolean);
  return { text: paragraphs.join('\n\n'), removed };
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Quita el nombre dicho dos veces (el modelo a veces escribe «X se presenta en el X En Casa Tour» cuando el título
 * ya trae al artista): «X se presenta en el X Gira» pasa a «X presenta Gira» y «X X Gira» a «X Gira».
 */
export function sinNombreRepetido(text: string, nombres: string[]): string {
  let out = text;
  for (const crudo of nombres) {
    const nombre = crudo.trim();
    if (nombre.length < 3) continue;
    const n = escapar(nombre);
    out = out.replace(
      new RegExp(`${n}\\s+se presentan? en (?:el |la |los |las )?${n}\\s+`, 'gi'),
      `${nombre} presenta `
    );
    out = out.replace(new RegExp(`(${n})(?:[\\s·:,–—-]+)\\1(?![\\p{L}\\d])`, 'giu'), '$1');
  }
  return out;
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

/** Textos sin IA, solo con los datos: sobrios, completos y sin adornos. */
export function composeCopy(f: CopyFacts): {
  description: string;
  summary: string;
  metaDescription: string;
} {
  const who = f.artists.length ? list(f.artists) : f.title;
  const where = [f.venueName, f.city].filter(Boolean).join(', ');
  const when = f.startDate ? `el ${longDate(f.startDate)} a las ${clock(f.startDate)}` : '';
  const lines: string[] = [];
  const first = [`${f.title || who}`, where ? `en ${where}` : '', when].filter(Boolean).join(' ');
  if (first) lines.push(`${first}.`);
  if (f.extraDates.length) {
    const others = f.extraDates.map((x) =>
      [longDate(x.startDate), x.venueName || x.city].filter(Boolean).join(' en ')
    );
    lines.push(`También se presenta el ${list(others)}.`);
  }
  const details: string[] = [];
  if (f.doorsAt) details.push(`Las puertas abren a las ${clock(f.doorsAt)}.`);
  const priced = f.zones.filter((z) => z.price > 0);
  if (priced.length) {
    details.push(
      `Boletos: ${priced.map((z) => `${z.name} ${money(z.price)}`).join(', ')}${f.priceNote ? ` (${f.priceNote.toLowerCase()})` : ''}.`
    );
  }
  if (f.minAge) details.push(`Solo mayores de ${f.minAge} años.`);
  const description = [lines.join(' '), details.join(' ')].filter(Boolean).join('\n\n');

  const shortDate = f.startDate
    ? (() => {
        const p = parts(f.startDate)!;
        return `${p.d} de ${MONTHS[p.mo - 1]}`;
      })()
    : '';
  const from = priced.length ? ` desde ${money(Math.min(...priced.map((z) => z.price)))}` : '';
  const summary =
    [f.title || who, f.city || f.venueName, shortDate].filter(Boolean).join(' · ') + from;
  const metaDescription = `Boletos para ${f.title || who}${where ? ` en ${where}` : ''}${shortDate ? `, ${shortDate}` : ''}.${from ? ` Precios${from}.` : ''}`;
  return {
    description,
    summary: summary.slice(0, 140),
    metaDescription: metaDescription.slice(0, 160),
  };
}

const SMALL = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'y',
  'e',
  'en',
  'con',
  'a',
  'al',
  'me',
  'por',
  'para',
  'o',
  'u',
  'un',
  'una',
]);

/**
 * Los carteles vienen en MAYÚSCULAS; la página no. «SONORA DINAMITA» → «Sonora Dinamita»,
 * «LA CASA DE BERNARDA ALBA» → «La Casa de Bernarda Alba». Siglas de 2 letras («MS», «DJ»)
 * se quedan. Un nombre que ya trae minúsculas no se toca.
 */
export function smartCase(value: string): string {
  if (!/\p{L}/u.test(value) || value !== value.toLocaleUpperCase('es-MX')) return value;
  return value
    .toLocaleLowerCase('es-MX')
    .split(/(\s+)/)
    .map((word, index) => {
      if (/^\s+$/.test(word)) return word;
      const bare = word.replace(/[^\p{L}]/gu, '');
      if (index > 0 && SMALL.has(bare)) return word;
      if (bare.length === 2 && !SMALL.has(bare)) return word.toLocaleUpperCase('es-MX');
      return word.replace(/\p{L}/u, (c) => c.toLocaleUpperCase('es-MX'));
    })
    .join('');
}
