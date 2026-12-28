import type { Letras } from './perfiles';

/** Página 858 (español y euro), la misma tabla que `escritorio/src/recibo.js`. */
const PAGINA_858 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤' +
  'ðÐÊËÈ€ÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const CODIGOS_858 = new Map([...PAGINA_858].map((letra, i) => [letra, 0x80 + i]));

const PARECIDOS: Record<string, string> = {
  '–': '-',
  '—': '-',
  '−': '-',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '«': '"',
  '»': '"',
  '…': '...',
  '•': '·',
  '·': '-',
  '¿': '?',
  '¡': '!',
  '€': 'EUR',
  '\u00a0': ' ',
  '\u202f': ' ',
  '\u2009': ' ',
};

function propio(letra: string, letras: Letras): number | null {
  const punto = letra.codePointAt(0)!;
  if (punto < 0x80) return punto;
  if (letras === 'PC858') return CODIGOS_858.get(letra) ?? null;
  if (letras === 'WPC1252') {
    if (letra === '€') return 0x80;
    return punto >= 0xa0 && punto <= 0xff ? punto : null;
  }
  return null;
}

/** Deja solo letras que la impresora tiene. Va ANTES de medir renglones: «…» pasa a ocupar tres lugares. */
export function adaptar(texto: string, letras: Letras): string {
  return [...texto.normalize('NFC')]
    .map((letra) => {
      if (propio(letra, letras) !== null) return letra;
      const parecido = PARECIDOS[letra];
      if (parecido) return adaptar(parecido, letras);
      const base = letra.normalize('NFD')[0];
      return base !== letra && propio(base, letras) !== null ? base : '?';
    })
    .join('');
}

export function codificar(texto: string, letras: Letras): Buffer {
  return Buffer.from([...adaptar(texto, letras)].map((l) => propio(l, letras) ?? 0x3f));
}
