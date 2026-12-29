// Líneas del resumen de compra (Elegir lugares y Pago) a partir de la cotización del API. Sin imports: la cifra que
// llega es la que se muestra, aquí solo se decide qué renglones hay y en qué orden. No se recalcula ningún importe.

/** Lo que `POST /pricing/calculate-cart` devuelve y esta pantalla usa (todo llega como texto). */
export type CotizacionLite = {
  subtotal?: string | number | null;
  fees?: string | number | null;
  taxes?: string | number | null;
  discount?: string | number | null;
};

export type LineaCotizacion = {
  clave: 'base' | 'cargo' | 'iva' | 'desc';
  texto: string;
  valor: number;
  /**
   * El renglón es informativo: su importe YA está dentro del precio de arriba (el API manda `subtotal` neto de
   * descuento), así que no se pinta con «−» ni se suma otra vez; los renglones visibles suman el total.
   */
  informativa: boolean;
};

function monto(valor: string | number | null | undefined): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Renglones del resumen: el precio base siempre, el cargo por servicio y el IVA solo si el API los trae (> 0) y el
 * descuento solo si hay (informativo: ya va dentro del precio base). Sin cotización no hay renglones (la pantalla muestra «Calculando…», no ceros inventados).
 */
export function lineasDeCotizacion(
  cotizacion: CotizacionLite | null | undefined,
  textoBase: string,
  textoDescuento = 'Descuento incluido'
): LineaCotizacion[] {
  if (!cotizacion) return [];
  const lineas: LineaCotizacion[] = [
    { clave: 'base', texto: textoBase, valor: monto(cotizacion.subtotal), informativa: false },
  ];
  const cargo = monto(cotizacion.fees);
  if (cargo > 0)
    lineas.push({ clave: 'cargo', texto: 'Cargo por servicio', valor: cargo, informativa: false });
  const iva = monto(cotizacion.taxes);
  // Cuando el IVA es solo el del cargo se dice: suelto parecía el de toda la compra, mal calculado.
  const soloDelCargo = cargo > 0 && Math.abs(iva - cargo * 0.16) < 0.015;
  if (iva > 0)
    lineas.push({
      clave: 'iva',
      texto: soloDelCargo ? 'IVA del cargo' : 'IVA',
      valor: iva,
      informativa: false,
    });
  const descuento = monto(cotizacion.discount);
  if (descuento > 0)
    lineas.push({ clave: 'desc', texto: textoDescuento, valor: descuento, informativa: true });
  return lineas;
}

/**
 * Lo que sale cada boleto ya con cargos e IVA, para que cuadre con el «c/u» del plano. `null` si no todos cuestan lo
 * mismo (varias zonas o tipos de comprador), si hay descuento, si es uno solo o si el total no se parte exacto.
 */
export function precioPorBoleto(
  total: number,
  boletos: number,
  { parejos, descuento }: { parejos: boolean; descuento: string | number | null | undefined }
): number | null {
  if (!parejos || boletos < 2 || monto(descuento) > 0) return null;
  const centavos = Math.round(total * 100);
  return centavos > 0 && centavos % boletos === 0 ? centavos / boletos / 100 : null;
}

/** «Ana López Pérez» → «AL». Vacío si no hay nombre. */
export function inicialesDe(nombre: string): string {
  return nombre
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte.charAt(0).toLocaleUpperCase('es-MX'))
    .join('');
}
