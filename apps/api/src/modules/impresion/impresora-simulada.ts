/**
 * Una impresora ESC/POS de mentira para las pruebas: lee los bytes orden por orden y devuelve lo que saldría en papel.
 * Una orden que no conoce es un error, igual que en una impresora real sería basura impresa.
 */
export type Papel = {
  renglones: Array<{ texto: string; alinear: number; negrita: boolean; doble: boolean }>;
  qr: string[];
  imagenes: Array<{ ancho: number; alto: number; puntos: Buffer }>;
  cortes: number;
  cajon: number;
  pideEstado: number;
  pagina: number;
};

export function leerEscPos(datos: Buffer): Papel {
  const p: Papel = {
    renglones: [],
    qr: [],
    imagenes: [],
    cortes: 0,
    cajon: 0,
    pideEstado: 0,
    pagina: 0,
  };
  let alinear = 0;
  let negrita = false;
  let doble = false;
  let guardado = '';
  let texto: number[] = [];
  let i = 0;
  const lee = (n: number) => {
    if (i + n > datos.length) throw new Error('La orden quedó cortada');
    const parte = datos.subarray(i, i + n);
    i += n;
    return parte;
  };
  while (i < datos.length) {
    const b = lee(1)[0];
    if (b === 0x0a) {
      p.renglones.push({ texto: Buffer.from(texto).toString('latin1'), alinear, negrita, doble });
      texto = [];
    } else if (b === 0x1b) {
      const o = lee(1)[0];
      if (o === 0x40) alinear = 0;
      else if (o === 0x74) p.pagina = lee(1)[0];
      else if (o === 0x61) alinear = lee(1)[0];
      else if (o === 0x45) negrita = lee(1)[0] === 1;
      else if (o === 0x70) {
        lee(3);
        p.cajon++;
      } else throw new Error(`ESC ${o.toString(16)} no se conoce`);
    } else if (b === 0x1d) {
      const o = lee(1)[0];
      if (o === 0x21) doble = lee(1)[0] === 0x11;
      else if (o === 0x56) {
        lee(1);
        p.cortes++;
      } else if (o === 0x72) {
        lee(1);
        p.pideEstado++;
      } else if (o === 0x28) {
        const [k, bajo, alto] = lee(3);
        const cuerpo = lee(bajo + alto * 256);
        if (k !== 0x6b || cuerpo[0] !== 0x31) throw new Error('GS ( no se conoce');
        if (cuerpo[1] === 0x50) guardado = cuerpo.subarray(3).toString('latin1');
        if (cuerpo[1] === 0x51) p.qr.push(guardado);
      } else if (o === 0x76) {
        const [cero, modo, xb, xa, yb, ya] = lee(6);
        if (cero !== 0x30 || modo !== 0) throw new Error('GS v no se conoce');
        const ancho = xb + xa * 256;
        const alto = yb + ya * 256;
        p.imagenes.push({ ancho, alto, puntos: Buffer.from(lee(ancho * alto)) });
      } else throw new Error(`GS ${o.toString(16)} no se conoce`);
    } else if (b < 0x20) throw new Error(`Byte ${b} suelto`);
    else texto.push(b);
  }
  if (texto.length) throw new Error('Quedó un renglón sin terminar');
  return p;
}
