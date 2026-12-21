import { apiJson, getApiBase } from './auth';

/**
 * Entregar el boleto al comprador sin papel: enlace de la orden (WhatsApp o copiar) y reenvío por correo.
 * El API ya tenía las tres rutas (`share-link`, `buyer`, `resend`); la ventanilla no las usaba.
 */

export type ShareLink = { shareUrl: string; publicId: string; accessToken: string };

/** Enlace nuevo de la orden. Cada llamada cambia el enlace anterior: se pide al momento de enviar, no antes. */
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
  const link = await mintOrderLink(orderId);
  if (!link.publicId || !link.accessToken) throw new Error('No se pudo preparar el envío.');
  const res = await fetch(
    `${getApiBase()}/orders/${encodeURIComponent(link.publicId)}/resend?accessToken=${encodeURIComponent(link.accessToken)}`,
    { method: 'POST' }
  );
  const body = (await res.json().catch(() => ({}))) as { sentTo?: string; message?: string };
  if (!res.ok) {
    const text = typeof body.message === 'string' ? body.message : '';
    throw new Error(text || 'No se pudo enviar el correo. Intenta de nuevo.');
  }
  return body.sentTo ?? '';
}

/** Enlace de WhatsApp con el texto ya escrito. Con teléfono de 10 dígitos abre el chat; sin él, deja elegir contacto. */
export function whatsappUrl(shareUrl: string, eventTitle: string, phone?: string): string {
  const text = `Tus boletos de ${eventTitle}: ${shareUrl}`;
  const digits = String(phone ?? '').replace(/\D/g, '');
  const base = digits.length >= 10 ? `https://wa.me/52${digits.slice(-10)}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
