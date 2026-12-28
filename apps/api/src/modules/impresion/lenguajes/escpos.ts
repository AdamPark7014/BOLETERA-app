import type { Documento } from '../documento';
import type { PerfilImpresora } from '../perfiles';
import { qrEnPuntos } from './qr-imagen';
import { traducirRollo, type Ordenes } from './rollo';

const ESC = 0x1b;
const GS = 0x1d;

function qrNativo(datos: string, modulo: number): Buffer {
  const d = Buffer.from(datos, 'latin1');
  const largo = d.length + 3;
  return Buffer.concat([
    Buffer.from([GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0]), // modelo 2
    Buffer.from([GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, modulo]),
    Buffer.from([GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31]), // corrección M
    Buffer.from([GS, 0x28, 0x6b, largo & 0xff, largo >> 8, 0x31, 0x50, 0x30]),
    d,
    Buffer.from([GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]),
  ]);
}

function qrImagen(datos: string, p: PerfilImpresora): Buffer {
  const { bytesPorFila, filas } = qrEnPuntos(datos, p.moduloQr, p.puntos);
  const trozos: Buffer[] = [];
  // De 255 en 255 filas: hay impresoras que solo leen el byte bajo de la altura.
  for (let i = 0; i < filas.length; i += 255) {
    const parte = filas.slice(i, i + 255);
    trozos.push(Buffer.from([GS, 0x76, 0x30, 0, bytesPorFila, 0, parte.length, 0]), ...parte);
  }
  return Buffer.concat(trozos);
}

const ORDENES: Ordenes = {
  inicio: (p) => [ESC, 0x40, ...(p.letras === 'ASCII' ? [] : [ESC, 0x74, p.paginaDeLetras])],
  alinear: (a) => [ESC, 0x61, a === 'izquierda' ? 0 : a === 'centro' ? 1 : 2],
  negrita: (si) => [ESC, 0x45, si ? 1 : 0],
  tamano: (t) => [GS, 0x21, t === 2 ? 0x11 : 0],
  qr: (datos, p) => (p.qr === 'NATIVO' ? qrNativo(datos, p.moduloQr) : qrImagen(datos, p)),
  corte: (p) => (p.corte === 'NINGUNO' ? [] : [GS, 0x56, p.corte === 'COMPLETO' ? 0 : 1]),
  cajon: [ESC, 0x70, 0, 0x19, 0x19],
  // GS r 1: a diferencia de DLE EOT, se contesta en orden, cuando el papel ya salió.
  fin: (p) => (p.consultaEstado ? [GS, 0x72, 1] : []),
};

export const aEscPos = (doc: Documento, p: PerfilImpresora) => traducirRollo(doc, p, ORDENES);
