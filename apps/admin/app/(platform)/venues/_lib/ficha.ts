// Lógica compartida de la lista y la ficha del recinto: lectura de la API, borrador, validación y guardado.
// Es la misma que usaba la pantalla de Recintos antes de pasar al marco v5; no cambia permisos ni llamadas.
import { formatLocalDateTime, parseLocalDateTime, zonedTimeToUtc } from '@boletera/shared';
import { ApiError } from '@/lib/api';
import {
  asRecord,
  formatCount,
  formatWhen,
  readNumber,
  readString,
  yesNo,
} from '../../events/_ticket/read';

export const ZONES = [
  'America/Mexico_City',
  'America/Cancun',
  'America/Merida',
  'America/Monterrey',
  'America/Mazatlan',
  'America/Chihuahua',
  'America/Hermosillo',
  'America/Tijuana',
  'America/Bahia_Banderas',
  'America/Matamoros',
  'America/Ojinaga',
  'UTC',
] as const;

export const ZONE_LABEL: Record<string, string> = {
  'America/Mexico_City': 'Ciudad de México',
  'America/Cancun': 'Cancún',
  'America/Merida': 'Mérida',
  'America/Monterrey': 'Monterrey',
  'America/Mazatlan': 'Mazatlán',
  'America/Chihuahua': 'Chihuahua',
  'America/Hermosillo': 'Hermosillo',
  'America/Tijuana': 'Tijuana',
  'America/Bahia_Banderas': 'Bahía de Banderas',
  'America/Matamoros': 'Matamoros',
  'America/Ojinaga': 'Ojinaga',
  UTC: 'UTC',
};

export type Blackout = {
  id: string;
  reason: string;
  startsAt: string;
  endsAt: string;
  blocking: boolean;
};

export type Venue = {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string | null;
  totalCapacity: number | null;
  accessibilitySeats: number | null;
  premiumSeats: number | null;
  generalSeats: number | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  image: string | null;
  boxOfficeHours: string | null;
  blackouts: Blackout[];
  /** Planos del recinto tal como los da la lista de la API (sin las butacas). */
  layouts: VenueLayoutInfo[];
  eventsCount: number | null;
};

export type VenueLayoutInfo = {
  id: string;
  name: string | null;
  version: number | null;
  publishStatus: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'ARCHIVED' | null;
  sections: number | null;
  updatedAt: string | null;
};

export type BlackoutDraft = {
  key: string;
  id: string | null;
  reason: string;
  startsAt: string;
  endsAt: string;
  blocking: boolean;
};

export type VenueDraft = {
  name: string;
  description: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  latitude: string;
  longitude: string;
  timezone: string;
  totalCapacity: number;
  accessibilitySeats: number;
  premiumSeats: number;
  generalSeats: number;
  phone: string;
  email: string;
  website: string;
  image: string;
  boxOfficeHours: string;
  blackouts: BlackoutDraft[];
};

export function readBlackout(raw: unknown): Blackout | null {
  const row = asRecord(raw);
  const id = readString(row.id);
  const reason = readString(row.reason);
  const startsAt = readString(row.startsAt);
  const endsAt = readString(row.endsAt);
  if (!id || !reason || !startsAt || !endsAt) return null;
  return { id, reason, startsAt, endsAt, blocking: row.blocking !== false };
}

const PUBLISH_STATUSES = ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED'] as const;

export function readLayout(raw: unknown): VenueLayoutInfo | null {
  const row = asRecord(raw);
  const id = readString(row.id);
  if (!id) return null;
  const status = readString(row.publishStatus);
  return {
    id,
    name: readString(row.name),
    version: readNumber(row.version),
    publishStatus: (PUBLISH_STATUSES as readonly string[]).includes(status ?? '')
      ? (status as VenueLayoutInfo['publishStatus'])
      : null,
    sections: readNumber(asRecord(row._count).sections),
    updatedAt: readString(row.updatedAt),
  };
}

/** El plano que cuenta de un recinto: el que ya tiene secciones y, entre ellos, el más reciente. */
export function mainLayout(venue: Venue): VenueLayoutInfo | null {
  const withSections = venue.layouts.filter((item) => (item.sections ?? 0) > 0);
  const pool = withSections.length > 0 ? withSections : venue.layouts;
  return [...pool].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0] ?? null;
}

export function readVenue(raw: unknown): Venue | null {
  const row = asRecord(raw);
  const id = readString(row.id);
  const name = readString(row.name);
  if (!id || !name) return null;
  const blackouts = Array.isArray(row.blackouts)
    ? row.blackouts.flatMap((item) => {
        const blackout = readBlackout(item);
        return blackout ? [blackout] : [];
      })
    : [];
  return {
    id,
    name,
    slug: readString(row.slug),
    description: readString(row.description),
    address: readString(row.address),
    city: readString(row.city),
    state: readString(row.state),
    country: readString(row.country),
    postalCode: readString(row.postalCode),
    latitude: readNumber(row.latitude),
    longitude: readNumber(row.longitude),
    timezone: readString(row.timezone),
    totalCapacity: readNumber(row.totalCapacity),
    accessibilitySeats: readNumber(row.accessibilitySeats),
    premiumSeats: readNumber(row.premiumSeats),
    generalSeats: readNumber(row.generalSeats),
    phone: readString(row.phone),
    email: readString(row.email),
    website: readString(row.website),
    image: readString(row.image),
    boxOfficeHours: readString(row.boxOfficeHours),
    blackouts,
    layouts: Array.isArray(row.layouts)
      ? row.layouts.flatMap((item) => {
          const layout = readLayout(item);
          return layout ? [layout] : [];
        })
      : [],
    eventsCount: readNumber(asRecord(row._count).events),
  };
}

export function text(value: string | null | undefined): string {
  return value && value.trim() ? value : '—';
}

export function coordLabel(raw: string): string {
  const value = parseCoord(raw, -180, 180);
  if (value === 'invalid' || value == null) return '—';
  return value.toLocaleString('es-MX', { maximumFractionDigits: 6 });
}

export function parseCoord(raw: string, min: number, max: number): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) return 'invalid';
  return value;
}

export function zoneOf(draft: VenueDraft): string {
  return draft.timezone.trim() || 'America/Mexico_City';
}

export function zoneOptions(current: string): { value: string; label: string }[] {
  const known = ZONES as readonly string[];
  const values = current && !known.includes(current) ? [current, ...ZONES] : [...ZONES];
  return values.map((value) => ({ value, label: ZONE_LABEL[value] ?? value }));
}

export function toLocal(iso: string, zone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return formatLocalDateTime(date, zone);
  } catch {
    return '';
  }
}

export function toIso(local: string, zone: string): string {
  return zonedTimeToUtc(parseLocalDateTime(local), zone).toISOString();
}

export function shownWhen(local: string, zone: string): string {
  if (!local) return '—';
  try {
    return formatWhen(toIso(local, zone), zone);
  } catch {
    return '—';
  }
}

export function emptyBlackout(key: string): BlackoutDraft {
  return { key, id: null, reason: '', startsAt: '', endsAt: '', blocking: true };
}

export function venueDraft(venue: Venue): VenueDraft {
  const zone = venue.timezone || 'America/Mexico_City';
  const blackouts: BlackoutDraft[] = venue.blackouts.map((item) => ({
    key: item.id,
    id: item.id,
    reason: item.reason,
    startsAt: toLocal(item.startsAt, zone),
    endsAt: toLocal(item.endsAt, zone),
    blocking: item.blocking,
  }));
  if (blackouts.length === 0) blackouts.push(emptyBlackout('nuevo'));
  return {
    name: venue.name,
    description: venue.description ?? '',
    address: venue.address ?? '',
    city: venue.city ?? '',
    state: venue.state ?? '',
    country: venue.country ?? '',
    postalCode: venue.postalCode ?? '',
    latitude: venue.latitude == null ? '' : String(venue.latitude),
    longitude: venue.longitude == null ? '' : String(venue.longitude),
    timezone: venue.timezone ?? 'America/Mexico_City',
    totalCapacity: venue.totalCapacity ?? 0,
    accessibilitySeats: venue.accessibilitySeats ?? 0,
    premiumSeats: venue.premiumSeats ?? 0,
    generalSeats: venue.generalSeats ?? 0,
    phone: venue.phone ?? '',
    email: venue.email ?? '',
    website: venue.website ?? '',
    image: venue.image ?? '',
    boxOfficeHours: venue.boxOfficeHours ?? '',
    blackouts,
  };
}

export function keptBlackouts(draft: VenueDraft): BlackoutDraft[] {
  return draft.blackouts.filter(
    (item) => item.id || item.reason.trim() || item.startsAt || item.endsAt
  );
}

export function comparable(draft: VenueDraft): string {
  return JSON.stringify({
    name: draft.name,
    description: draft.description,
    address: draft.address,
    city: draft.city,
    state: draft.state,
    country: draft.country,
    postalCode: draft.postalCode,
    latitude: draft.latitude,
    longitude: draft.longitude,
    timezone: draft.timezone,
    totalCapacity: draft.totalCapacity,
    accessibilitySeats: draft.accessibilitySeats,
    premiumSeats: draft.premiumSeats,
    generalSeats: draft.generalSeats,
    phone: draft.phone,
    email: draft.email,
    website: draft.website,
    image: draft.image,
    boxOfficeHours: draft.boxOfficeHours,
    blackouts: keptBlackouts(draft).map((item) => ({
      id: item.id,
      reason: item.reason,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      blocking: item.blocking,
    })),
  });
}

export function blankBlackout(item: BlackoutDraft): boolean {
  return !item.id && !item.reason.trim() && !item.startsAt && !item.endsAt;
}

export function savedBlackout(item: BlackoutDraft): item is BlackoutDraft & { id: string } {
  return item.id != null;
}

export function blackoutLabel(base: string, index: number, total: number): string {
  return total > 1 ? `${base} ${index + 1}` : base;
}

export function describe(before: VenueDraft, after: VenueDraft): string {
  const lines: string[] = [];
  const pair = (label: string, from: string, to: string) => {
    if (from !== to) lines.push(`${label}: ${from || '—'} → ${to || '—'}`);
  };
  const count = (label: string, from: number, to: number) => {
    if (from !== to) lines.push(`${label}: ${formatCount(from)} → ${formatCount(to)}`);
  };
  pair('Nombre del recinto', before.name, after.name);
  pair('Descripción del recinto', before.description, after.description);
  pair('Dirección', before.address, after.address);
  pair('Ciudad del recinto', before.city, after.city);
  pair('Estado del recinto', before.state, after.state);
  pair('País del recinto', before.country, after.country);
  pair('Código postal del recinto', before.postalCode, after.postalCode);
  pair('Latitud', before.latitude, after.latitude);
  pair('Longitud', before.longitude, after.longitude);
  pair(
    'Zona horaria del recinto',
    ZONE_LABEL[before.timezone] ?? before.timezone,
    ZONE_LABEL[after.timezone] ?? after.timezone
  );
  count('Aforo total', before.totalCapacity, after.totalCapacity);
  count('Butacas accesibles', before.accessibilitySeats, after.accessibilitySeats);
  count('Butacas premium', before.premiumSeats, after.premiumSeats);
  count('Butacas generales', before.generalSeats, after.generalSeats);
  pair('Teléfono del recinto', before.phone, after.phone);
  pair('Correo del recinto', before.email, after.email);
  pair('Sitio del recinto', before.website, after.website);
  pair('Imagen del recinto', before.image, after.image);
  pair('Horario de taquilla', before.boxOfficeHours, after.boxOfficeHours);
  const afterById = new Map(after.blackouts.filter(savedBlackout).map((item) => [item.id, item]));
  for (const row of before.blackouts.filter(savedBlackout)) {
    const next = afterById.get(row.id);
    if (!next) continue;
    pair('Motivo del blackout', row.reason, next.reason);
    pair(
      'Blackout desde',
      shownWhen(row.startsAt, zoneOf(before)),
      shownWhen(next.startsAt, zoneOf(after))
    );
    pair(
      'Blackout hasta',
      shownWhen(row.endsAt, zoneOf(before)),
      shownWhen(next.endsAt, zoneOf(after))
    );
    if (row.blocking !== next.blocking) {
      lines.push(`Blackout bloquea: ${yesNo(row.blocking)} → ${yesNo(next.blocking)}`);
    }
  }
  const added = after.blackouts.filter((item) => !item.id && !blankBlackout(item));
  if (added.length === 1) lines.push('Blackout agregado');
  if (added.length > 1) lines.push(`${formatCount(added.length)} blackouts agregados`);
  return lines.join(' · ');
}

export function validate(draft: VenueDraft): string | null {
  if (!draft.name.trim()) return 'El nombre del recinto no puede quedar vacío.';
  if (!draft.address.trim()) return 'La dirección no puede quedar vacía.';
  if (!draft.city.trim()) return 'La ciudad no puede quedar vacía.';
  if (!draft.state.trim()) return 'El estado no puede quedar vacío.';
  if (!draft.country.trim()) return 'El país no puede quedar vacío.';
  if (!draft.timezone.trim()) return 'La zona horaria no puede quedar vacía.';
  const latitude = parseCoord(draft.latitude, -90, 90);
  if (latitude === 'invalid') return 'La latitud está fuera de rango.';
  const longitude = parseCoord(draft.longitude, -180, 180);
  if (longitude === 'invalid') return 'La longitud está fuera de rango.';
  const email = draft.email.trim();
  if (email && (!email.includes('@') || /\s/.test(email)))
    return 'El correo del recinto no es válido.';
  for (const item of draft.blackouts) {
    if (blankBlackout(item)) continue;
    if (!item.reason.trim() || !item.startsAt || !item.endsAt) {
      return 'El blackout necesita motivo, inicio y fin.';
    }
    try {
      if (
        Date.parse(toIso(item.endsAt, zoneOf(draft))) <=
        Date.parse(toIso(item.startsAt, zoneOf(draft)))
      ) {
        return 'El blackout termina antes de empezar.';
      }
    } catch {
      return 'La fecha del blackout no se leyó.';
    }
  }
  return null;
}

export function payloadBlackouts(
  draft: VenueDraft
): { id?: string; reason: string; startsAt: string; endsAt: string; blocking: boolean }[] {
  return keptBlackouts(draft).map((item) => ({
    ...(item.id ? { id: item.id } : {}),
    reason: item.reason.trim(),
    startsAt: toIso(item.startsAt, zoneOf(draft)),
    endsAt: toIso(item.endsAt, zoneOf(draft)),
    blocking: item.blocking,
  }));
}

export function failMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.userMessage;
  return 'No se guardó. Revisa la conexión.';
}

/** Cuerpo del `PATCH /admin/venues/:id`; el mismo que mandaba la pantalla anterior. */
export function venuePatchBody(draft: VenueDraft, blackouts: ReturnType<typeof payloadBlackouts>) {
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    address: draft.address.trim(),
    city: draft.city.trim(),
    state: draft.state.trim(),
    country: draft.country.trim(),
    postalCode: draft.postalCode.trim() || null,
    latitude: parseCoord(draft.latitude, -90, 90),
    longitude: parseCoord(draft.longitude, -180, 180),
    timezone: draft.timezone.trim(),
    totalCapacity: draft.totalCapacity,
    accessibilitySeats: draft.accessibilitySeats,
    premiumSeats: draft.premiumSeats,
    generalSeats: draft.generalSeats,
    phone: draft.phone.trim() || null,
    email: draft.email.trim() || null,
    website: draft.website.trim() || null,
    image: draft.image.trim() || null,
    boxOfficeHours: draft.boxOfficeHours.trim() || null,
    blackouts,
  };
}
