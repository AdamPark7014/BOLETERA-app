/**
 * Coincidencia de nombres ESTRICTA para el buscador de arte: la foto de un homónimo no puede entrar sola.
 *
 * - `exacta`: el mismo nombre (sin acentos, mayúsculas ni signos).
 * - `alta`: el mismo nombre con otro orden, sin artículo («Los Ángeles Azules» / «Ángeles Azules») o con
 *   los espacios movidos («Boa Ventura»).
 * - `duda`: el nombre buscado está dentro del otro o al revés («Mijares» / «Manuel Mijares»). Nunca se
 *   aplica sola: se ofrece al promotor.
 * - `no`: otra persona u otra cosa.
 */
export type NameVerdict = 'exacta' | 'alta' | 'duda' | 'no';

const STOP = new Set(['el', 'la', 'los', 'las', 'the', 'un', 'una', 'y', 'e', 'and', 'de', 'del']);

export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokens(value: string): string[] {
  return normalizeName(value).split(' ').filter(Boolean);
}

function significant(value: string): string[] {
  const all = tokens(value);
  const kept = all.filter((t) => !STOP.has(t));
  return kept.length ? kept : all;
}

export function matchName(wanted: string, found: string): NameVerdict {
  const a = normalizeName(wanted);
  const b = normalizeName(found);
  if (!a || !b) return 'no';
  if (a === b) return 'exacta';
  if (a.replace(/ /g, '') === b.replace(/ /g, '')) return 'alta';

  const sa = significant(wanted);
  const sb = significant(found);
  if (sa.length === sb.length && sa.length > 0) {
    const sortedA = [...sa].sort().join(' ');
    const sortedB = [...sb].sort().join(' ');
    if (sortedA === sortedB) return 'alta';
  }
  if (sa.join('') === sb.join('')) return 'alta';

  // Uno contiene al otro como palabras completas: puede ser el mismo o un homónimo.
  const [short, long] = sa.length <= sb.length ? [sa, sb] : [sb, sa];
  if (short.length >= 1 && short.every((t) => long.includes(t)) && short.length < long.length) {
    return 'duda';
  }
  return 'no';
}

/** Solo estos se aplican sin preguntar. */
export function isConfident(verdict: NameVerdict): boolean {
  return verdict === 'exacta' || verdict === 'alta';
}

/** Quita lo que el sistema agrega al título y no es parte del nombre: «(función de prueba)», «· Gira 2027». */
export function cleanSubjectName(title: string): string {
  return title
    .replace(/\((?:[^)]*\b(?:prueba|test|demo|borrador)\b[^)]*)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Nombres que se prueban al buscar arte de un evento, del más específico al menos: primero el artista
 * principal, luego el título hasta el primer separador («Daniel Boaventura · En Casa Tour» → «Daniel Boaventura»).
 */
/**
 * «Club América vs Pumas UNAM», «México v. Estados Unidos», «A contra B»: un partido o enfrentamiento. La foto de
 * uno de los dos no es la del evento (y sus escudos y banderas no se usan), así que ahí no se busca foto: el
 * arte es un escenario con los dos nombres.
 */
export function isVersusTitle(title: string): boolean {
  const head = cleanSubjectName(title).split(/\s[·|–—-]\s|:\s|\s\/\s/)[0];
  return /\s+(?:vs\.?|v\.|contra)\s+/i.test(head);
}

export function searchNamesFor(input: { headliner?: string | null; title: string }): string[] {
  const out: string[] = [];
  const push = (name: string | undefined | null) => {
    const clean = cleanSubjectName(name ?? '');
    if (clean.length >= 3 && !out.some((x) => normalizeName(x) === normalizeName(clean)))
      out.push(clean);
  };
  push(input.headliner);
  const title = cleanSubjectName(input.title);
  const head = title.split(/\s[·|–—-]\s|:\s|\s\/\s/)[0];
  // «Club América vs Pumas UNAM»: se busca primero el local y luego el visitante.
  const versus = head.split(/\s+(?:vs\.?|v\.|contra)\s+/i);
  if (versus.length === 2) {
    push(versus[0]);
    push(versus[1]);
  }
  push(head);
  push(title);
  return out;
}
