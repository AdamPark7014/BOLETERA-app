/**
 * Lo que se imprime, sin saber en qué impresora. Cada lenguaje (`lenguajes/`) lo traduce a los bytes de su familia:
 * para una impresora nueva se agrega un perfil o un lenguaje, y ni el boleto ni las apps cambian.
 */
export type Alineacion = 'izquierda' | 'centro' | 'derecha';

export type Bloque =
  | {
      tipo: 'texto';
      texto: string;
      alinear?: Alineacion;
      negrita?: boolean;
      /** 1 normal, 2 doble (la mitad de letras por renglón). */
      tamano?: 1 | 2;
    }
  /** Concepto a la izquierda e importe a la derecha. */
  | { tipo: 'par'; izquierda: string; derecha: string; negrita?: boolean }
  | { tipo: 'raya' }
  | { tipo: 'espacio'; renglones?: number }
  | { tipo: 'qr'; datos: string };

/** Una hoja termina en corte: cada boleto sale suelto. */
export type Hoja = { bloques: Bloque[] };

export type Documento = {
  hojas: Hoja[];
  /** Abrir el cajón de dinero conectado a la impresora. */
  abrirCajon?: boolean;
};

/** Quita lo que no se imprime. Un dato con ESC o GS dentro sería una orden para la impresora. */
export function limpiar(texto: string): string {
  return (
    texto
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
      .replace(/ {2,}/g, ' ')
      .trim()
  );
}

/** Parte por palabras; una palabra más larga que el renglón se corta. */
export function renglones(texto: string, columnas: number): string[] {
  const salida: string[] = [];
  let actual = '';
  for (const palabra of limpiar(texto).split(' ')) {
    let resto = [...palabra];
    if (actual && [...actual].length + 1 + resto.length <= columnas) {
      actual += ` ${palabra}`;
      continue;
    }
    if (actual) salida.push(actual);
    while (resto.length > columnas) {
      salida.push(resto.slice(0, columnas).join(''));
      resto = resto.slice(columnas);
    }
    actual = resto.join('');
  }
  if (actual) salida.push(actual);
  return salida;
}

/** «Total ........ $500.00»: si no caben juntos, el importe baja a su propio renglón, a la derecha. */
export function renglonesDePar(izquierda: string, derecha: string, columnas: number): string[] {
  const der = limpiar(derecha);
  const izq = renglones(izquierda, columnas);
  const ultimo = izq.pop() ?? '';
  const hueco = columnas - [...ultimo].length - [...der].length;
  if (hueco >= 1) return [...izq, ultimo + ' '.repeat(hueco) + der];
  return [...izq, ultimo, ...renglones(der, columnas).map((r) => r.padStart(columnas))];
}
