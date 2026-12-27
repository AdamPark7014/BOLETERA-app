/** Un movimiento de la bitácora, ya con sus palabras. */
export type Movimiento = {
  id: string;
  /** ISO. */
  cuando: string;
  /** Día de México, `aaaa-mm-dd`. */
  dia: string;
  accion: string;
  alerta: boolean;
  quien: string;
  sobre: string;
};

export type Grupo = {
  clave: string;
  accion: string;
  alerta: boolean;
  quien: string;
  /** Sobre qué, sin repetir. */
  sobre: string[];
  movimientos: Movimiento[];
};

/**
 * Los movimientos del mismo día, acción y persona van en un renglón, aunque otros se les hayan cruzado: cien avisos
 * automáticos no tapan el cambio que hizo una persona. Las alertas nunca se juntan. Entran del más nuevo al más viejo.
 */
export function agruparPorDia(
  movimientos: readonly Movimiento[]
): { dia: string; grupos: Grupo[] }[] {
  const dias = new Map<string, Map<string, Grupo>>();
  for (const m of movimientos) {
    const grupos = dias.get(m.dia) ?? new Map<string, Grupo>();
    dias.set(m.dia, grupos);
    const clave = m.alerta ? m.id : `${m.accion}|${m.quien}`;
    const grupo = grupos.get(clave) ?? {
      clave: `${m.dia}|${clave}`,
      accion: m.accion,
      alerta: m.alerta,
      quien: m.quien,
      sobre: [],
      movimientos: [],
    };
    grupo.movimientos.push(m);
    if (m.sobre && !grupo.sobre.includes(m.sobre)) grupo.sobre.push(m.sobre);
    grupos.set(clave, grupo);
  }
  return [...dias].map(([dia, grupos]) => ({ dia, grupos: [...grupos.values()] }));
}
