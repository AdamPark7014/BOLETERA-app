'use strict';

/**
 * La taquilla web manda el recibo en ESC/POS con el texto en UTF-8. Las térmicas no leen UTF-8: «Función» salía con
 * signos raros. Aquí se pasa a la página 858 (español y euro) y se le avisa a la impresora con ESC t 19.
 */
const PAGINA_858 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤' +
  'ðÐÊËÈ€ÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const CODIGO = new Map([...PAGINA_858].map((letra, i) => [letra, 0x80 + i]));
const PARECIDOS = new Map([
  ['–', '-'],
  ['—', '-'],
  ['−', '-'],
  ['‘', "'"],
  ['’', "'"],
  ['“', '"'],
  ['”', '"'],
  ['…', '...'],
  ['•', '·'],
  ['\u202f', ' '],
  ['\u2009', ' '],
]);

const ESC = 0x1b;
const INICIO = [ESC, 0x40];
const USAR_858 = [ESC, 0x74, 19];
/** ESC p 0: el pulso que abre el cajón conectado a la impresora (`buildDrawerKick` de la taquilla). */
const PULSO_CAJON = Buffer.from([ESC, 0x70, 0x00, 0x19, 0x19]);

function letraA858(letra) {
  const punto = letra.codePointAt(0);
  if (punto < 0x80) return [punto];
  if (CODIGO.has(letra)) return [CODIGO.get(letra)];
  if (PARECIDOS.has(letra)) return [...PARECIDOS.get(letra)].flatMap(letraA858);
  const base = letra.normalize('NFD')[0];
  return base !== letra ? letraA858(base) : [0x3f];
}

function quitar(datos, parte) {
  const trozos = [];
  let desde = 0;
  for (let i = datos.indexOf(parte); i !== -1; i = datos.indexOf(parte, desde)) {
    trozos.push(datos.subarray(desde, i));
    desde = i + parte.length;
  }
  trozos.push(datos.subarray(desde));
  return Buffer.concat(trozos);
}

/** Bytes listos para la térmica. `abrirCajon: false` quita el pulso y deja el recibo igual. */
function prepararRecibo(utf8, { abrirCajon }) {
  const texto = new TextDecoder().decode(utf8).normalize('NFC');
  let cuerpo = Buffer.from([...texto].flatMap(letraA858));
  if (!abrirCajon) cuerpo = quitar(cuerpo, PULSO_CAJON);
  // ESC @ borra la página elegida, así que ESC t va después de él.
  const traeInicio = cuerpo[0] === INICIO[0] && cuerpo[1] === INICIO[1];
  const resto = traeInicio ? cuerpo.subarray(INICIO.length) : cuerpo;
  return Buffer.concat([Buffer.from([...INICIO, ...USAR_858]), resto]);
}

const COLUMNAS = 42;

/** Papel de prueba: dice qué caja y qué impresora son, y enseña que los acentos salen bien. */
function reciboDePrueba({ caja, impresora, cuando }) {
  const linea = '-'.repeat(COLUMNAS);
  return new TextEncoder().encode(
    [
      '\x1b@\x1ba\x01\x1b!\x30BLACK TICKET\x1b!\x00',
      caja,
      linea,
      '\x1ba\x00Impresora: ' + impresora,
      cuando,
      'Acentos: á é í ó ú ñ Ñ ü ¿ ¡',
      linea,
      '\x1ba\x01Esta caja está lista para vender',
      '\n\n\n\x1dV\x42\x00',
    ].join('\n')
  );
}

module.exports = { PAGINA_858, PULSO_CAJON, prepararRecibo, reciboDePrueba };
