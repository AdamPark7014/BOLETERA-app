// El corte de Reportes para Excel, con lo mismo que está en pantalla y sin un solo dato de compradores: lo descarga
// quien ve los reportes pero no puede bajar las órdenes (Finanzas y el gerente de recinto). Módulo puro.

type Fila = { nombre: string; detalle?: string; orders: number; total: number };

export type CorteParaExcel = {
  dias: readonly { fecha: string; ordenes: number; monto: number; neto: number }[];
  secciones: readonly { corte: string; filas: readonly Fila[] }[];
};

export const COLUMNAS_CORTE = [
  'Corte',
  'Concepto',
  'Órdenes',
  'Venta (MXN)',
  'Neto (MXN)',
] as const;

const enPesos = (centavos: number) => (centavos / 100).toFixed(2);

/** Un nombre que empieza con =, +, - o @ correría como fórmula al abrir el archivo en Excel. */
function sinFormula(texto: string): string {
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
}

export function filasDelCorte({ dias, secciones }: CorteParaExcel): (string | number)[][] {
  return [
    ...dias.map((d) => ['Día', d.fecha, d.ordenes, enPesos(d.monto), enPesos(d.neto)]),
    ...secciones.flatMap(({ corte, filas }) =>
      filas.map((f) => [
        corte,
        sinFormula(f.detalle ? `${f.nombre} · ${f.detalle}` : f.nombre),
        f.orders,
        enPesos(f.total),
        '',
      ])
    ),
  ];
}
