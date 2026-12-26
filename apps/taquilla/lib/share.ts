import { apiJson } from './auth';

/**
 * Entregar el boleto al comprador sin papel: enlace de la orden (WhatsApp o copiar) y reenvío por correo.
 * Rutas de personal: `share-link` (enlace firmado que solo deja ver la compra), `buyer` y `send-tickets`.
 */

export type ShareLink = { shareUrl: string; publicId: string; accessToken: string };

/** Enlace de la orden para compartir. No cambia el enlace del correo del comprador; vence 7 días después del evento. */
export async function mintOrderLink(orderId: string): Promise<ShareLink> {
  const data = await apiJson<{ shareUrl: string }>(
    `/taquilla/orders/${encodeURIComponent(orderId)}/share-link`,
    { method: 'POST', body: '{}' }
  );
  const url = new URL(data.shareUrl);
  return {
    shareUrl: data.shareUrl,
    publicId: decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? ''),
    accessToken: url.searchParams.get('t') ?? '',
  };
}

/** Pone o corrige el correo (y el teléfono) del comprador en una venta ya cobrada. */
export function setOrderBuyer(
  orderId: string,
  buyer: { email: string; name?: string; phone?: string }
) {
  return apiJson<{ buyerEmail: string | null }>(
    `/taquilla/orders/${encodeURIComponent(orderId)}/buyer`,
    {
      method: 'PATCH',
      body: JSON.stringify(buyer),
    }
  );
}

/** Manda los boletos al correo guardado de la orden. Devuelve el correo enmascarado que contestó el API. */
export async function emailOrderTickets(orderId: string): Promise<string> {
  // Ruta de personal: el enlace de la taquilla solo deja ver la compra, no reenviar como el comprador.
  const data = await apiJson<{ sentTo?: string }>(
    `/taquilla/orders/${encodeURIComponent(orderId)}/send-tickets`,
    { method: 'POST', body: '{}' }
  );
  return data.sentTo ?? '';
}

/** Enlace de WhatsApp con el texto ya escrito. Con teléfono de 10 dígitos abre el chat; sin él, deja elegir contacto. */
export function whatsappUrl(shareUrl: string, eventTitle: string, phone?: string): string {
  const text = `Tus boletos de ${eventTitle}: ${shareUrl}`;
  const digits = String(phone ?? '').replace(/\D/g, '');
  const base = digits.length >= 10 ? `https://wa.me/52${digits.slice(-10)}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
