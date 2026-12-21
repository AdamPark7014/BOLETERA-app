import type { EgressReport, EgressReportSummaryRow } from '@boletera/venue-engine';
import { egressOverviewCsv, egressReportCsv } from './egress-csv';

/** Los CSV de egresos abren bien en Excel en México: BOM, encabezados en español y celdas sin fórmulas (20-12-2026). */
describe('CSV de egresos del recinto', () => {
  const rows: Array<EgressReportSummaryRow & { venueId: string }> = [
    {
      venueId: 'v1',
      venueName: 'Arena Norte',
      hasNetwork: true,
      sections: 12,
      unreachable: 0,
      seatsWithPath: 4000,
      seatsWithoutPath: 0,
      clearanceMinutes: 11.456,
      maxPathLength: 312.04,
      avgPathLength: 200,
      topBottleneckUtilization: 0.91,
      topBottleneckKind: 'stair',
      status: 'warn',
      statusReason: 'Utilización 91%',
    },
    {
      venueId: 'v2',
      venueName: '=Teatro, "Centro"',
      hasNetwork: false,
      sections: 0,
      unreachable: 0,
      seatsWithPath: 0,
      seatsWithoutPath: 0,
      clearanceMinutes: null,
      maxPathLength: null,
      avgPathLength: null,
      topBottleneckUtilization: null,
      topBottleneckKind: null,
      status: 'empty',
      statusReason: 'Sin secciones',
    },
  ];

  it('resumen de la organización: BOM, encabezados en español y estados con su nombre', () => {
    const csv = egressOverviewCsv(rows);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [header, a, b] = csv.slice(1).split('\r\n');
    expect(header).toBe(
      'ID del recinto,Recinto,Estado,Motivo,Con pasillos,Secciones,Secciones sin acceso,Butacas con ruta,Butacas sin ruta,Vaciado (min),Ruta más larga,Uso del cuello de botella (%),Tipo de cuello de botella'
    );
    expect(a).toBe('v1,Arena Norte,Atención,Utilización 91%,Sí,12,0,4000,0,11.46,312,91,Escalera');
    // El nombre del recinto lo escribe un usuario: no puede ejecutarse como fórmula.
    expect(b).toBe(`v2,"'=Teatro, ""Centro""",Sin secciones,Sin secciones,No,0,0,0,0,,,,`);
  });

  it('nada del resumen depende de los encabezados en inglés', () => {
    expect(egressOverviewCsv(rows)).not.toMatch(/venueId|venueName|statusReason|hasNetwork/);
  });

  const report = {
    generatedAt: '2026-12-21T02:30:15.000Z',
    venueName: 'Arena Norte',
    policy: {
      longPathUnits: 900,
      slowClearanceMinutes: 15,
      bottleneckUtilization: 0.85,
      bottleneckSeatLoad: 120,
    },
    summary: {
      hasNetwork: true,
      sections: 2,
      unreachable: 1,
      seatsWithPath: 150,
      seatsWithoutPath: 50,
      maxPathLength: 312.04,
      avgPathLength: 200,
      clearanceMinutes: 11.456,
      maxWalkMinutes: 4.5,
      seedMode: 'exits',
      exitCount: 3,
    },
    analysis: {
      unreachableSections: ['s2'],
      egress: {
        sections: [
          {
            sectionId: 's1',
            sectionName: 'Platea, alta',
            seatCount: 150,
            pathLength: 120.5,
            walkMinutes: 2,
            queueMinutes: 1.5,
            clearanceMinutes: 3.5,
          },
          {
            sectionId: 's2',
            sectionName: undefined,
            seatCount: 50,
            pathLength: null,
            walkMinutes: null,
            queueMinutes: null,
            clearanceMinutes: null,
          },
        ],
        bottlenecks: [
          {
            edgeId: 'e1',
            kind: 'exit',
            width: 4,
            capacity: 80,
            seatLoad: 150,
            sectionCount: 1,
            utilization: 1.2,
            flowPerMinute: 40.25,
            clearanceMinutes: 3.75,
            overCapacity: true,
          },
        ],
      },
    },
  } as unknown as EgressReport;

  it('reporte del recinto: bloques con encabezados en español y hora de México', () => {
    const csv = egressReportCsv(report);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toContain('Concepto,Valor');
    expect(lines).toContain('Generado (hora de México),2026-12-20 20:30:15');
    expect(lines).toContain('Recinto,Arena Norte');
    expect(lines).toContain('Con pasillos,Sí');
    expect(lines).toContain('Secciones sin acceso,1');
    expect(lines).toContain('Vaciado (min),11.46');
    expect(lines).toContain(
      'Sección (id),Sección,Butacas,Ruta,Caminata (min),Fila (min),Vaciado (min),Con acceso'
    );
    expect(lines).toContain('s1,"Platea, alta",150,120.5,2,1.5,3.5,Sí');
    expect(lines).toContain('s2,,50,,,,,No');
    expect(lines).toContain(
      'Conexión (id),Tipo,Ancho,Capacidad,Carga de butacas,Secciones,Uso (%),Flujo por minuto,Vaciado (min),Sobrecapacidad'
    );
    expect(lines).toContain('e1,Salida,4,80,150,1,120,40.25,3.75,Sí');
    expect(csv).not.toMatch(/generatedAt|venueName|seatsWithPath|overCapacity/);
  });
});
