/** Lo que el escáner del panel dejó en cola, convertido al lote de `POST /access/scans/sync`. */
export type EnCola = {
  raw: string;
  at: string;
  ticketId?: string;
  zoneId?: string;
  eventId?: string;
};

function firma(raw: string): string | undefined {
  try {
    const parsed = JSON.parse(raw) as { s?: unknown };
    return typeof parsed.s === 'string' ? parsed.s : undefined;
  } catch {
    return undefined;
  }
}

/** Lo leído sin `ticketId` (código del PDF o impreso) viaja como `ticketCode`; siempre con la función de esa puerta. */
export function loteDeSincronizacion(items: EnCola[]) {
  return items.map((i) => ({
    ticketId: i.ticketId,
    ticketCode: i.ticketId ? undefined : i.raw.trim(),
    eventId: i.eventId || undefined,
    scannedAt: i.at,
    zoneId: i.zoneId || undefined,
    signature: firma(i.raw),
  }));
}
