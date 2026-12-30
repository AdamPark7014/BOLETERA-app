import { readAccessConfig, ticketMatchesGate } from '../access/access.ops';

/**
 * Puerta por la que entra este boleto según las reglas de su evento («Norte», «Norte o Sur»). `null` si el evento no
 * reparte a la gente por puerta o si entra por cualquiera: entonces no hay nada que decirle.
 */
export function gateFromRules(
  section: string | null | undefined,
  offerZone: string | null | undefined,
  eventMetadata: unknown
): string | null {
  const rules = Object.values(readAccessConfig(eventMetadata).gates);
  // El tipo de boleto no llega hasta aquí: con reglas por tipo se calla antes que mandar a alguien a otra puerta.
  if (!rules.length || rules.some((r) => r.allowedTicketTypes?.length)) return null;
  const open = rules.filter((r) => ticketMatchesGate(r, { section, offer: { zone: offerZone } }));
  if (!open.length || open.length === rules.length) return null;
  // Las apps escriben «Puerta» delante: «Puerta Norte» saldría repetido.
  const names = open
    .map((r) => r.label?.trim().replace(/^puerta\s+/i, ''))
    .filter((n): n is string => Boolean(n));
  if (names.length !== open.length) return null;
  return names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(', ')} o ${names[names.length - 1]}`;
}

export function resolveTicketGate(
  section: string | null | undefined,
  offerZone: string | null | undefined,
  accessZones: { name: string; slug: string }[]
): string | null {
  if (!accessZones?.length) return null;

  const sectionKey = section?.trim().toLowerCase() || null;
  const zoneKey = offerZone?.trim().toLowerCase() || null;

  for (const zone of accessZones) {
    const slug = zone.slug.toLowerCase();
    const name = zone.name.toLowerCase();
    if (zoneKey && slug === zoneKey) return zone.name;
    if (sectionKey && (name === sectionKey || slug === sectionKey)) return zone.name;
  }

  return null;
}

export function walletTicketFields(
  t: { buyerName?: string | null; section?: string | null },
  offerZone: string | null | undefined,
  accessZones: { name: string; slug: string }[],
  eventMetadata?: unknown
): { holderName: string | null; gate: string | null } {
  const name = t.buyerName?.trim();
  return {
    holderName: name ? name : null,
    gate:
      gateFromRules(t.section, offerZone, eventMetadata) ??
      resolveTicketGate(t.section, offerZone, accessZones),
  };
}
