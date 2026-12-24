import type { OrderableOffer } from '@/lib/offer-order';

/**
 * Piezas puras de la venta v5: familias de secciones (los chips de la sala), escalones de precio (el tono de cada
 * zona), matiz del evento, resumen de la selección en palabras de ventanilla y «hace N min».
 */

/** Cuántos escalones de tono hay (las clases `.t0`…`.t7` de la hoja de estilos). */
export const ESCALONES = 8;

/** Con más secciones que esto, los chips son familias («Balcón», «Platino»), no secciones sueltas. */
export const FAMILIAS_DESDE = 4;

const ORIENTACION = new Set([
  'derecho',
  'derecha',
  'izquierdo',
  'izquierda',
  'central',
  'centro',
  'inferior',
  'superior',
  'este',
  'oeste',
  'norte',
  'sur',
  'der',
  'izq',
  'lateral',
]);

/**
 * Familia de una sección para los chips: «Balcón Inferior Derecho» → «Balcón», «Platino 101» → «Platino»,
 * «Palcos primeros · Centro» → «Palcos primeros», «VIP» → «VIP». Una sección sin nada que quitar es su propia familia.
 */
export function familiaDe(name: string): string {
  const head = name.split(' · ')[0].trim();
  const words = head.split(/\s+/).filter(Boolean);
  while (words.length > 1) {
    const last = words[words.length - 1]!.toLowerCase();
    if (/^\d+[a-z]?$/.test(last) || ORIENTACION.has(last)) words.pop();
    else break;
  }
  return words.join(' ') || name;
}

export type Oferta = OrderableOffer;

export type Familia = {
  key: string;
  nombre: string;
  ofertas: Oferta[];
  /** Precio más bajo y más alto de sus secciones. */
  min: number;
  max: number;
  /** Lugares libres sumados (null si alguna sección no informa cupo). */
  libres: number | null;
  agotada: boolean;
  /** Escalón de tono (0 = el más caro, el más claro). */
  escalon: number;
};

type Grupo = { key: string; nombre: string; ofertas: Oferta[]; min: number; max: number };

/**
 * Zonas del recinto: con pocas secciones cada una es su zona; con muchas se agrupan por familia. Van de la más cara a
 * la más barata (así se lee un recinto: cerca del escenario, caro; lejos, barato).
 */
function grupos(
  offers: readonly { id: string; name?: string; zone?: string; basePrice: string | number }[]
) {
  const agrupar = offers.length > FAMILIAS_DESDE;
  const mapa = new Map<string, Grupo>();
  for (const o of offers) {
    const nombre = o.name || o.zone || 'General';
    const key = agrupar ? familiaDe(nombre) : o.id;
    const p = Number(o.basePrice) || 0;
    const g = mapa.get(key) ?? {
      key,
      nombre: agrupar ? key : nombre,
      ofertas: [] as Oferta[],
      min: p,
      max: p,
    };
    g.ofertas.push(o as Oferta);
    g.min = Math.min(g.min, p);
    g.max = Math.max(g.max, p);
    mapa.set(key, g);
  }
  return [...mapa.values()].sort((a, b) => b.max - a.max || a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * Escalón de tono de cada oferta: por ZONA, de la más cara (0, la más clara) a la más barata, repartido en `ESCALONES`
 * cubos. Dos zonas con el mismo precio igual se distinguen: cada zona es su tono, como en la maqueta.
 */
export function escalonesPorOferta(
  offers: readonly { id: string; name?: string; zone?: string; basePrice: string | number }[]
): Map<string, number> {
  const lista = grupos(offers);
  const out = new Map<string, number>();
  lista.forEach((g, i) => {
    const esc = lista.length > 1 ? Math.round((i / (lista.length - 1)) * (ESCALONES - 1)) : 3;
    for (const o of g.ofertas) out.set(o.id, esc);
  });
  return out;
}

/** Chips de la sala. */
export function armarFamilias(offers: readonly Oferta[]): Familia[] {
  const tonos = escalonesPorOferta(offers);
  return grupos(offers).map((g) => {
    const conCupo = g.ofertas.every((o) => o.remainingQuantity != null);
    return {
      key: g.key,
      nombre: g.nombre,
      ofertas: g.ofertas,
      min: g.min,
      max: g.max,
      libres: conCupo ? g.ofertas.reduce((a, o) => a + (o.remainingQuantity ?? 0), 0) : null,
      agotada: g.ofertas.every((o) => o.remainingQuantity === 0 || o.isAvailable === false),
      escalon: tonos.get(g.ofertas[0]!.id) ?? 3,
    };
  });
}

/** Matiz estable (0–359) a partir de un texto, en la gama fría para que el champaña de lo elegido siempre resalte. */
export function matizDeTexto(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 196 + (Math.abs(h) % 76); // 196–271: del turquesa al violeta, pasando por el azul de la maqueta (212)
}

/** Matiz del evento: el del arte si llegó (`artwork.eventHue`), si no uno estable por evento. */
export function matizDelEvento(event: {
  id: string;
  artwork?: { eventHue?: number | null } | null;
}): number {
  const h = event.artwork?.eventHue;
  return typeof h === 'number' && Number.isFinite(h) ? Math.round(h) % 360 : matizDeTexto(event.id);
}

export type AsientoRef = { id: string; label?: string; row?: string };

/** «Fila A · 18» para el renglón de un asiento en «Esta venta». */
export function textoAsiento(a: AsientoRef): string {
  const label = (a.label ?? '').trim();
  const m = /^(.*?)[-\s]?(\d+[A-Za-z]?)$/.exec(label);
  const fila = (a.row ?? m?.[1] ?? '').toString().trim();
  const num = m?.[2] ?? label;
  return fila ? `Fila ${fila} · ${num}` : `Asiento ${num || '—'}`;
}

/**
 * «F · 11–12» (globo del plano) y «Fila F · asientos 11 y 12» (barra de selección) a partir de los asientos elegidos.
 * La etiqueta del asiento es «F-11» (fila y número); si trae otra forma se usa tal cual.
 */
export function resumirSeleccion(asientos: readonly AsientoRef[]): {
  globo: string;
  filas: string;
  cuenta: number;
  /** Con una sola fila: «Fila F · asientos» y «11 y 12» por separado, para destacar los números. */
  prefijo?: string;
  numeros?: string;
} {
  if (!asientos.length) return { globo: '', filas: '', cuenta: 0 };
  const porFila = new Map<string, string[]>();
  for (const a of asientos) {
    const label = (a.label ?? '').trim();
    const m = /^(.*?)[-\s]?(\d+[A-Za-z]?)$/.exec(label);
    const fila = (a.row ?? m?.[1] ?? '').toString().trim();
    const num = m?.[2] ?? label;
    const lista = porFila.get(fila) ?? [];
    lista.push(num);
    porFila.set(fila, lista);
  }
  const orden = (a: string, b: string) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    return Number.isNaN(na) || Number.isNaN(nb) ? a.localeCompare(b) : na - nb;
  };
  const trozos: string[] = [];
  const globos: string[] = [];
  for (const [fila, nums] of porFila) {
    nums.sort(orden);
    const unir = (xs: string[]) =>
      xs.length === 1
        ? xs[0]!
        : xs.length === 2
          ? `${xs[0]} y ${xs[1]}`
          : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
    const rango =
      nums.length === 1
        ? nums[0]!
        : nums.every((n, i) => i === 0 || parseInt(n, 10) === parseInt(nums[i - 1]!, 10) + 1)
          ? `${nums[0]}–${nums[nums.length - 1]}`
          : nums.join(', ');
    globos.push(fila ? `${fila} · ${rango}` : rango);
    trozos.push(
      fila
        ? `Fila ${fila} · ${nums.length === 1 ? 'asiento' : 'asientos'} ${unir(nums)}`
        : `${nums.length === 1 ? 'Asiento' : 'Asientos'} ${unir(nums)}`
    );
  }
  const unica = porFila.size === 1 ? [...porFila.entries()][0]! : null;
  const unir = (xs: string[]) =>
    xs.length === 1
      ? xs[0]!
      : xs.length === 2
        ? `${xs[0]} y ${xs[1]}`
        : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
  return {
    globo: globos.length > 2 ? `${asientos.length} asientos` : globos.join(' · '),
    filas: trozos.length > 2 ? `${trozos.length} filas` : trozos.join(' · '),
    cuenta: asientos.length,
    ...(unica
      ? {
          prefijo: `${unica[0] ? `Fila ${unica[0]} · ` : ''}${unica[1].length === 1 ? 'asiento' : 'asientos'}`,
          numeros: unir(unica[1]),
        }
      : {}),
  };
}

/** «hace 4 min», «hace 2 h», «ayer» (para las últimas ventas del turno). */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.round((ahora - t) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

/**
 * Una cifra de ocho dígitos no se corta ni se achica a ojo: según su largo y lo que cabe (`base` caracteres al
 * tamaño normal) devuelve un nivel que el CSS convierte en un tamaño menor.
 */
export function ajusteCifra(texto: string, base: number): 'l' | 'xl' | 'xxl' | undefined {
  const n = texto.length;
  if (n <= base) return undefined;
  if (n <= base * 1.15) return 'l';
  if (n <= base * 1.35) return 'xl';
  return 'xxl';
}
