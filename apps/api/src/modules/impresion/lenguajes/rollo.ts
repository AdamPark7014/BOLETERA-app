import type { Bloque, Documento } from '../documento';
import { renglones, renglonesDePar } from '../documento';
import { adaptar, codificar } from '../letras';
import type { PerfilImpresora } from '../perfiles';

/** Las órdenes propias de cada familia de rollo (ESC/POS y Star). Lo demás es igual. */
export type Ordenes = {
  inicio(p: PerfilImpresora): number[];
  alinear(a: 'izquierda' | 'centro' | 'derecha'): number[];
  negrita(si: boolean): number[];
  tamano(t: 1 | 2): number[];
  qr(datos: string, p: PerfilImpresora): Buffer;
  corte(p: PerfilImpresora): number[];
  cajon: number[];
  /** Va al final: la impresora contesta cuando ya procesó todo lo anterior. */
  fin(p: PerfilImpresora): number[];
};

const LF = 0x0a;

export function traducirRollo(doc: Documento, p: PerfilImpresora, o: Ordenes): Buffer {
  const trozos: Buffer[] = [];
  const orden = (bytes: number[]) => trozos.push(Buffer.from(bytes));
  const linea = (texto: string) => trozos.push(codificar(texto, p.letras), Buffer.from([LF]));

  const pintar = (b: Bloque) => {
    switch (b.tipo) {
      case 'texto': {
        const tamano = b.tamano ?? 1;
        orden(o.alinear(b.alinear ?? 'izquierda'));
        if (b.negrita) orden(o.negrita(true));
        if (tamano !== 1) orden(o.tamano(tamano));
        renglones(adaptar(b.texto, p.letras), Math.floor(p.columnas / tamano)).forEach(linea);
        if (tamano !== 1) orden(o.tamano(1));
        if (b.negrita) orden(o.negrita(false));
        return;
      }
      case 'par':
        orden(o.alinear('izquierda'));
        if (b.negrita) orden(o.negrita(true));
        renglonesDePar(
          adaptar(b.izquierda, p.letras),
          adaptar(b.derecha, p.letras),
          p.columnas
        ).forEach(linea);
        if (b.negrita) orden(o.negrita(false));
        return;
      case 'raya':
        orden(o.alinear('izquierda'));
        linea('-'.repeat(p.columnas));
        return;
      case 'espacio':
        orden(Array(b.renglones ?? 1).fill(LF));
        return;
      case 'qr':
        orden(o.alinear('centro'));
        trozos.push(o.qr(b.datos, p));
        orden([LF]);
        return;
    }
  };

  orden(o.inicio(p));
  if (doc.abrirCajon && p.cajon) orden(o.cajon);
  for (const hoja of doc.hojas) {
    hoja.bloques.forEach(pintar);
    orden(Array(p.avanceAlCortar).fill(LF));
    orden(o.corte(p));
  }
  orden(o.fin(p));
  return Buffer.concat(trozos);
}
