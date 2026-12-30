import type { ChannelConfigDto } from '../channel-management/channel.dto';
import { enabledChannelAllocationTotal } from '../channel-management/channel-validate';

export type PublishCheckStatus = 'ok' | 'warning' | 'blocker';

export type PublishCheckAction = {
  id: string;
  label: string;
  detail?: string;
};

export type PublishCheckItem = {
  id: string;
  label: string;
  status: PublishCheckStatus;
  message: string;
  detail?: string;
  /** Qué puede hacer el organizador para resolver el aviso o el bloqueo. */
  action?: PublishCheckAction;
};

export type EventPublishValidation = {
  eventId: string;
  /** True when no blocker checks remain. */
  ready: boolean;
  progress: {
    total: number;
    passed: number;
    warnings: number;
    blockers: number;
  };
  checks: PublishCheckItem[];
  validatedAt: string;
};

type BuildValidationInput = {
  eventId: string;
  venue: { id: string; name: string } | null;
  map: {
    sectionCount: number;
    seatCount: number;
    /** Lugares de las zonas de pie (su cupo). */
    dePie?: number;
    /** Zonas de pie sin cupo escrito: publicadas así no tendrían nada que vender. */
    sinCupo?: string[];
    geometryErrors: number;
    geometryWarnings: number;
    layoutPublishStatus: string | null;
  } | null;
  pricing: {
    minPrice: number;
    offerCount: number;
    pricedOfferCount: number;
    unpricedOfferCount: number;
    /** Secciones del plano sin precio propio: al publicar toman uno de los ya escritos. */
    seccionesSinPrecio?: string[];
  };
  payment: {
    ready: boolean;
    demo: boolean;
    missing: string[];
    warnings: string[];
  };
  refund: {
    refundable: boolean;
    hasDocumentedTerms: boolean;
  };
  images: {
    hasImage: boolean;
    hasBanner: boolean;
  };
  channels: {
    configured: boolean;
    allocationTotal: number | null;
    enabledCount: number;
  };
  inventory: {
    published: boolean;
    ticketCount: number;
    /** Butacas más lugares de pie: un boleto por cada uno. */
    layoutSeatCount: number;
    totalCapacity: number;
  };
  /** Ventana de venta del evento (salesStartAt / salesEndAt). */
  salesWindow: {
    hasStart: boolean;
    hasEnd: boolean;
    valid: boolean;
    message?: string;
  };
  /**
   * Cupo declarado vs lugares del mapa (butacas y de pie). `null` si aún no hay mapa con asientos
   * (entonces el check de inventario/mapa ya cubre el hueco).
   */
  capacityMatch: {
    declared: number;
    mapSeats: number;
    dePie?: number;
    matches: boolean;
    hasExplanation: boolean;
  } | null;
};

function item(
  id: string,
  label: string,
  status: PublishCheckStatus,
  message: string,
  detail?: string,
  action?: PublishCheckAction
): PublishCheckItem {
  return { id, label, status, message, detail, action };
}

const cuenta = (n: number, uno: string, varios: string) =>
  `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;
/** «154 asientos», «40 lugares de pie» o «154 asientos y 40 lugares de pie». */
const lugaresDelMapa = (map: { seatCount: number; dePie?: number }) =>
  [
    map.seatCount || !map.dePie ? cuenta(map.seatCount, 'asiento', 'asientos') : '',
    map.dePie ? cuenta(map.dePie, 'lugar de pie', 'lugares de pie') : '',
  ]
    .filter(Boolean)
    .join(' y ');
const pesos = (n: number) => `$${n.toLocaleString('es-MX')}`;

function readChannelConfig(metadata: Record<string, unknown> | null): ChannelConfigDto | null {
  if (!metadata) return null;
  const raw =
    (metadata.channels as ChannelConfigDto | undefined) ??
    (metadata.channelAllocation as ChannelConfigDto | undefined);
  if (!raw || typeof raw !== 'object') return null;
  return raw;
}

/** Pure builder — all data comes from Prisma / services, no mocks. */
export function buildEventPublishValidation(input: BuildValidationInput): EventPublishValidation {
  const checks: PublishCheckItem[] = [];

  // --- Venue ---
  if (!input.venue) {
    checks.push(
      item(
        'venue',
        'Recinto',
        'blocker',
        'El evento no tiene recinto asignado.',
        'Elige el recinto en los datos del evento.'
      )
    );
  } else {
    checks.push(item('venue', 'Recinto', 'ok', `Recinto: ${input.venue.name}.`));
  }

  // --- Map ---
  if (!input.map || input.map.sectionCount === 0) {
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'blocker',
        'No hay mapa con secciones en el recinto.',
        'Dibuja y guarda el mapa en el editor de mapa antes de publicar.'
      )
    );
  } else if (input.map.sinCupo?.length) {
    const faltan = input.map.sinCupo;
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'blocker',
        `Falta el cupo de ${faltan
          .slice(0, 4)
          .map((zona) => `«${zona}»`)
          .join(', ')}${faltan.length > 4 ? ` y ${faltan.length - 4} más` : ''}.`,
        'Es una zona de pie sin cupo: escríbelo en el plano del recinto o dibuja sus butacas.'
      )
    );
  } else if (input.map.seatCount + (input.map.dePie ?? 0) === 0) {
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'blocker',
        'El mapa no tiene asientos generados.',
        'Agrega filas o asientos en el editor de mapa.'
      )
    );
  } else if (input.map.geometryErrors > 0) {
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'blocker',
        input.map.geometryErrors === 1
          ? 'El mapa tiene 1 problema por corregir.'
          : `El mapa tiene ${input.map.geometryErrors} problemas por corregir.`,
        'Ábrelo en el editor de mapa: el panel Validación dice cuál es y dónde está.'
      )
    );
  } else if (input.map.geometryWarnings > 0) {
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'warning',
        `${lugaresDelMapa(input.map)} · ${
          input.map.geometryWarnings === 1 ? '1 aviso' : `${input.map.geometryWarnings} avisos`
        } en el mapa.`,
        input.map.layoutPublishStatus !== 'PUBLISHED'
          ? 'El mapa del recinto todavía no está publicado.'
          : undefined
      )
    );
  } else {
    checks.push(
      item(
        'map',
        'Mapa de asientos',
        'ok',
        `${cuenta(input.map.sectionCount, 'sección', 'secciones')} · ${lugaresDelMapa(input.map)}.`,
        input.map.layoutPublishStatus && input.map.layoutPublishStatus !== 'PUBLISHED'
          ? 'El mapa del recinto todavía no está publicado.'
          : undefined
      )
    );
  }

  // --- Ventana de venta ---
  if (!input.salesWindow.hasStart || !input.salesWindow.hasEnd) {
    checks.push(
      item(
        'sales_window',
        'Ventana de venta',
        'blocker',
        'Falta la ventana de venta (apertura y cierre).',
        'Indica cuándo abre y cierra la venta antes de publicar.',
        { id: 'edit_sales', label: 'Completar ventana de venta' }
      )
    );
  } else if (!input.salesWindow.valid) {
    checks.push(
      item(
        'sales_window',
        'Ventana de venta',
        'blocker',
        input.salesWindow.message ?? 'La ventana de venta no es válida.',
        undefined,
        { id: 'edit_sales', label: 'Corregir ventana de venta' }
      )
    );
  } else {
    checks.push(
      item('sales_window', 'Ventana de venta', 'ok', 'Apertura y cierre de venta definidos.')
    );
  }

  // --- Offers / pricing ---
  if (input.pricing.minPrice <= 0 && input.pricing.pricedOfferCount === 0) {
    checks.push(
      item(
        'offers',
        'Ofertas y precios',
        'blocker',
        'El evento no tiene precios.',
        'Ponle precio a cada zona en Precios.'
      )
    );
  } else if (input.pricing.unpricedOfferCount > 0) {
    checks.push(
      item(
        'offers',
        'Ofertas y precios',
        'blocker',
        input.pricing.unpricedOfferCount === 1
          ? 'Falta el precio de 1 tipo de boleto.'
          : `Falta el precio de ${input.pricing.unpricedOfferCount} tipos de boleto.`,
        'Escríbelo en Precios. Tiene que ser mayor que cero.'
      )
    );
  } else if (input.pricing.offerCount > 0 && input.pricing.seccionesSinPrecio?.length) {
    const faltan = input.pricing.seccionesSinPrecio;
    checks.push(
      item(
        'offers',
        'Ofertas y precios',
        'warning',
        `${cuenta(faltan.length, 'zona del plano', 'zonas del plano')} sin precio propio: ${faltan.slice(0, 4).join(', ')}${faltan.length > 4 ? ` y ${faltan.length - 4} más` : ''}.`,
        `Al publicar toman un precio que ya escribiste, desde ${pesos(input.pricing.minPrice)}. Revísalos después de publicar, antes de compartir el evento.`
      )
    );
  } else if (input.pricing.offerCount === 0) {
    checks.push(
      item(
        'offers',
        'Ofertas y precios',
        'warning',
        `Precio desde ${pesos(input.pricing.minPrice)}. Los tipos de boleto se crean al publicar.`
      )
    );
  } else {
    checks.push(
      item(
        'offers',
        'Ofertas y precios',
        'ok',
        `${cuenta(input.pricing.pricedOfferCount, 'tipo de boleto', 'tipos de boleto')} con precio, desde ${pesos(input.pricing.minPrice)}.`
      )
    );
  }

  // --- Payment ---
  if (!input.payment.ready && !input.payment.demo) {
    checks.push(
      item(
        'payment',
        'Configuración de pagos',
        'blocker',
        'Los cobros con Banorte todavía no están activados.',
        'Los activa Black Ticket: pídeselo a tu contacto.'
      )
    );
  } else if (!input.payment.ready || input.payment.demo) {
    checks.push(
      item(
        'payment',
        'Configuración de pagos',
        'warning',
        input.payment.demo
          ? 'Los cobros están en modo de prueba: no se cobra de verdad.'
          : 'Falta terminar de activar los cobros en línea.',
        'Antes de vender, pide a Black Ticket que active los cobros reales.'
      )
    );
  } else {
    checks.push(
      item('payment', 'Configuración de pagos', 'ok', 'Banorte configurado para cobro en línea.')
    );
  }

  // --- Refund policy ---
  if (!input.refund.hasDocumentedTerms) {
    checks.push(
      item(
        'refund',
        'Política de reembolso',
        'warning',
        input.refund.refundable
          ? 'Permites reembolsos, pero faltan sus condiciones por escrito.'
          : 'Falta escribir que el evento no da reembolsos y en qué casos sí.',
        'Escríbelas en Editar evento, pestaña Políticas, en «Condiciones de reembolso».'
      )
    );
  } else {
    checks.push(
      item(
        'refund',
        'Política de reembolso',
        'ok',
        input.refund.refundable
          ? 'Permite reembolsos y sus condiciones están escritas.'
          : 'No da reembolsos y sus condiciones están escritas.'
      )
    );
  }

  // --- Images ---
  if (!input.images.hasImage && !input.images.hasBanner) {
    checks.push(
      item(
        'images',
        'Imágenes',
        'blocker',
        'Falta la imagen del evento.',
        'Agrega una imagen principal o un banner para la cartelera.',
        { id: 'edit_image', label: 'Agregar imagen' }
      )
    );
  } else {
    checks.push(
      item(
        'images',
        'Imágenes',
        'ok',
        input.images.hasImage && input.images.hasBanner
          ? 'Imagen principal y banner presentes.'
          : input.images.hasImage
            ? 'Imagen principal presente.'
            : 'Banner presente.'
      )
    );
  }

  // --- Channels ---
  if (!input.channels.configured) {
    checks.push(
      item(
        'channels',
        'Canales de venta',
        'blocker',
        'Falta decir dónde se venden los boletos.',
        'Reparte el 100 % entre los canales de venta en la pestaña Canales.'
      )
    );
  } else if (input.channels.allocationTotal !== 100) {
    checks.push(
      item(
        'channels',
        'Canales de venta',
        'blocker',
        `Los canales suman ${input.channels.allocationTotal ?? 0} % y tienen que sumar 100 %.`,
        'Corrígelo en la pestaña Canales.'
      )
    );
  } else if (input.channels.enabledCount === 0) {
    checks.push(
      item('channels', 'Canales de venta', 'blocker', 'Ningún canal de venta está habilitado.')
    );
  } else {
    checks.push(
      item(
        'channels',
        'Canales de venta',
        'ok',
        `${cuenta(input.channels.enabledCount, 'canal activo', 'canales activos')} · 100 % repartido.`
      )
    );
  }

  // --- Inventory ---
  if (input.inventory.published) {
    if (input.inventory.ticketCount === 0) {
      checks.push(
        item(
          'inventory',
          'Inventario',
          'blocker',
          'El evento está publicado, pero no tiene boletos.',
          'Vuelve a publicar los boletos desde el mapa del recinto.'
        )
      );
    } else if (
      input.inventory.layoutSeatCount > 0 &&
      input.inventory.ticketCount < input.inventory.layoutSeatCount
    ) {
      checks.push(
        item(
          'inventory',
          'Inventario',
          'warning',
          `${input.inventory.ticketCount.toLocaleString('es-MX')} boletos · el mapa tiene ${input.inventory.layoutSeatCount.toLocaleString('es-MX')} lugares.`,
          'Puede haber lugares sin boleto. Para crearlos, vuelve a publicar.'
        )
      );
    } else {
      checks.push(
        item(
          'inventory',
          'Inventario',
          'ok',
          `${input.inventory.ticketCount.toLocaleString('es-MX')} boletos publicados.`
        )
      );
    }
  } else if (input.inventory.layoutSeatCount > 0) {
    checks.push(
      item(
        'inventory',
        'Inventario',
        'ok',
        `Al publicar se crean unos ${input.inventory.layoutSeatCount.toLocaleString('es-MX')} boletos.`,
        `Aforo declarado: ${input.inventory.totalCapacity.toLocaleString('es-MX')}.`
      )
    );
  } else {
    checks.push(
      item(
        'inventory',
        'Inventario',
        'blocker',
        'El mapa no tiene asientos, así que no hay boletos que crear.',
        'Agrega asientos en el editor de mapa.'
      )
    );
  }

  // --- Cupo vs aforo del mapa (antes vivía como error genérico de geometría) ---
  if (input.capacityMatch) {
    const { declared, mapSeats, matches, hasExplanation } = input.capacityMatch;
    const declaredLabel = declared.toLocaleString('es-MX');
    const seatsLabel = mapSeats.toLocaleString('es-MX');
    const lugares = input.capacityMatch.dePie ? 'lugares' : 'butacas';
    const losDelMapa = `${input.capacityMatch.dePie ? 'los' : 'las'} ${lugares} del mapa`;
    if (matches) {
      checks.push(item('capacity', 'Cupo y aforo', 'ok', `Cupo = aforo del mapa (${seatsLabel}).`));
    } else if (hasExplanation) {
      checks.push(
        item(
          'capacity',
          'Cupo y aforo',
          'warning',
          `El cupo declarado (${declaredLabel}) no coincide con ${losDelMapa} (${seatsLabel}).`,
          'Hay una explicación guardada; igual puedes alinear el cupo al mapa.',
          {
            id: 'sync_capacity',
            label: `Igualar cupo al mapa (${seatsLabel} ${lugares})`,
            detail: `El cupo del evento pasa a ser el número de ${lugares} del mapa.`,
          }
        )
      );
    } else {
      checks.push(
        item(
          'capacity',
          'Cupo y aforo',
          'blocker',
          `El cupo declarado (${declaredLabel}) no coincide con ${losDelMapa} (${seatsLabel}).`,
          'Iguala el cupo al mapa, o escribe una explicación de al menos 20 caracteres si la diferencia es a propósito.',
          {
            id: 'sync_capacity',
            label: `Igualar cupo al mapa (${seatsLabel} ${lugares})`,
            detail: `El cupo del evento pasa a ser el número de ${lugares} del mapa.`,
          }
        )
      );
    }
  }

  const blockers = checks.filter((c) => c.status === 'blocker').length;
  const warnings = checks.filter((c) => c.status === 'warning').length;
  const passed = checks.filter((c) => c.status === 'ok').length;

  return {
    eventId: input.eventId,
    ready: blockers === 0,
    progress: {
      total: checks.length,
      passed,
      warnings,
      blockers,
    },
    checks,
    validatedAt: new Date().toISOString(),
  };
}

export function channelConfigFromMetadata(metadata: Record<string, unknown> | null): {
  configured: boolean;
  allocationTotal: number | null;
  enabledCount: number;
} {
  const config = readChannelConfig(metadata);
  if (!config) {
    return { configured: false, allocationTotal: null, enabledCount: 0 };
  }
  let enabledCount = 0;
  for (const key of Object.keys(config) as (keyof ChannelConfigDto)[]) {
    const slot = config[key];
    if (slot && slot.enabled !== false && (slot.allocation ?? 0) > 0) enabledCount += 1;
  }
  return {
    configured: true,
    allocationTotal: enabledChannelAllocationTotal(config),
    enabledCount,
  };
}

export function hasDocumentedRefundTerms(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) return false;
  if (typeof metadata.terms === 'string' && metadata.terms.trim().length >= 20) return true;
  if (metadata.refundPolicy && typeof metadata.refundPolicy === 'object') return true;
  if (
    typeof metadata.cancellationPolicy === 'string' &&
    metadata.cancellationPolicy.trim().length >= 20
  ) {
    return true;
  }
  return false;
}

/** Explicación del desfase cupo ≠ butacas del mapa (sin migración: vive en metadata). */
export function hasCapacityExplanation(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) return false;
  return (
    typeof metadata.capacityExplanation === 'string' &&
    metadata.capacityExplanation.trim().length >= 20
  );
}
