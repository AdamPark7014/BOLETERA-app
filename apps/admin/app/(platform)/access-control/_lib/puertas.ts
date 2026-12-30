/** Lo que se edita en «Puertas» y las reglas que se revisan antes de guardar (el servidor las vuelve a revisar). */
export type ZonaVendida = { zone: string; name: string };

export type PuertasGuardadas = {
  reentryAllowed: boolean;
  maxReentries: number;
  zones: ZonaVendida[];
  gates: { id: string; name: string; label?: string; allowedZones: string[] }[];
};

/** `clave` identifica el renglón en pantalla: una puerta nueva todavía no tiene `id`. */
export type PuertaEditada = { clave: string; id: string | null; nombre: string; zonas: string[] };

export type Borrador = { reingreso: boolean; veces: number; puertas: PuertaEditada[] };

export const MAX_REINGRESOS = 20;

const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function borradorDe(g: PuertasGuardadas): Borrador {
  return {
    reingreso: g.reentryAllowed,
    veces: Math.max(1, g.maxReentries),
    puertas: g.gates.map((p) => ({
      clave: p.id,
      id: p.id,
      nombre: p.name,
      zonas: g.zones.filter((z) => p.allowedZones.some((a) => igual(a, z.zone))).map((z) => z.zone),
    })),
  };
}

export function paraGuardar(b: Borrador) {
  return {
    reentryAllowed: b.reingreso,
    maxReentries: b.reingreso ? b.veces : 0,
    gates: b.puertas.map((p) => ({ id: p.id, name: p.nombre.trim(), allowedZones: p.zonas })),
  };
}

export function hayCambios(a: Borrador, b: Borrador): boolean {
  return JSON.stringify(paraGuardar(a)) !== JSON.stringify(paraGuardar(b));
}

/** Lo primero que falta por arreglar, dicho en una frase; `null` si ya se puede guardar. */
export function queFalta(b: Borrador, zonas: readonly ZonaVendida[]): string | null {
  if (b.puertas.some((p) => !p.nombre.trim())) return 'Ponle nombre a cada puerta.';
  const repetida = b.puertas.find((p, i) =>
    b.puertas.some((o, j) => j < i && igual(o.nombre, p.nombre))
  );
  if (repetida) return `Hay dos puertas que se llaman «${repetida.nombre.trim()}».`;
  if (b.puertas.length) {
    // Una puerta sin zonas marcadas recibe a todos.
    const fuera = zonas.filter(
      (z) => !b.puertas.some((p) => !p.zonas.length || p.zonas.includes(z.zone))
    );
    if (fuera.length) {
      return `Ninguna puerta recibe a ${fuera.map((z) => `«${z.name}»`).join(', ')}.`;
    }
  }
  if (b.reingreso && !(b.veces >= 1 && b.veces <= MAX_REINGRESOS)) {
    return `Los reingresos van de 1 a ${MAX_REINGRESOS}.`;
  }
  return null;
}

/** «Puerta 1», «Puerta 2»…: el primer número libre. */
export function nombreLibre(puertas: readonly PuertaEditada[]): string {
  for (let n = 1; ; n += 1) {
    const nombre = `Puerta ${n}`;
    if (!puertas.some((p) => igual(p.nombre, nombre))) return nombre;
  }
}
