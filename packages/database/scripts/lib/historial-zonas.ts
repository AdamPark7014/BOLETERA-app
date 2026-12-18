/**
 * Zonas de un evento del historial (Palco4) unificadas por zona física.
 *
 * Un evento del historial puede juntar varias ventas del mismo show: la función, la venta de suites, una
 * experiencia o una segunda venta. El origen las nombra «Suites · AZUL», «Venta 2 · LUNETA»… pero son las
 * mismas butacas. Antes se sumaban todas como cupo (y las zonas que nunca se pusieron a la venta también),
 * así que un auditorio de 2,900 lugares salía con 5,800 y la lista decía «48 de 5 mil». Aquí:
 * - cada zona física aparece una vez, con lo vendido, apartado e importe de todas sus ventas;
 * - su cupo es el mayor que tuvo en cualquier venta, sin las butacas que el origen dejó bloqueadas (cortesías,
 *   producción, cámaras), y nunca menor que lo vendido;
 * - el cupo del evento solo cuenta las zonas que sí se vendieron (precio, ventas o apartados). Si ninguna se
 *   vendió, cuenta todas, para no dejar el evento en cero.
 */
export type ZonaHistorial = {
  zona: string;
  aforo: number;
  vendidos: number;
  reservados: number;
  importe: number;
  precio: number;
  cargo: number;
  /** Butacas que el origen tuvo bloqueadas en esa venta (informe «Detalle de venta por evento sesión»). */
  bloqueados?: number;
};

export type ZonaUnificada = ZonaHistorial & { enVenta: boolean; ventas: string[] };

/** «Suites · AZUL» → «AZUL». Solo quita el nombre de la venta; «PALCO (2)» se queda como está. */
export function zonaFisica(nombre: string): string {
  const i = nombre.indexOf(' · ');
  return (i >= 0 ? nombre.slice(i + 3) : nombre).trim();
}

export function unificaZonas(zonas: ZonaHistorial[]): { zonas: ZonaUnificada[]; cupo: number } {
  const porZona = new Map<string, ZonaUnificada>();
  // Cupo de cada zona contando solo las ventas donde sí se ofreció; si en ninguna, el mayor de todas.
  const cupoVenta = new Map<string, number>();
  const cupoTodo = new Map<string, number>();
  for (const z of zonas) {
    const nombre = zonaFisica(z.zona);
    const previa = porZona.get(nombre);
    const enVenta = z.precio > 0 || z.vendidos > 0 || z.reservados > 0;
    const ofrecido = Math.max(0, z.aforo - (z.bloqueados ?? 0));
    cupoTodo.set(nombre, Math.max(cupoTodo.get(nombre) ?? 0, ofrecido));
    if (enVenta) cupoVenta.set(nombre, Math.max(cupoVenta.get(nombre) ?? 0, ofrecido));
    if (!previa) {
      porZona.set(nombre, { ...z, zona: nombre, aforo: ofrecido, enVenta, ventas: [z.zona] });
      continue;
    }
    previa.vendidos += z.vendidos;
    previa.reservados += z.reservados;
    previa.importe = Math.round((previa.importe + z.importe) * 100) / 100;
    // El precio que se muestra es el de la venta principal; si esa no tenía, el de la que sí.
    if (!(previa.precio > 0) && z.precio > 0) {
      previa.precio = z.precio;
      previa.cargo = z.cargo;
    }
    previa.enVenta ||= enVenta;
    previa.ventas.push(z.zona);
  }
  const lista = [...porZona.values()];
  for (const z of lista) {
    const cupo = cupoVenta.get(z.zona) ?? cupoTodo.get(z.zona) ?? 0;
    z.aforo = Math.max(cupo, z.vendidos + z.reservados);
  }
  const vendibles = lista.filter((z) => z.enVenta);
  const cuenta = vendibles.length ? vendibles : lista;
  return { zonas: cuenta, cupo: cuenta.reduce((n, z) => n + z.aforo, 0) };
}

/** Cupo «abierto»: Palco4 lo tenía como tope genérico (10,000, 50,000, 99,999…) y no como el tamaño del lugar. */
export const CUPO_ABIERTO_MINIMO = 10_000;

/**
 * Marcas que el panel lee en `metadata` (fuera de `historial`, que la lista no recibe):
 * - `soloSuites`: Black Ticket vendió solo las suites; la función la vendió otra boletera.
 * - `cupoAbierto`: el cupo es un tope genérico (10,000 o más con menos del 10 % vendido); se muestra solo lo vendido.
 */
export function marcasHistorial(tipo: string, cupo: number, vendidos: number) {
  return {
    soloSuites: tipo === 'suites',
    cupoAbierto: cupo >= CUPO_ABIERTO_MINIMO && vendidos < cupo * 0.1,
  };
}

/** Zonas unificadas tal como las guarda `metadata.historial.zonasEvento` (las lee el detalle del panel). */
export function zonasEvento(zonas: ZonaUnificada[]) {
  return zonas.map((z) => ({
    zona: z.zona,
    aforo: z.aforo,
    vendidos: z.vendidos,
    precio: z.precio,
    importe: z.importe,
  }));
}
