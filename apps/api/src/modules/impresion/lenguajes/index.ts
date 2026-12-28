import type { Documento } from '../documento';
import type { Lenguaje, PerfilImpresora } from '../perfiles';
import { aEscPos } from './escpos';
import { aStar } from './star';
import { aZpl } from './zpl';

const LENGUAJES: Record<Lenguaje, (doc: Documento, p: PerfilImpresora) => Buffer> = {
  ESCPOS: aEscPos,
  STAR: aStar,
  ZPL: aZpl,
};

/** Los bytes que entiende esa impresora. */
export const traducir = (doc: Documento, p: PerfilImpresora): Buffer =>
  LENGUAJES[p.lenguaje](doc, p);
