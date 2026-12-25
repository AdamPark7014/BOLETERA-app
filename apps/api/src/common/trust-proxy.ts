/**
 * Redes privadas: la de Docker, donde viven Traefik y los contenedores. Un comprador de internet nunca llega
 * desde ahí, así que su `x-forwarded-for` no cuenta.
 */
export const PRIVATE_PROXY_NETWORKS = 'loopback, uniquelocal';

/**
 * `TRUST_PROXY` → ajuste de Express. Vacío = sin proxy. Se aceptan redes (lo recomendado) o número de saltos;
 * `true` confiaría en cualquiera (cada quien elegiría su IP), así que se lee como «solo redes privadas».
 */
export function trustProxySetting(raw: string | undefined): string | number | null {
  const value = raw?.trim();
  if (!value || value === '0' || value.toLowerCase() === 'false') return null;
  if (value.toLowerCase() === 'true') return PRIVATE_PROXY_NETWORKS;
  return /^\d+$/.test(value) ? Number(value) : value;
}
