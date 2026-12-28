/**
 * Qué sabe hacer cada impresora. Un modelo nuevo es una entrada más en `PERFILES`; si solo cambia un detalle (columnas,
 * corte, página de letras), basta con los `ajustes` de esa impresora y no hace falta publicar nada.
 */
export type Lenguaje = 'ESCPOS' | 'STAR' | 'ZPL';
/** `ASCII` quita acentos: sirve en cualquier impresora, aunque no traiga letras en español. */
export type Letras = 'PC858' | 'WPC1252' | 'ASCII';
export type ModoQr = 'NATIVO' | 'IMAGEN';
export type Corte = 'PARCIAL' | 'COMPLETO' | 'NINGUNO';

export type PerfilImpresora = {
  lenguaje: Lenguaje;
  /** Letras por renglón a tamaño normal. */
  columnas: number;
  /** Ancho imprimible en puntos (8 por milímetro a 203 dpi). */
  puntos: number;
  letras: Letras;
  /** Número de esa página en esta impresora: 858 es 19 en Epson y compatibles, 2 en Citizen y 4 en Star. */
  paginaDeLetras: number;
  /** `IMAGEN` dibuja el QR en el servidor, para las que no traen el comando. */
  qr: ModoQr;
  /** Tamaño de cada cuadro del QR, en puntos. */
  moduloQr: number;
  corte: Corte;
  /** Renglones en blanco antes del corte (la navaja va arriba del cabezal). */
  avanceAlCortar: number;
  /** Trae un cajón de dinero conectado. */
  cajon: boolean;
  /** Contesta si le falta papel o tiene la tapa abierta. Si no contesta, se imprime igual. */
  consultaEstado: boolean;
};

const ESCPOS_80: PerfilImpresora = {
  lenguaje: 'ESCPOS',
  columnas: 48,
  puntos: 576,
  letras: 'PC858',
  paginaDeLetras: 19,
  qr: 'NATIVO',
  moduloQr: 8,
  corte: 'PARCIAL',
  avanceAlCortar: 3,
  cajon: false,
  consultaEstado: true,
};

export const PERFILES = {
  'generica-80': { nombre: 'Térmica de 80 mm (ESC/POS)', perfil: ESCPOS_80 },
  'generica-58': {
    nombre: 'Térmica de 58 mm (ESC/POS)',
    perfil: { ...ESCPOS_80, columnas: 32, puntos: 384, moduloQr: 7, corte: 'NINGUNO' },
  },
  'basica-80': {
    nombre: 'Térmica de 80 mm básica (sin acentos, QR como imagen)',
    perfil: { ...ESCPOS_80, letras: 'ASCII', qr: 'IMAGEN', consultaEstado: false },
  },
  'basica-58': {
    nombre: 'Térmica de 58 mm básica (sin acentos, QR como imagen)',
    perfil: {
      ...ESCPOS_80,
      columnas: 32,
      puntos: 384,
      moduloQr: 7,
      letras: 'ASCII',
      qr: 'IMAGEN',
      corte: 'NINGUNO',
      consultaEstado: false,
    },
  },
  'citizen-80': {
    nombre: 'Citizen de 80 mm',
    perfil: { ...ESCPOS_80, paginaDeLetras: 2 },
  },
  'star-80': {
    nombre: 'Star de 80 mm (StarPRNT)',
    perfil: { ...ESCPOS_80, lenguaje: 'STAR', paginaDeLetras: 4, consultaEstado: false },
  },
  'zebra-80': {
    nombre: 'Zebra y etiquetadoras compatibles de 80 mm (ZPL)',
    perfil: { ...ESCPOS_80, lenguaje: 'ZPL', corte: 'NINGUNO', consultaEstado: false },
  },
} satisfies Record<string, { nombre: string; perfil: PerfilImpresora }>;

export type ClaveDePerfil = keyof typeof PERFILES;
export const CLAVES_DE_PERFIL = Object.keys(PERFILES) as ClaveDePerfil[];

/** Lo que se puede ajustar por impresora. El lenguaje no: ese lo decide el perfil. */
export type AjustesDeImpresora = Partial<Omit<PerfilImpresora, 'lenguaje'>>;

const ENTERO = (min: number, max: number) => (v: unknown) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const UNO_DE =
  (...valores: string[]) =>
  (v: unknown) =>
    valores.includes(v as string);
const SI_O_NO = (v: unknown) => typeof v === 'boolean';

const REGLAS: Record<keyof AjustesDeImpresora, (v: unknown) => boolean> = {
  columnas: ENTERO(24, 64),
  puntos: ENTERO(200, 1200),
  letras: UNO_DE('PC858', 'WPC1252', 'ASCII'),
  paginaDeLetras: ENTERO(0, 255),
  qr: UNO_DE('NATIVO', 'IMAGEN'),
  moduloQr: ENTERO(3, 8),
  corte: UNO_DE('PARCIAL', 'COMPLETO', 'NINGUNO'),
  avanceAlCortar: ENTERO(0, 10),
  cajon: SI_O_NO,
  consultaEstado: SI_O_NO,
};

/** Nombre del primer ajuste que no vale, o null si todos están bien. */
export function ajusteInvalido(ajustes: Record<string, unknown>): string | null {
  for (const [clave, valor] of Object.entries(ajustes)) {
    const regla = Object.hasOwn(REGLAS, clave)
      ? REGLAS[clave as keyof AjustesDeImpresora]
      : undefined;
    if (!regla || !regla(valor)) return clave;
  }
  return null;
}

/** Perfil con sus ajustes encima. Un perfil que ya no existe o un ajuste dañado no dejan sin imprimir. */
export function perfilDe(clave: string, ajustes?: unknown): PerfilImpresora {
  const base = (
    Object.hasOwn(PERFILES, clave) ? PERFILES[clave as ClaveDePerfil] : PERFILES['generica-80']
  ).perfil as PerfilImpresora;
  const propios =
    ajustes && typeof ajustes === 'object' && !Array.isArray(ajustes)
      ? Object.fromEntries(
          Object.entries(ajustes).filter(([k, v]) => ajusteInvalido({ [k]: v }) === null)
        )
      : {};
  return { ...base, ...propios };
}
