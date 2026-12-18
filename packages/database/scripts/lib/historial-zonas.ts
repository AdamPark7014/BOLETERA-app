/**
 * Zonas de un evento del historial (Palco4) unificadas por zona física.
 *
 * Un evento del historial puede juntar varias ventas del mismo show: la función, la venta de suites, una
 * experiencia o una segunda venta. El origen las nombra «Suites · AZUL», «Venta 2 · LUNETA»… pero son las
 * mismas butacas. Antes se sumaban todas como cupo (y las zonas que nunca se pusieron a la venta también),
 * así que un auditorio de 2,900 lugares salía con 5,800 y la lista decía «48 de 5 mil». Aquí:
 * - cada zona física aparece una vez, con lo vendido, apartado e importe de todas sus ventas;
 * - su cupo es el mayor que tuvo en cualquier venta (nunca menor que lo vendido);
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
};

export type ZonaUnificada = ZonaHistorial & { enVenta: boolean; ventas: string[] };

/** «Suites · AZUL» → «AZUL». Solo quita el nombre de la venta; «PALCO (2)» se queda como está. */
export function zonaFisica(nombre: string): string {
  const i = nombre.indexOf(' · ');
  return (i >= 0 ? nombre.slice(i + 3) : nombre).trim();
}

export function unificaZonas(zonas: ZonaHistorial[]): { zonas: ZonaUnificada[]; cupo: number } {
  const porZona = new Map<string, ZonaUnificada>();
  for (const z of zonas) {
    const nombre = zonaFisica(z.zona);
    const previa = porZona.get(nombre);
    const enVenta = z.precio > 0 || z.vendidos > 0 || z.reservados > 0;
    if (!previa) {
      porZona.set(nombre, { ...z, zona: nombre, enVenta, ventas: [z.zona] });
      continue;
    }
    previa.aforo = Math.max(previa.aforo, z.aforo);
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
  for (const z of lista) z.aforo = Math.max(z.aforo, z.vendidos + z.reservados);
  const vendibles = lista.filter((z) => z.enVenta);
  const cuenta = vendibles.length ? vendibles : lista;
  return { zonas: cuenta, cupo: cuenta.reduce((n, z) => n + z.aforo, 0) };
}
