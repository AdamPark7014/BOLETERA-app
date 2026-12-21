/** Campaña de un evento tal como la entrega `GET /campaigns/list/:eventId`. */
export type Campaign = {
  id: string;
  name: string;
  type: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  allocation: number;
  quantityPerUser: number;
  discountType: string;
  discountValue: number;
  points: number | null;
  codes: string[];
  redeemed: number;
};

/** Valor para un `<input type="datetime-local">` en la hora del navegador. */
export function localInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Código que se escribe en la tienda. La anticipada no trae lista de códigos: su único código es el
 * `CAMP-…` que el API le fija (`campaignPromotionCode`); la preventa trae uno por boleto. Es solo para
 * mostrarlo: quien valida y descuenta es el API.
 */
export function campaignCodes(item: Pick<Campaign, 'id' | 'type' | 'codes'>): string[] {
  if (item.type === 'early_bird') return [`CAMP-${item.id.slice(-10).toUpperCase()}`];
  return item.codes;
}

/** Estado que ve la persona: una campaña «Activa» fuera de fechas no descuenta, y eso se dice. */
export function statusLabel(
  item: Pick<Campaign, 'status' | 'startsAt' | 'endsAt'>,
  now: Date
): string {
  if (item.status === 'ACTIVE') {
    const start = item.startsAt ? new Date(item.startsAt) : null;
    const end = item.endsAt ? new Date(item.endsAt) : null;
    if (start && start > now) return 'Programada';
    if (end && end < now) return 'Vencida';
    return 'Activa';
  }
  if (item.status === 'DRAFT') return 'Borrador';
  if (item.status === 'PAUSED') return 'En pausa';
  if (item.status === 'ENDED') return 'Terminada';
  return item.status;
}
