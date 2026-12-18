/**
 * Catálogo de pasarelas que el panel sabe configurar.
 *
 * El formulario del panel se dibuja con esto: agregar un proveedor es agregar
 * una entrada aquí y su clase en `providers/`. `platform` no es un proveedor:
 * es la decisión explícita de cobrar con la cuenta predeterminada de la
 * plataforma.
 */
export type GatewayFieldSpec = {
  key: string;
  label: string;
  /** Los secretos se guardan cifrados y el panel solo muestra los últimos 4. */
  secret: boolean;
  required: boolean;
  hint?: string;
};

export type GatewayCatalogEntry = {
  id: string;
  name: string;
  /** `ready`: ya cobra. `pending`: se pueden guardar las llaves, aún no cobra. */
  status: 'ready' | 'pending';
  summary: string;
  fields: GatewayFieldSpec[];
};

export const PLATFORM_GATEWAY = 'platform';

export const GATEWAY_CATALOG: readonly GatewayCatalogEntry[] = [
  {
    id: 'centumpay',
    name: 'CentumPay',
    status: 'ready',
    summary:
      'Pagos a distancia de Centum. Las llaves reales están en CentumPay → Pagos a distancia → Documentación; las de pruebas las da soporte de CentumPay.',
    fields: [
      { key: 'apiKey', label: 'API KEY', secret: true, required: true },
      { key: 'apiSecret', label: 'API SECRET', secret: true, required: true },
      {
        key: 'apiTotp',
        label: 'API TOTP',
        secret: true,
        required: true,
        hint: 'Semilla con la que se calcula el código temporal de cada llamada.',
      },
      {
        key: 'apiHash',
        label: 'API HASH',
        secret: true,
        required: true,
        hint: 'Abre la ventana de pago de CentumPay.',
      },
      {
        key: 'website',
        label: 'Sitio registrado en CentumPay',
        secret: false,
        required: false,
        hint: 'El sitio con el que se dio de alta el comercio. Vacío = la tienda del cliente.',
      },
      {
        key: 'wlName',
        label: 'Identificador wl_name',
        secret: false,
        required: false,
        hint: 'Lo asigna CentumPay. Vacío = wl_centumpay.',
      },
    ],
  },
];

export function gatewayCatalogEntry(id: string): GatewayCatalogEntry | undefined {
  return GATEWAY_CATALOG.find((g) => g.id === id);
}

/** Valida y limpia las llaves que manda el panel contra el catálogo. */
export function normalizeGatewayCredentials(
  providerId: string,
  input: Record<string, unknown>,
  previous: Record<string, string> = {}
): { credentials: Record<string, string>; missing: string[] } {
  const entry = gatewayCatalogEntry(providerId);
  if (!entry) return { credentials: {}, missing: [] };
  const credentials: Record<string, string> = {};
  const missing: string[] = [];
  for (const field of entry.fields) {
    const raw = input[field.key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    // Campo vacío al editar = conservar la llave guardada.
    const final = value || previous[field.key] || '';
    if (final) credentials[field.key] = final;
    else if (field.required) missing.push(field.label);
  }
  return { credentials, missing };
}

/** Lo único de una llave que el panel puede volver a ver. */
export function maskCredential(value: string): string {
  const v = value.trim();
  if (v.length <= 8) return '••••';
  return `••••${v.slice(-4)}`;
}
