import type { EgressReport, EgressReportSummaryRow } from '@boletera/venue-engine';
import { CSV_BOM, csvCell } from '../../common/csv';

/**
 * CSV de egresos del recinto para Excel en México (20-12-2026): BOM UTF-8, encabezados y nombres en español,
 * hora de México, números sin símbolo y celdas sin posibilidad de ejecutarse como fórmula (`common/csv.ts`).
 * Los genera el API; el generador en inglés de `@boletera/venue-engine` sigue siendo el del editor del navegador.
 */

const STATUS_NAMES: Record<string, string> = {
  ok: 'Bien',
  warn: 'Atención',
  critical: 'Crítico',
  'no-network': 'Sin pasillos',
  empty: 'Sin secciones',
};

const KIND_NAMES: Record<string, string> = {
  aisle: 'Pasillo',
  stair: 'Escalera',
  link: 'Conexión',
  access: 'Acceso',
  exit: 'Salida',
};

const yesNo = (value: boolean) => (value ? 'Sí' : 'No');

/** Número a `digits` decimales como número (no texto); vacío si no hay dato. */
function num(value: number | null | undefined, digits = 2): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

/** Razón 0–1 a porcentaje. */
const percent = (ratio: number | null | undefined) => num(ratio == null ? null : ratio * 100, 1);

const line = (cells: unknown[]) => cells.map(csvCell).join(',');

function file(blocks: string[][]): string {
  return `${CSV_BOM}${blocks.map((b) => b.join('\r\n')).join('\r\n\r\n')}\r\n`;
}

/** Resumen de salud de egresos de todos los recintos de la organización. */
export function egressOverviewCsv(
  rows: Array<EgressReportSummaryRow & { venueId: string }>
): string {
  return file([
    [
      line([
        'ID del recinto',
        'Recinto',
        'Estado',
        'Motivo',
        'Con pasillos',
        'Secciones',
        'Secciones sin acceso',
        'Butacas con ruta',
        'Butacas sin ruta',
        'Vaciado (min)',
        'Ruta más larga',
        'Uso del cuello de botella (%)',
        'Tipo de cuello de botella',
      ]),
      ...rows.map((r) =>
        line([
          r.venueId,
          r.venueName,
          STATUS_NAMES[r.status] ?? r.status,
          r.statusReason,
          yesNo(r.hasNetwork),
          r.sections,
          r.unreachable,
          r.seatsWithPath,
          r.seatsWithoutPath,
          num(r.clearanceMinutes),
          num(r.maxPathLength, 1),
          percent(r.topBottleneckUtilization),
          r.topBottleneckKind ? (KIND_NAMES[r.topBottleneckKind] ?? r.topBottleneckKind) : '',
        ])
      ),
    ],
  ]);
}

/** Reporte de egresos de un recinto: resumen, política, secciones y cuellos de botella, en bloques. */
export function egressReportCsv(report: EgressReport): string {
  const { summary, policy, analysis } = report;
  const sections = analysis.egress.sections;
  const bottlenecks = analysis.egress.bottlenecks;
  return file([
    [
      line(['Concepto', 'Valor']),
      line(['Generado (hora de México)', new Date(report.generatedAt)]),
      line(['Recinto', report.venueName]),
      line(['Con pasillos', yesNo(summary.hasNetwork)]),
      line(['Secciones', summary.sections]),
      line(['Secciones sin acceso', summary.unreachable]),
      line(['Butacas con ruta', summary.seatsWithPath]),
      line(['Butacas sin ruta', summary.seatsWithoutPath]),
      line(['Ruta más larga', num(summary.maxPathLength, 1)]),
      line(['Ruta promedio', num(summary.avgPathLength, 1)]),
      line(['Vaciado (min)', num(summary.clearanceMinutes)]),
      line(['Caminata máxima (min)', num(summary.maxWalkMinutes)]),
      line(['Origen del análisis', summary.seedMode]),
      line(['Salidas', summary.exitCount]),
    ],
    [
      line(['Política', 'Valor']),
      line(['Ruta larga a partir de', policy.longPathUnits]),
      line(['Vaciado lento a partir de (min)', policy.slowClearanceMinutes]),
      line(['Uso crítico del cuello de botella (%)', percent(policy.bottleneckUtilization)]),
      line(['Carga crítica de butacas', policy.bottleneckSeatLoad]),
    ],
    [
      line([
        'Sección (id)',
        'Sección',
        'Butacas',
        'Ruta',
        'Caminata (min)',
        'Fila (min)',
        'Vaciado (min)',
        'Con acceso',
      ]),
      ...sections.map((s) =>
        line([
          s.sectionId,
          s.sectionName ?? '',
          s.seatCount,
          num(s.pathLength, 1),
          num(s.walkMinutes),
          num(s.queueMinutes),
          num(s.clearanceMinutes),
          yesNo(!analysis.unreachableSections.includes(s.sectionId)),
        ])
      ),
    ],
    [
      line([
        'Conexión (id)',
        'Tipo',
        'Ancho',
        'Capacidad',
        'Carga de butacas',
        'Secciones',
        'Uso (%)',
        'Flujo por minuto',
        'Vaciado (min)',
        'Sobrecapacidad',
      ]),
      ...bottlenecks.map((b) =>
        line([
          b.edgeId,
          KIND_NAMES[b.kind] ?? b.kind,
          b.width,
          b.capacity,
          b.seatLoad,
          b.sectionCount,
          percent(b.utilization),
          num(b.flowPerMinute),
          num(b.clearanceMinutes),
          yesNo(b.overCapacity),
        ])
      ),
    ],
  ]);
}
