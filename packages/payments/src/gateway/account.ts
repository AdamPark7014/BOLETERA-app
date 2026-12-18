/**
 * Cuenta de pasarela: de quién son las llaves con las que se cobra una venta.
 *
 * Cada organización (y, si quiere, cada evento) cobra con SU cuenta. La API
 * la resuelve por venta y se la pasa al proveedor; el proveedor nunca toma
 * llaves de otro cliente ni de variables globales cuando recibe una cuenta.
 */
import type { PaymentProviderId } from '../types';

export type GatewayAccount = {
  /** Id del registro; viaja en la URL del aviso de pago para saber de quién es. */
  id: string;
  provider: PaymentProviderId;
  /** Llaves ya descifradas. Nunca se registran ni se devuelven al panel. */
  credentials: Record<string, string>;
  /** Origen público de la tienda del comprador (su subdominio o dominio). */
  webUrl: string;
  /** Base pública de la API para los avisos de pago. */
  apiUrl: string;
  /** Texto en el estado de cuenta del comprador. */
  statementDescriptor?: string;
  testMode?: boolean;
};

/** Ruta del aviso de pago de una cuenta: cada cuenta tiene la suya. */
export function gatewayWebhookUrl(
  account: Pick<GatewayAccount, 'id' | 'provider' | 'apiUrl'>
): string {
  return `${account.apiUrl.replace(/\/$/, '')}/api/v1/payments/webhooks/${account.provider}/${account.id}`;
}
