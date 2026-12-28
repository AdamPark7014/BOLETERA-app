import QRCode from 'qrcode';
import type { Documento, Hoja } from '../documento';
import { renglones, renglonesDePar } from '../documento';
import type { PerfilImpresora } from '../perfiles';

/** ^ y ~ son órdenes en ZPL, y _ es el escape de ^FH: los tres van en hexadecimal. */
const campo = (texto: string) =>
  texto.replace(/[\^~_\\]/g, (c) => `_${c.charCodeAt(0).toString(16).toUpperCase()}`);

function etiqueta(hoja: Hoja, p: PerfilImpresora): string {
  const ancho = Math.floor(p.puntos / p.columnas);
  const alto = ancho * 2;
  const paso = Math.round(alto * 1.25);
  const partes: string[] = [];
  let y = 16;
  const linea = (texto: string, alinear = 'izquierda', t = 1, negrita = false) => {
    const lado = alinear === 'centro' ? 'C' : alinear === 'derecha' ? 'R' : 'L';
    // La letra A de Zebra es proporcional; la negrita es la misma letra dos veces, corrida un punto.
    for (const corrida of negrita ? [0, 1] : [0]) {
      partes.push(
        `^FO${corrida},${y}^A0N,${alto * t},${ancho * t}^FB${p.puntos},1,0,${lado}^FH^FD${campo(texto)}^FS`
      );
    }
    y += paso * t;
  };
  for (const b of hoja.bloques) {
    if (b.tipo === 'texto') {
      const t = b.tamano ?? 1;
      for (const r of renglones(b.texto, Math.floor(p.columnas / t))) {
        linea(r, b.alinear, t, b.negrita);
      }
    } else if (b.tipo === 'par') {
      // Dos campos en el mismo renglón: con letra proporcional los espacios no alinean.
      const juntos = renglonesDePar(b.izquierda, b.derecha, p.columnas);
      if (juntos.length === 1) {
        const antes = y;
        linea(b.izquierda, 'izquierda', 1, b.negrita);
        y = antes;
        linea(b.derecha, 'derecha', 1, b.negrita);
      } else {
        for (const r of renglones(b.izquierda, p.columnas)) linea(r, 'izquierda', 1, b.negrita);
        linea(b.derecha, 'derecha', 1, b.negrita);
      }
    } else if (b.tipo === 'raya') {
      partes.push(`^FO0,${y + Math.round(paso / 2)}^GB${p.puntos},2,2^FS`);
      y += paso;
    } else if (b.tipo === 'espacio') {
      y += paso * (b.renglones ?? 1);
    } else {
      const lado = QRCode.create(b.datos, { errorCorrectionLevel: 'M' }).modules.size * p.moduloQr;
      const x = Math.max(0, Math.floor((p.puntos - lado) / 2));
      partes.push(`^FO${x},${y}^BQN,2,${p.moduloQr}^FH^FDMA,${campo(b.datos)}^FS`);
      y += lado + paso;
    }
  }
  const corte = p.corte === 'NINGUNO' ? '' : '^MMC';
  return `^XA^CI28^LH0,0^PW${p.puntos}^LL${y + 24}${corte}${partes.join('')}^XZ\n`;
}

/** Zebra y etiquetadoras compatibles: una etiqueta por hoja, en UTF-8 (^CI28). No manejan cajón de dinero. */
export const aZpl = (doc: Documento, p: PerfilImpresora) =>
  Buffer.from(doc.hojas.map((h) => etiqueta(h, p)).join(''), 'utf8');
