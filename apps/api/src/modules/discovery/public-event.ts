import { BadRequestException } from '@nestjs/common';
import { agePolicySummary } from '@boletera/shared';

/**
 * Lo que la ficha pública de un evento puede mostrar. Antes la ficha devolvía la fila completa
 * (`...event`) con la organización incluida: cuenta y CLABE del promotor, RFC, comisiones, la
 * configuración interna (`settings`, con el hash del PIN del gerente) y toda la `metadata` del
 * evento (campañas, reglas de precio, canales). Aquí se elige campo por campo qué sale.
 */

/** Políticas del evento que el comprador debe conocer antes de pagar. */
export type PublicEventPolicies = {
  /** Edad mínima para entrar; `null` = todas las edades. */
  minAge: number | null;
  /** Edad desde la que se paga boleto; `null` = no publicada. 0 = todas las edades pagan. */
  ticketFromAge: number | null;
  /** Frase lista para mostrar («Solo mayores de 18 años.»); `null` = no hay nada que decir. */
  ageSummary: string | null;
  resaleMaxPercent: number | null;
  refundDeadline: string | null;
  transferDeadline: string | null;
  resaleDeadline: string | null;
  /** Condiciones de reembolso escritas por el organizador. */
  refundTerms: string | null;
};

const MAX_AGE = 99;

function ageOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_AGE
    ? value
    : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Lee `metadata.eventPolicies` sin dejar pasar llaves internas. */
export function publicEventPolicies(metadata: unknown): PublicEventPolicies {
  const meta =
    metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  const raw =
    meta.eventPolicies && typeof meta.eventPolicies === 'object'
      ? (meta.eventPolicies as Record<string, unknown>)
      : {};
  const pct = raw.resaleMaxPercent;
  const minAge = ageOrNull(raw.minAge);
  const ticketFromAge = ageOrNull(raw.ticketFromAge);
  return {
    minAge,
    ticketFromAge,
    ageSummary: agePolicySummary({ minAge, ticketFromAge }),
    resaleMaxPercent: typeof pct === 'number' && Number.isFinite(pct) ? pct : null,
    refundDeadline: textOrNull(raw.refundDeadline),
    transferDeadline: textOrNull(raw.transferDeadline),
    resaleDeadline: textOrNull(raw.resaleDeadline),
    refundTerms: textOrNull(meta.cancellationPolicy),
  };
}

/**
 * Valida una edad que llega del admin: entero de 0 a 99, o vacío para quitarla.
 * Devuelve `undefined` si el campo no vino, para no tocar lo guardado.
 */
export function readAgeInput(value: unknown, field: string): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_AGE) {
    throw new BadRequestException(`${field} tiene que ser un número entero de 0 a ${MAX_AGE}.`);
  }
  return n;
}

type VenueRow = {
  id: string;
  name: string;
  slug: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  phone: string | null;
  website: string | null;
  image: string | null;
  boxOfficeHours: string | null;
};

/** Datos del recinto que sirven para llegar y para comprar en taquilla. */
export function publicVenue(venue: VenueRow) {
  return {
    /** Con el id la ficha puede seguir al recinto sin pedir otra vez su página. */
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    address: venue.address,
    city: venue.city,
    state: venue.state,
    country: venue.country,
    postalCode: venue.postalCode,
    latitude: venue.latitude,
    longitude: venue.longitude,
    timezone: venue.timezone,
    phone: venue.phone,
    website: venue.website,
    image: venue.image,
    boxOfficeHours: venue.boxOfficeHours,
  };
}
