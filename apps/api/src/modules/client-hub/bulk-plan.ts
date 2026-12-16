/**
 * Alta masiva de accesos (docs/SALAS-Y-ACCESOS.md §5): de un texto libre a una lista de cuentas que se revisa antes
 * de crear. Aquí vive el respaldo sin IA y la normalización que se aplica también a lo que devuelve la IA.
 */
import { fold } from './protocols';

export const ACCOUNT_TYPES = [
  'SUCURSAL',
  'PUNTO_DE_VENTA',
  'TAQUILLA',
  'PUERTA',
  'STAFF',
  'ADMIN_CLIENTE',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type AccountKind = 'PUNTO' | 'PERSONA';

export type PlannedAccount = {
  label: string;
  type: AccountType;
  kind: AccountKind;
  /** Rol con que entra a las apps. */
  role: 'TAQUILLA' | 'TAQUILLA_SUPERVISOR' | 'SCANNER' | 'PROMOTER';
  branch: string | null;
  username: string;
  email: string | null;
};

export const MAX_BULK = 200;

const ROLE_BY_TYPE: Record<AccountType, PlannedAccount['role']> = {
  SUCURSAL: 'TAQUILLA_SUPERVISOR',
  PUNTO_DE_VENTA: 'TAQUILLA',
  TAQUILLA: 'TAQUILLA',
  PUERTA: 'SCANNER',
  STAFF: 'SCANNER',
  ADMIN_CLIENTE: 'PROMOTER',
};

export const TYPE_LABEL: Record<AccountType, string> = {
  SUCURSAL: 'Sucursal',
  PUNTO_DE_VENTA: 'Punto de venta',
  TAQUILLA: 'Taquilla',
  PUERTA: 'Puerta',
  STAFF: 'Staff',
  ADMIN_CLIENTE: 'Administrador',
};

export function roleFor(type: AccountType): PlannedAccount['role'] {
  return ROLE_BY_TYPE[type];
}

/** Persona: quien tiene correo propio o administra al cliente. Punto: cuenta del negocio. */
export function kindFor(type: AccountType, email: string | null): AccountKind {
  if (type === 'ADMIN_CLIENTE') return 'PERSONA';
  if (type === 'STAFF' && email) return 'PERSONA';
  return 'PUNTO';
}

export function slug(text: string, max = 40): string {
  return fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

const NUMBERS: Record<string, number> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  veinte: 20,
  treinta: 30,
};

function toCount(word: string | undefined): number {
  if (!word) return 1;
  const n = Number(word);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return NUMBERS[fold(word)] ?? 1;
}

const TYPE_WORDS: [RegExp, AccountType][] = [
  [/^sucursal(es)?$/, 'SUCURSAL'],
  [/^tiendas?$/, 'SUCURSAL'],
  [/^puntos? de venta$/, 'PUNTO_DE_VENTA'],
  [/^taquillas?$/, 'TAQUILLA'],
  [/^cajas?$/, 'TAQUILLA'],
  [/^puertas?$/, 'PUERTA'],
  [/^accesos?$/, 'PUERTA'],
  [/^staff$/, 'STAFF'],
  [/^administrador(es)?$/, 'ADMIN_CLIENTE'],
];

function typeOf(word: string): AccountType | null {
  const w = fold(word).trim();
  for (const [re, type] of TYPE_WORDS) if (re.test(w)) return type;
  return null;
}

const NUM =
  '(\\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|treinta)';
const KIND =
  '(sucursal(?:es)?|tiendas?|puntos? de venta|taquillas?|cajas?|puertas?|accesos?|staff|administrador(?:es)?)';

/**
 * «12 sucursales de Farmacias Sol en Puebla, cada una con taquilla y dos de puerta».
 * Devuelve null si el texto no tiene esa forma.
 */
function parseSentence(text: string, clientName: string): PlannedAccount[] | null {
  const t = fold(text);
  const head = new RegExp(
    `${NUM}\\s+${KIND}(?:\\s+(?:de|del)\\s+([^,]+?))?(?:\\s+en\\s+([^,]+?))?(?=,|\\s+cada|$)`
  ).exec(t);
  if (!head) return null;
  const count = Math.min(toCount(head[1]), MAX_BULK);
  const type = typeOf(head[2]!) ?? 'SUCURSAL';
  const brand = (head[3] ? original(text, head[3]) : clientName).trim();
  const city = head[4] ? original(text, head[4]).trim() : '';

  const children: { type: AccountType; count: number }[] = [];
  const each = /cada\s+(?:una|uno)\s+con\s+(.+)$/.exec(t);
  if (each) {
    for (const part of each[1]!.split(/,|\sy\s/)) {
      const m = new RegExp(`^\\s*(?:${NUM}\\s+)?(?:de\\s+)?${KIND}`).exec(part.trim());
      if (m)
        children.push({ type: typeOf(m[2]!) ?? 'TAQUILLA', count: Math.min(toCount(m[1]), 20) });
    }
  }

  const out: PlannedAccount[] = [];
  const width = String(count).length < 2 ? 2 : String(count).length;
  for (let i = 1; i <= count && out.length < MAX_BULK; i++) {
    const branch =
      `${[brand, city].filter(Boolean).join(' ')} ${String(i).padStart(width, '0')}`.trim();
    out.push(make(branch, type, branch, null));
    for (const c of children) {
      for (let j = 1; j <= c.count && out.length < MAX_BULK; j++) {
        const label = `${branch} · ${TYPE_LABEL[c.type]}${c.count > 1 ? ` ${j}` : ''}`;
        out.push(make(label, c.type, branch, null));
      }
    }
  }
  return out;
}

/** Recupera del texto original (con acentos y mayúsculas) el tramo que se encontró en el texto doblado. */
function original(text: string, folded: string): string {
  const idx = fold(text).indexOf(folded);
  return idx >= 0 ? text.slice(idx, idx + folded.length) : folded;
}

const EMAIL = /[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}/;

/** Una cuenta por renglón: «Centro - taquilla», «Coordinador de staff coordinacion@x.mx staff», «Sucursal Norte». */
function parseLines(text: string): PlannedAccount[] {
  const out: PlannedAccount[] = [];
  for (const raw of text.split(/\r?\n|;/)) {
    const line = raw.replace(/^\s*[-*•\d.)]+\s*/, '').trim();
    if (line.length < 2) continue;
    const email = EMAIL.exec(line)?.[0]?.toLowerCase() ?? null;
    let rest = email ? line.replace(email, ' ') : line;
    let type: AccountType | null = /puntos? de venta/.test(fold(rest)) ? 'PUNTO_DE_VENTA' : null;
    for (const word of rest.split(/[\s,\-–—:|]+/)) {
      if (type) break;
      if (word) type = typeOf(word);
    }
    if (!type) type = email ? 'STAFF' : 'SUCURSAL';
    rest = rest
      .replace(/\s*[-–—:|,]\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const label = rest || TYPE_LABEL[type];
    out.push(make(label, type, type === 'SUCURSAL' ? label : null, email));
    if (out.length >= MAX_BULK) break;
  }
  return out;
}

function make(
  label: string,
  type: AccountType,
  branch: string | null,
  email: string | null
): PlannedAccount {
  return {
    label: label.slice(0, 120),
    type,
    kind: kindFor(type, email),
    role: roleFor(type),
    branch: branch ? branch.slice(0, 120) : null,
    username: slug(label),
    email,
  };
}

/** Respaldo sin IA. */
export function planByRules(text: string, clientName: string): PlannedAccount[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 1) {
    const sentence = parseSentence(trimmed, clientName);
    if (sentence?.length) return dedupeUsernames(sentence);
  }
  return dedupeUsernames(parseLines(trimmed));
}

/** Normaliza lo que venga (IA o pantalla): tipos válidos, rol y clase coherentes, usuarios únicos. */
export function normalizePlan(items: unknown[]): PlannedAccount[] {
  const out: PlannedAccount[] = [];
  for (const it of items.slice(0, MAX_BULK)) {
    if (!it || typeof it !== 'object') continue;
    const o = it as Record<string, unknown>;
    const label = String(o.label ?? '')
      .trim()
      .slice(0, 120);
    if (label.length < 2) continue;
    const type = (ACCOUNT_TYPES as readonly string[]).includes(String(o.type))
      ? (o.type as AccountType)
      : 'SUCURSAL';
    const emailRaw = typeof o.email === 'string' ? o.email.trim().toLowerCase() : '';
    const email = EMAIL.test(emailRaw) && emailRaw === EMAIL.exec(emailRaw)?.[0] ? emailRaw : null;
    const branch =
      typeof o.branch === 'string' && o.branch.trim() ? o.branch.trim().slice(0, 120) : null;
    const username = slug(typeof o.username === 'string' && o.username.trim() ? o.username : label);
    out.push({
      label,
      type,
      kind: kindFor(type, email),
      role: roleFor(type),
      branch,
      username,
      email,
    });
  }
  return dedupeUsernames(out);
}

export function dedupeUsernames(items: PlannedAccount[]): PlannedAccount[] {
  const seen = new Map<string, number>();
  return items.map((it) => {
    const base = it.username || 'cuenta';
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0
      ? { ...it, username: base }
      : { ...it, username: `${base.slice(0, 36)}-${n + 1}` };
  });
}
