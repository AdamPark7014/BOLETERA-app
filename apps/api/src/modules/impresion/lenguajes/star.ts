import type { Documento } from '../documento';
import type { PerfilImpresora } from '../perfiles';
import { traducirRollo, type Ordenes } from './rollo';

const ESC = 0x1b;
const GS = 0x1d;

/** StarPRNT. El QR va siempre con el comando de la impresora: todas las Star con red lo traen. */
const ORDENES: Ordenes = {
  inicio: (p) => [ESC, 0x40, ...(p.letras === 'ASCII' ? [] : [ESC, GS, 0x74, p.paginaDeLetras])],
  alinear: (a) => [ESC, GS, 0x61, a === 'izquierda' ? 0 : a === 'centro' ? 1 : 2],
  negrita: (si) => [ESC, si ? 0x45 : 0x46],
  tamano: (t) => [ESC, 0x69, t - 1, t - 1],
  qr: (datos, p) => {
    const d = Buffer.from(datos, 'latin1');
    return Buffer.concat([
      Buffer.from([ESC, GS, 0x79, 0x53, 0x30, 2]), // modelo 2
      Buffer.from([ESC, GS, 0x79, 0x53, 0x31, 1]), // corrección M
      Buffer.from([ESC, GS, 0x79, 0x53, 0x32, p.moduloQr]),
      Buffer.from([ESC, GS, 0x79, 0x44, 0x31, 0, d.length & 0xff, d.length >> 8]),
      d,
      Buffer.from([ESC, GS, 0x79, 0x50]),
    ]);
  },
  corte: (p) => (p.corte === 'NINGUNO' ? [] : [ESC, 0x64, p.corte === 'COMPLETO' ? 0 : 1]),
  cajon: [ESC, 0x07, 0x14, 0x14, 0x07],
  fin: () => [],
};

export const aStar = (doc: Documento, p: PerfilImpresora) => traducirRollo(doc, p, ORDENES);
