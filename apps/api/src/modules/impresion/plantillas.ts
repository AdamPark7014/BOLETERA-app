import { formatEventDateTime, formatMoney } from '../notification/email-layout';
import type { Bloque, Documento, Hoja } from './documento';

export type BoletoAImprimir = {
  codigo: string;
  evento: string;
  empieza: Date;
  zona: string;
  recinto?: string | null;
  seccion?: string | null;
  fila?: string | null;
  asiento?: string | null;
  oferta?: string | null;
  tipoDeComprador?: string | null;
  notaDePuerta?: string | null;
  precio?: number | null;
  moneda: string;
  folio: string;
};

const centro = (texto: string, mas: { negrita?: boolean; tamano?: 1 | 2 } = {}): Bloque => ({
  tipo: 'texto',
  texto,
  alinear: 'centro',
  ...mas,
});

const marcaDeCopia = (copia: number): Bloque[] =>
  copia > 0 ? [centro(`REIMPRESIÓN ${copia}`, { negrita: true })] : [];

/**
 * Un boleto por hoja. El QR es `Ticket.code`, sin firma: el firmado cambia cada 15 segundos y en papel nacería vencido
 * (ver `ticket-pdf.service.ts`). La puerta acepta este código y entra una sola vez, aunque haya dos papeles.
 */
export function boletos(lista: BoletoAImprimir[], copia: number): Documento {
  return {
    hojas: lista.map((b, i): Hoja => {
      const lugar = [
        b.fila ? `Fila ${b.fila}` : null,
        b.asiento ? `Asiento ${b.asiento}` : null,
      ].filter(Boolean);
      return {
        bloques: [
          ...marcaDeCopia(copia),
          centro(b.evento, { negrita: true, tamano: 2 }),
          centro(formatEventDateTime(b.empieza, b.zona)),
          ...(b.recinto ? [centro(b.recinto)] : []),
          { tipo: 'raya' },
          centro(b.seccion || b.oferta || 'Entrada general', { negrita: true, tamano: 2 }),
          ...(lugar.length ? [centro(lugar.join('  '), { negrita: true, tamano: 2 })] : []),
          ...(b.tipoDeComprador ? [centro(b.tipoDeComprador, { negrita: true })] : []),
          ...(b.notaDePuerta ? [centro(b.notaDePuerta)] : []),
          { tipo: 'espacio' },
          { tipo: 'qr', datos: b.codigo },
          centro(b.codigo),
          { tipo: 'raya' },
          ...(b.precio != null
            ? [
                {
                  tipo: 'par',
                  izquierda: 'Precio',
                  derecha: b.precio > 0 ? formatMoney(b.precio, b.moneda) : 'Cortesía',
                } as Bloque,
              ]
            : []),
          { tipo: 'par', izquierda: b.folio, derecha: `Boleto ${i + 1} de ${lista.length}` },
          centro('Válido para una entrada'),
        ],
      };
    }),
  };
}

export type ReciboAImprimir = {
  receiptNumber: string;
  timestamp: string;
  timezone: string;
  eventName: string;
  quantity: number;
  subtotal: number;
  fees: number;
  taxes: number;
  total: number;
  paymentMethod: string;
  paymentParts?: Array<{ method: string; amount: number }>;
  cashReceived?: number;
  changeGiven?: number;
};

const FORMAS: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  COMP: 'Cortesía',
  MIXED: 'Mixto',
};
const forma = (m: string) => FORMAS[m] ?? m;

/** El cajón se abre solo si entró efectivo y no es reimpresión (misma regla que `apps/taquilla/lib/cajon.ts`). */
export function abreCajon(r: ReciboAImprimir, copia: number): boolean {
  if (copia > 0) return false;
  if (r.paymentParts?.length) {
    return r.paymentParts.some((p) => p.method === 'CASH' && p.amount > 0);
  }
  return r.paymentMethod === 'CASH';
}

export function recibo(
  r: ReciboAImprimir,
  negocio: string,
  moneda: string,
  copia: number
): Documento {
  const dinero = (n: number) => formatMoney(n, moneda);
  const par = (izquierda: string, derecha: string, negrita = false): Bloque => ({
    tipo: 'par',
    izquierda,
    derecha,
    negrita,
  });
  return {
    abrirCajon: abreCajon(r, copia),
    hojas: [
      {
        bloques: [
          centro(negocio, { negrita: true }),
          ...marcaDeCopia(copia),
          centro(r.receiptNumber),
          centro(formatEventDateTime(r.timestamp, r.timezone)),
          { tipo: 'raya' },
          { tipo: 'texto', texto: r.eventName, negrita: true },
          par('Boletos', String(r.quantity)),
          par('Subtotal', dinero(r.subtotal)),
          ...(r.fees > 0 ? [par('Cargos', dinero(r.fees))] : []),
          ...(r.taxes > 0 ? [par('IVA', dinero(r.taxes))] : []),
          par('Total', dinero(r.total), true),
          { tipo: 'raya' },
          ...(r.paymentParts?.length
            ? r.paymentParts.map((p) => par(forma(p.method), dinero(p.amount)))
            : [par('Pago', forma(r.paymentMethod))]),
          ...(r.cashReceived != null ? [par('Recibido', dinero(r.cashReceived))] : []),
          ...(r.changeGiven ? [par('Cambio', dinero(r.changeGiven), true)] : []),
          { tipo: 'espacio' },
          centro('Gracias por tu compra'),
        ],
      },
    ],
  };
}

/** Papel de prueba: enseña si el ancho, los acentos, el QR y el corte de esta impresora están bien puestos. */
export function prueba(impresora: string, columnas: number, ahora: Date): Documento {
  return {
    hojas: [
      {
        bloques: [
          centro('PRUEBA', { negrita: true, tamano: 2 }),
          centro(impresora),
          centro(formatEventDateTime(ahora)),
          { tipo: 'raya' },
          { tipo: 'texto', texto: 'Acentos: á é í ó ú ñ Ñ ü ¿ ¡' },
          { tipo: 'par', izquierda: 'Izquierda', derecha: 'Derecha' },
          { tipo: 'texto', texto: '1234567890'.repeat(7).slice(0, columnas) },
          { tipo: 'qr', datos: 'PRUEBA' },
          centro('Si la línea de números ocupa un solo renglón y el código se lee, está lista.'),
        ],
      },
    ],
  };
}
