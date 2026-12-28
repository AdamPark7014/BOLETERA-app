import QRCode from 'qrcode';
import { limpiar, renglones, renglonesDePar } from './documento';
import { leerEscPos } from './impresora-simulada';
import { traducir } from './lenguajes';
import { adaptar, codificar } from './letras';
import { ajusteInvalido, CLAVES_DE_PERFIL, perfilDe } from './perfiles';
import { boletos, prueba, recibo, type BoletoAImprimir, type ReciboAImprimir } from './plantillas';

const BOLETO: BoletoAImprimir = {
  codigo: 'BLT-ABC123',
  evento: 'Función de otoño con un título larguísimo que no cabe en un renglón',
  empieza: new Date('2026-12-31T02:00:00Z'),
  zona: 'America/Mexico_City',
  recinto: 'Teatro Principal',
  seccion: 'Platea',
  fila: 'C',
  asiento: '12',
  tipoDeComprador: 'Niño',
  notaDePuerta: 'Pedir credencial',
  precio: 350,
  moneda: 'MXN',
  folio: 'ORD-1',
};
const RECIBO: ReciboAImprimir = {
  receiptNumber: 'RCP-ORD-1',
  timestamp: '2026-12-28T01:00:00Z',
  timezone: 'America/Mexico_City',
  eventName: 'Función',
  quantity: 2,
  subtotal: 700,
  fees: 50,
  taxes: 0,
  total: 750,
  paymentMethod: 'CASH',
  cashReceived: 1000,
  changeGiven: 250,
};

describe('Renglones', () => {
  it('parte por palabras y corta la que no cabe', () => {
    expect(renglones('uno dos tres', 7)).toEqual(['uno dos', 'tres']);
    expect(renglones('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('el importe queda pegado a la derecha, y baja si no cabe', () => {
    expect(renglonesDePar('Total', '$5', 12)).toEqual(['Total     $5']);
    expect(renglonesDePar('Total largo', '$500', 12)).toEqual(['Total largo', '        $500']);
  });

  it('un dato con órdenes de impresora dentro sale como texto', () => {
    expect(limpiar('Hola\x1bp\x00\x19\x19 fin\n')).toBe('Hola p fin');
  });
});

describe('Letras', () => {
  it('858 y 1252 traen el español; ASCII lo quita sin perder la palabra', () => {
    expect([...codificar('ñÑáü¿', 'PC858')]).toEqual([0xa4, 0xa5, 0xa0, 0x81, 0xa8]);
    expect([...codificar('ñ€', 'WPC1252')]).toEqual([0xf1, 0x80]);
    expect(codificar('Función «Niño» ¿sí?', 'ASCII').toString()).toBe('Funcion "Nino" ?si?');
    expect(adaptar('東…', 'PC858')).toBe('?...');
  });
});

describe('Perfiles', () => {
  it('los ajustes cambian solo lo suyo; uno dañado o ajeno se ignora', () => {
    const p = perfilDe('generica-80', { columnas: 42, corte: 'RARO', lenguaje: 'ZPL', otro: 1 });
    expect(p.columnas).toBe(42);
    expect(p.corte).toBe('PARCIAL');
    expect(p.lenguaje).toBe('ESCPOS');
    expect(ajusteInvalido({ columnas: 5 })).toBe('columnas');
    expect(ajusteInvalido({ constructor: 1 })).toBe('constructor');
    expect(ajusteInvalido({ columnas: 42, cajon: true })).toBeNull();
  });

  it('un perfil que ya no existe imprime como la genérica', () => {
    expect(perfilDe('constructor')).toEqual(perfilDe('generica-80'));
  });
});

describe('ESC/POS en una impresora simulada', () => {
  it.each(CLAVES_DE_PERFIL.filter((c) => perfilDe(c).lenguaje === 'ESCPOS'))(
    '%s: cada boleto en su hoja, sin renglones pasados de ancho y con su código',
    (clave) => {
      const p = perfilDe(clave);
      const papel = leerEscPos(traducir(boletos([BOLETO, { ...BOLETO, codigo: 'BLT-DOS' }], 0), p));
      expect(papel.cortes).toBe(p.corte === 'NINGUNO' ? 0 : 2);
      for (const r of papel.renglones) {
        expect(r.texto.length * (r.doble ? 2 : 1)).toBeLessThanOrEqual(p.columnas);
      }
      if (p.qr === 'NATIVO') expect(papel.qr).toEqual(['BLT-ABC123', 'BLT-DOS']);
      else expect(papel.imagenes.length).toBeGreaterThanOrEqual(2);
      const todo = papel.renglones.map((r) => r.texto).join(' ');
      expect(todo).toContain('BLT-ABC123');
      expect(todo).toContain('Boleto 2 de 2');
      expect(todo).toMatch(/30 de diciembre de\s+2026/);
      expect(todo).not.toContain('REIMPRESI');
      expect(papel.cajon).toBe(0);
      expect(papel.pideEstado).toBe(p.consultaEstado ? 1 : 0);
    }
  );

  it('la reimpresión lo dice en el papel', () => {
    const papel = leerEscPos(traducir(boletos([BOLETO], 2), perfilDe('basica-80')));
    expect(papel.renglones[0]).toMatchObject({
      texto: 'REIMPRESION 2',
      negrita: true,
      alinear: 1,
    });
  });

  it('el QR dibujado es el mismo código, punto por punto', () => {
    const p = perfilDe('basica-58', { moduloQr: 3 });
    const papel = leerEscPos(
      traducir({ hojas: [{ bloques: [{ tipo: 'qr', datos: 'BLT-X' }] }] }, p)
    );
    const { modules } = QRCode.create('BLT-X', { errorCorrectionLevel: 'M' });
    const [img] = papel.imagenes;
    expect(img.alto).toBe(modules.size * 3);
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        const px = x * 3 + 1;
        const byte = img.puntos[(y * 3 + 1) * img.ancho + (px >> 3)];
        expect(Boolean(byte & (0x80 >> (px & 7)))).toBe(Boolean(modules.get(y, x)));
      }
    }
  });

  it('el cajón se abre solo con efectivo, en el original y si la impresora tiene cajón', () => {
    const abre = (r: ReciboAImprimir, copia: number, cajon: boolean) =>
      leerEscPos(traducir(recibo(r, 'Teatro', 'MXN', copia), perfilDe('generica-80', { cajon })))
        .cajon;
    expect(abre(RECIBO, 0, true)).toBe(1);
    expect(abre(RECIBO, 0, false)).toBe(0);
    expect(abre(RECIBO, 1, true)).toBe(0);
    expect(abre({ ...RECIBO, paymentMethod: 'CARD' }, 0, true)).toBe(0);
    const partes = [
      { method: 'CARD', amount: 500 },
      { method: 'CASH', amount: 250 },
    ];
    expect(abre({ ...RECIBO, paymentMethod: 'MIXED', paymentParts: partes }, 0, true)).toBe(1);
  });

  it('el recibo cuadra: total, recibido y cambio', () => {
    const papel = leerEscPos(traducir(recibo(RECIBO, 'Teatro', 'MXN', 0), perfilDe('generica-58')));
    const todo = papel.renglones.map((r) => r.texto);
    expect(todo).toContain('Total'.padEnd(25) + '$750.00');
    expect(todo).toContain('Cambio'.padEnd(25) + '$250.00');
  });
});

describe('Star y Zebra', () => {
  it('Star: página 4, QR y corte con sus propias órdenes', () => {
    const b = traducir(boletos([BOLETO], 0), perfilDe('star-80'));
    expect(b.subarray(0, 6)).toEqual(Buffer.from([0x1b, 0x40, 0x1b, 0x1d, 0x74, 4]));
    const qr = Buffer.concat([
      Buffer.from([0x1b, 0x1d, 0x79, 0x44, 0x31, 0, 10, 0]),
      Buffer.from('BLT-ABC123'),
      Buffer.from([0x1b, 0x1d, 0x79, 0x50]),
    ]);
    expect(b.includes(qr)).toBe(true);
    expect(b.subarray(-3)).toEqual(Buffer.from([0x1b, 0x64, 1]));
    expect(b.includes(Buffer.from([0x1d, 0x28, 0x6b]))).toBe(false);
  });

  it('Zebra: una etiqueta por boleto; ^ y ~ de un nombre no son órdenes', () => {
    const doc = boletos([{ ...BOLETO, evento: 'A^XZ~JA_B' }, BOLETO], 0);
    const z = traducir(doc, perfilDe('zebra-80')).toString('utf8');
    expect(z.match(/\^XA/g)).toHaveLength(2);
    expect(z.match(/\^XZ/g)).toHaveLength(2);
    expect(z).toContain('A_5EXZ_7EJA_5FB');
    expect(z).toContain('^FDMA,BLT-ABC123^FS');
    expect(z).toContain('Niño');
  });

  it('la prueba sale en todos los perfiles', () => {
    for (const clave of CLAVES_DE_PERFIL) {
      const p = perfilDe(clave);
      expect(traducir(prueba('Taquilla 1', p.columnas, new Date()), p).length).toBeGreaterThan(200);
    }
  });
});
