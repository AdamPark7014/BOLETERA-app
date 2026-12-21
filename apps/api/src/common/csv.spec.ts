import {
  CSV_EXPORT_BATCH,
  csvTruncationNotice,
  readInBatches,
  CSV_BOM,
  csvCell,
  formatMexicoDateTime,
  toCsv,
} from './csv';

describe('CSV para Excel en México', () => {
  it('abre con BOM UTF-8 y separa filas con CRLF', () => {
    const csv = toCsv(['Orden', 'Total'], [['A-1', 10.5]]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toBe(`${CSV_BOM}Orden,Total\r\nA-1,10.5\r\n`);
  });

  it('con comas, comillas o saltos de línea cita la celda', () => {
    expect(csvCell('Rock, "en vivo"')).toBe('"Rock, ""en vivo"""');
    expect(csvCell('línea 1\nlínea 2')).toBe('"línea 1\nlínea 2"');
  });

  it('neutraliza las celdas de texto que empiezan con = + - @ (Excel las ejecutaría como fórmula)', () => {
    expect(csvCell('=HIPERVINCULO("http://x")')).toBe(`"'=HIPERVINCULO(""http://x"")"`);
    expect(csvCell('+52 222 000 0000')).toBe("'+52 222 000 0000");
    expect(csvCell('-1+1')).toBe("'-1+1");
    expect(csvCell('@SUMA(A1)')).toBe("'@SUMA(A1)");
    expect(csvCell('\tpestaña')).toBe("'\tpestaña");
    expect(csvCell('Ana =hola')).toBe('Ana =hola');
  });

  it('un monto negativo es un número, no una fórmula', () => {
    expect(csvCell(-500)).toBe('-500');
    expect(csvCell(1740.96)).toBe('1740.96');
  });

  it('vacío para null, undefined y números no finitos', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it('las fechas salen en hora de México, sin zona ni T', () => {
    // 02:30 UTC del 21 de diciembre = 20:30 del 20 en México (sin horario de verano).
    expect(formatMexicoDateTime(new Date('2026-12-21T02:30:15Z'))).toBe('2026-12-20 20:30:15');
    expect(csvCell(new Date('2026-12-21T02:30:15Z'))).toBe('2026-12-20 20:30:15');
    // La medianoche es 00, no 24.
    expect(formatMexicoDateTime(new Date('2026-12-21T06:00:00Z'))).toBe('2026-12-21 00:00:00');
  });
});

describe('readInBatches · CSV grandes sin cortes mudos', () => {
  const pager = (total: number) => {
    const all = Array.from({ length: total }, (_, i) => ({ id: `r${i}` }));
    return jest.fn(async (take: number, cursor?: string) => {
      const from = cursor ? all.findIndex((r) => r.id === cursor) + 1 : 0;
      return all.slice(from, from + take);
    });
  };

  it('lee todo por lotes cuando cabe en el tope', async () => {
    const fetchPage = pager(2500);
    const { rows, truncated } = await readInBatches(fetchPage, 10_000);
    expect(rows).toHaveLength(2500);
    expect(truncated).toBe(false);
    expect(fetchPage.mock.calls.length).toBe(3);
    expect(fetchPage.mock.calls.every(([take]) => take <= CSV_EXPORT_BATCH)).toBe(true);
  });

  it('con más filas que el tope devuelve el tope y avisa que hay más', async () => {
    const { rows, truncated } = await readInBatches(pager(30), 20);
    expect(rows).toHaveLength(20);
    expect(truncated).toBe(true);
  });

  it('justo en el tope no avisa', async () => {
    const { rows, truncated } = await readInBatches(pager(20), 20);
    expect(rows).toHaveLength(20);
    expect(truncated).toBe(false);
  });

  it('el aviso es una fila más del archivo, que Excel muestra', () => {
    const notice = csvTruncationNotice(20);
    expect(notice).toMatch(/^Aviso: .*20 filas.*\r\n$/);
  });
});
