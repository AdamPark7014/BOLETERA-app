// Revisión del plano para la barra de la página: agrupa los avisos del editor en cinco chequeos que un promotor entiende.
// Sin React ni alias de ruta: se prueba con `node --test`.

export type AvisoPlano = { severity: 'error' | 'warning'; code?: string; message: string };

export type EstadoChequeo = 'listo' | 'aviso' | 'error';

export type Chequeo = {
  id: string;
  etiqueta: string;
  estado: EstadoChequeo;
  /** Texto del primer aviso del grupo (lo que hay que corregir). */
  detalle: string | null;
  /** Cuántos hallazgos de la gravedad que manda en el grupo (errores si hay errores; si no, avisos). */
  cantidad: number;
};

const GRUPOS: { id: string; etiqueta: string; codigos: readonly string[] }[] = [
  {
    id: 'butacas',
    etiqueta: 'Butacas con fila y número',
    codigos: [
      'missing_row_label',
      'duplicate_seat_label',
      'duplicate_seat_id',
      'row_numbering_gap',
    ],
  },
  {
    id: 'secciones',
    etiqueta: 'Secciones con nombre y aforo',
    codigos: ['empty_section', 'duplicate_section', 'capacity_mismatch'],
  },
  {
    id: 'accesibles',
    etiqueta: 'Butacas accesibles',
    codigos: ['accessible_shortfall', 'accessible_no_companion', 'accessible_orphan_companion'],
  },
  {
    id: 'posiciones',
    etiqueta: 'Posición de las butacas',
    codigos: ['overlap', 'outside_shape', 'missing_position'],
  },
  {
    id: 'salidas',
    etiqueta: 'Salidas y recorridos',
    codigos: [
      'unreachable_section',
      'long_egress',
      'egress_bottleneck',
      'slow_clearance',
      'no_exits',
    ],
  },
];

/** Los avisos que no traen código de geometría (por ejemplo «la zona X no tiene plazas accesibles») van por su texto. */
function grupoDe(aviso: AvisoPlano): string | null {
  if (aviso.code) {
    const g = GRUPOS.find((x) => x.codigos.includes(aviso.code!));
    if (g) return g.id;
  }
  if (/accesible|silla de ruedas|acompañante/i.test(aviso.message)) return 'accesibles';
  return null;
}

export function chequeosDelPlano(avisos: readonly AvisoPlano[]): {
  chequeos: Chequeo[];
  /** Avisos que no encajan en ningún chequeo (se listan aparte para no perderlos). */
  otros: AvisoPlano[];
} {
  const porGrupo = new Map<string, AvisoPlano[]>();
  const otros: AvisoPlano[] = [];
  for (const a of avisos) {
    const g = grupoDe(a);
    if (!g) {
      otros.push(a);
      continue;
    }
    porGrupo.set(g, [...(porGrupo.get(g) ?? []), a]);
  }
  const chequeos = GRUPOS.map((g): Chequeo => {
    const lista = porGrupo.get(g.id) ?? [];
    const peor = lista.find((a) => a.severity === 'error') ?? lista[0];
    return {
      id: g.id,
      etiqueta: g.etiqueta,
      estado: !peor ? 'listo' : peor.severity === 'error' ? 'error' : 'aviso',
      detalle: peor?.message ?? null,
      cantidad: peor ? lista.filter((a) => a.severity === peor.severity).length : 0,
    };
  });
  return { chequeos, otros };
}

/** Texto de la píldora de la barra: «1 aviso», «2 errores» o «Sin avisos». */
export function textoDePildora(errores: number, avisos: number): string {
  if (errores > 0) return `${errores} ${errores === 1 ? 'error' : 'errores'}`;
  if (avisos > 0) return `${avisos} ${avisos === 1 ? 'aviso' : 'avisos'}`;
  return 'Sin avisos';
}
