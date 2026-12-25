// Caché de segundos en el servidor web para las lecturas públicas de la portada y la ficha: en un arranque de venta
// cien visitas piden lo mismo una vez, no cien. Los errores no se guardan y el tamaño tiene tope. Esta caché no se
// entera de que cambió un precio, así que nada dura más de `maximoMs`, pida lo que pida quien la usa.

type Entrada = { hasta: number; valor: Promise<unknown> };

export function crearCacheCorta(tope = 200, maximoMs = Infinity) {
  const mapa = new Map<string, Entrada>();
  return function conCache<T>(
    clave: string,
    duraMs: number,
    pedir: () => Promise<T>,
    ahora = Date.now()
  ): Promise<T> {
    const antes = mapa.get(clave);
    if (antes && antes.hasta > ahora) return antes.valor as Promise<T>;
    const valor = pedir();
    mapa.delete(clave);
    mapa.set(clave, { hasta: ahora + Math.min(duraMs, maximoMs), valor });
    while (mapa.size > tope) mapa.delete(mapa.keys().next().value!);
    valor.catch(() => {
      if (mapa.get(clave)?.valor === valor) mapa.delete(clave);
    });
    return valor;
  };
}

/** Precios y lugares de la tienda: a lo más unos segundos de atraso. */
export const conCache = crearCacheCorta(200, 3_000);
