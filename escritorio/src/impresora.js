'use strict';

/**
 * Envío directo a la cola de impresión de Windows (winspool). Electron solo sabe imprimir páginas; el recibo ESC/POS,
 * el corte de papel y el cajón necesitan los bytes tal cual.
 */
let api = null;

function cargar() {
  if (api) return api;
  if (process.platform !== 'win32') throw new Error('La impresión directa solo existe en Windows');
  const koffi = require('koffi');
  const winspool = koffi.load('winspool.drv');
  const kernel32 = koffi.load('kernel32.dll');
  koffi.struct('BT_DOC_INFO_1W', { nombre: 'str16', archivo: 'str16', tipo: 'str16' });
  api = {
    abrir: winspool.func(
      'int __stdcall OpenPrinterW(str16 nombre, _Out_ void **mano, void *opciones)'
    ),
    cerrar: winspool.func('int __stdcall ClosePrinter(void *mano)'),
    empezar: winspool.func(
      'uint32_t __stdcall StartDocPrinterW(void *mano, uint32_t nivel, BT_DOC_INFO_1W *documento)'
    ),
    escribir: winspool.func(
      'int __stdcall WritePrinter(void *mano, void *datos, uint32_t largo, _Out_ uint32_t *escritos)'
    ),
    terminar: winspool.func('int __stdcall EndDocPrinter(void *mano)'),
    cancelar: winspool.func('int __stdcall AbortPrinter(void *mano)'),
    ultimoError: kernel32.func('uint32_t __stdcall GetLastError()'),
  };
  return api;
}

function imprimirDirecto(impresora, datos, titulo) {
  const w = cargar();
  const falla = (paso) => new Error(`${paso} (Windows ${w.ultimoError()})`);
  const salida = [null];
  if (!w.abrir(impresora, salida, null)) throw falla('No se encontró la impresora');
  const mano = salida[0];
  try {
    if (!w.empezar(mano, 1, { nombre: titulo, archivo: null, tipo: 'RAW' })) {
      throw falla('La impresora no aceptó el recibo');
    }
    const escritos = [0];
    if (!w.escribir(mano, datos, datos.length, escritos) || escritos[0] !== datos.length) {
      const error = falla('El recibo no llegó completo a la impresora');
      w.cancelar(mano);
      throw error;
    }
    if (!w.terminar(mano)) throw falla('La impresora no terminó el recibo');
  } finally {
    w.cerrar(mano);
  }
}

module.exports = { imprimirDirecto };
