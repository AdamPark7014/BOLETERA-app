import { BadRequestException } from '@nestjs/common';
import type { AccessEventConfig, AccessGateRule } from './access.ops';

/** Lo que el panel manda al guardar las puertas de una función. */
export type GatesInput = {
  reentryAllowed?: unknown;
  maxReentries?: unknown;
  gates?: unknown;
};

export type GateDraft = { id: string | null; name: string; allowedZones: string[] };

export type GatesPlan = { reentryAllowed: boolean; maxReentries: number; gates: GateDraft[] };

export const MAX_GATES = 40;
const MAX_NAME = 40;
const MAX_REENTRIES = 20;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** `Puerta Norte` → `puerta-norte`; un nombre sin letras ni números queda como `puerta`. */
export function gateSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'puerta';
}

/**
 * Revisa lo que se va a guardar. Lo que no se puede guardar se dice con el nombre de la puerta o de la zona: quien
 * configura no ve claves internas.
 */
export function planGates(
  input: GatesInput,
  zones: readonly { zone: string; name: string }[]
): GatesPlan {
  if (!Array.isArray(input?.gates)) throw new BadRequestException('Falta la lista de puertas.');
  if (input.gates.length > MAX_GATES) {
    throw new BadRequestException(`Son demasiadas puertas: el máximo es ${MAX_GATES}.`);
  }
  const gates = input.gates.map((raw): GateDraft => {
    const g = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof g.name === 'string' ? g.name.trim().replace(/\s+/g, ' ') : '';
    if (!name) throw new BadRequestException('Cada puerta necesita un nombre.');
    if (name.length > MAX_NAME) {
      throw new BadRequestException(`El nombre «${name.slice(0, MAX_NAME)}…» es muy largo.`);
    }
    const asked = Array.isArray(g.allowedZones) ? g.allowedZones : [];
    const allowedZones = [
      ...new Set(
        asked.map((z) => {
          const known = typeof z === 'string' ? zones.find((x) => same(x.zone, z)) : undefined;
          if (!known) {
            throw new BadRequestException(`«${name}» tiene una zona que este evento no vende.`);
          }
          return known.zone;
        })
      ),
    ];
    return { id: typeof g.id === 'string' && g.id ? g.id : null, name, allowedZones };
  });
  for (const [i, g] of gates.entries()) {
    if (gates.some((o, j) => j < i && same(o.name, g.name))) {
      throw new BadRequestException(`Hay dos puertas que se llaman «${g.name}».`);
    }
    if (g.id && gates.some((o, j) => j < i && o.id === g.id)) {
      throw new BadRequestException('Una puerta viene repetida.');
    }
  }
  // Una zona vendida que ninguna puerta recibe deja a su gente afuera el día del evento.
  const closed = gates.length
    ? zones.filter(
        (z) =>
          !gates.some((g) => !g.allowedZones.length || g.allowedZones.some((a) => same(a, z.zone)))
      )
    : [];
  if (closed.length) {
    throw new BadRequestException(
      `Ninguna puerta recibe a ${closed.map((z) => `«${z.name}»`).join(', ')}. Agrégala a una puerta.`
    );
  }
  const reentryAllowed = input.reentryAllowed === true;
  const times = Math.floor(Number(input.maxReentries ?? 1));
  if (reentryAllowed && !(times >= 1 && times <= MAX_REENTRIES)) {
    throw new BadRequestException(`Los reingresos van de 1 a ${MAX_REENTRIES} por boleto.`);
  }
  return { reentryAllowed, maxReentries: reentryAllowed ? times : 0, gates };
}

/** Reglas por guardar en `metadata.access`; lo que el panel no edita (tipos y secciones) se conserva. */
export function accessMetadata(
  plan: GatesPlan & { gates: (GateDraft & { id: string })[] },
  before: AccessEventConfig
): Record<string, unknown> {
  const gates: Record<string, AccessGateRule> = {};
  for (const g of plan.gates) {
    const prev = before.gates[g.id];
    gates[g.id] = {
      label: g.name,
      allowedZones: g.allowedZones,
      ...(prev?.allowedTicketTypes ? { allowedTicketTypes: prev.allowedTicketTypes } : {}),
      ...(prev?.allowedSections ? { allowedSections: prev.allowedSections } : {}),
    };
  }
  return { reentryAllowed: plan.reentryAllowed, maxReentries: plan.maxReentries, gates };
}
