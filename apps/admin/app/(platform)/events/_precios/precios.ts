// Cálculo de la pestaña Precios: lo que se escribe, lo que cambia y lo que se manda. Quien cobra es la API
// (`common/method-price.ts`); aquí solo se enseña el mismo resultado antes de guardar.

export type Metodo = 'CARD' | 'TRANSFER' | 'CASH';
export const METODOS: readonly Metodo[] = ['CARD', 'TRANSFER', 'CASH'];
export const NOMBRE_METODO: Record<Metodo, string> = {
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  CASH: 'Efectivo',
};
export const MAX_DESCUENTO = 50;

export type ZonaGuardada = {
  id: string;
  name: string;
  zone: string;
  basePrice: number;
  transferPrice: number | null;
  cashPrice: number | null;
  total: number;
  remaining: number;
  isAvailable: boolean;
};

export type PreciosGuardados = {
  transferPercentOff: number | null;
  cashPercentOff: number | null;
  /** `false`: el precio por forma de pago aún no se usa; solo hay un precio por zona. */
  byMethod: boolean;
  online: { SPEI: boolean; OXXO: boolean };
  zones: ZonaGuardada[];
};

/** Lo que está en los campos. En transferencia y efectivo, `null` = sigue el descuento del evento. */
export type BorradorZona = {
  nombre: string;
  aLaVenta: boolean;
  CARD: string;
  TRANSFER: string | null;
  CASH: string | null;
};
export type Borrador = {
  descuento: { TRANSFER: number; CASH: number };
  zonas: Record<string, BorradorZona>;
};
export type PreciosZona = Record<Metodo, number | null>;

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** «1,500.50» o «$1500.5» → 1500.5. Vacío, texto o más de dos decimales → `null`. */
export function leerMonto(texto: string): number | null {
  const limpio = texto.replace(/[$,\s]/g, '');
  return /^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(limpio) ? Number(limpio) : null;
}

export function escribirMonto(n: number | null): string {
  if (n == null) return '';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export function borradorDe(guardado: PreciosGuardados): Borrador {
  const propio = (n: number | null) => (n == null ? null : escribirMonto(n));
  return {
    descuento: {
      TRANSFER: guardado.transferPercentOff ?? 0,
      CASH: guardado.cashPercentOff ?? 0,
    },
    zonas: Object.fromEntries(
      guardado.zones.map((z) => [
        z.id,
        {
          nombre: z.name,
          aLaVenta: z.isAvailable,
          CARD: escribirMonto(z.basePrice),
          TRANSFER: propio(z.transferPrice),
          CASH: propio(z.cashPrice),
        },
      ])
    ),
  };
}

/** Lo que cobraría la forma de pago si la zona no tuviera precio propio. */
export function precioDelEvento(
  zona: BorradorZona,
  metodo: 'TRANSFER' | 'CASH',
  descuento: Borrador['descuento']
): number | null {
  const base = leerMonto(zona.CARD);
  if (base == null) return null;
  return descuento[metodo] > 0 ? redondear(base * (1 - descuento[metodo] / 100)) : base;
}

export function preciosDe(zona: BorradorZona, descuento: Borrador['descuento']): PreciosZona {
  const de = (metodo: 'TRANSFER' | 'CASH') => {
    const propio = zona[metodo];
    return propio == null ? precioDelEvento(zona, metodo, descuento) : leerMonto(propio);
  };
  return { CARD: leerMonto(zona.CARD), TRANSFER: de('TRANSFER'), CASH: de('CASH') };
}

export type ErrorZona = { campo: Metodo | 'nombre'; texto: string };

export function errorDeZona(
  zona: BorradorZona,
  descuento: Borrador['descuento'],
  eraGratis: boolean
): ErrorZona | null {
  const p = preciosDe(zona, descuento);
  if (!zona.nombre.trim()) return { campo: 'nombre', texto: 'Escribe el nombre de la zona.' };
  if (p.CARD == null || (p.CARD === 0 && !eraGratis)) {
    return { campo: 'CARD', texto: 'Escribe un precio mayor que $0.' };
  }
  if (p.CARD > 1_000_000) return { campo: 'CARD', texto: 'El precio máximo es $1,000,000.' };
  for (const metodo of ['TRANSFER', 'CASH'] as const) {
    if (zona[metodo] == null) continue;
    const precio = p[metodo];
    if (precio == null || precio === 0)
      return { campo: metodo, texto: 'Escribe un precio mayor que $0.' };
    if (precio > p.CARD) {
      return { campo: metodo, texto: `${NOMBRE_METODO[metodo]} no puede costar más que tarjeta.` };
    }
  }
  return null;
}

export type CambioZona = {
  id: string;
  nombre: string;
  filas: { metodo: Metodo; antes: number | null; despues: number | null }[];
  nombreAntes: string | null;
  aLaVenta: boolean | null;
};

/** Zonas que cambian: precio por forma de pago, nombre o si están a la venta. */
export function cambiosDe(guardado: PreciosGuardados, borrador: Borrador): CambioZona[] {
  const antes = borradorDe(guardado);
  return guardado.zones.flatMap((z) => {
    const a = antes.zonas[z.id]!;
    const b = borrador.zonas[z.id] ?? a;
    const pa = preciosDe(a, antes.descuento);
    const pb = preciosDe(b, borrador.descuento);
    const filas = METODOS.filter((m) => pa[m] !== pb[m]).map((metodo) => ({
      metodo,
      antes: pa[metodo],
      despues: pb[metodo],
    }));
    const nombreAntes = b.nombre.trim() !== a.nombre ? a.nombre : null;
    const aLaVenta = b.aLaVenta !== a.aLaVenta ? b.aLaVenta : null;
    if (!filas.length && nombreAntes == null && aLaVenta == null) return [];
    return [{ id: z.id, nombre: b.nombre.trim(), filas, nombreAntes, aLaVenta }];
  });
}

export type CuerpoPrecios = {
  transferPercentOff?: number | null;
  cashPercentOff?: number | null;
  zones?: {
    offerId: string;
    basePrice: number;
    transferPrice: number | null;
    cashPrice: number | null;
  }[];
};

/** Lo que se manda a guardar; `null` si ningún precio ni regla cambió. */
export function cuerpoDePrecios(
  guardado: PreciosGuardados,
  borrador: Borrador
): CuerpoPrecios | null {
  const cuerpo: CuerpoPrecios = {};
  const { TRANSFER, CASH } = borrador.descuento;
  if (TRANSFER !== (guardado.transferPercentOff ?? 0)) cuerpo.transferPercentOff = TRANSFER || null;
  if (CASH !== (guardado.cashPercentOff ?? 0)) cuerpo.cashPercentOff = CASH || null;
  const zones = guardado.zones.flatMap((z) => {
    const b = borrador.zonas[z.id];
    const basePrice = b ? leerMonto(b.CARD) : null;
    if (!b || basePrice == null) return [];
    // Escribir lo mismo que da el descuento del evento no es un precio propio: así sigue al descuento si cambia.
    const propio = (metodo: 'TRANSFER' | 'CASH', previo: number | null) => {
      const texto = b[metodo];
      const n = texto == null ? null : leerMonto(texto);
      if (n === previo) return previo;
      return n === precioDelEvento(b, metodo, borrador.descuento) ? null : n;
    };
    const transferPrice = propio('TRANSFER', z.transferPrice);
    const cashPrice = propio('CASH', z.cashPrice);
    if (
      basePrice === z.basePrice &&
      transferPrice === z.transferPrice &&
      cashPrice === z.cashPrice
    ) {
      return [];
    }
    return [{ offerId: z.id, basePrice, transferPrice, cashPrice }];
  });
  if (zones.length) cuerpo.zones = zones;
  return Object.keys(cuerpo).length ? cuerpo : null;
}
