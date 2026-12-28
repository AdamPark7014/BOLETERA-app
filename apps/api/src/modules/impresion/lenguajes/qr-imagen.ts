import QRCode from 'qrcode';

/** QR como puntos, para la impresora que no trae el comando. Un 1 es un punto negro; el bit alto va a la izquierda. */
export function qrEnPuntos(datos: string, modulo: number, maxPuntos: number) {
  const { modules } = QRCode.create(datos, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const m = Math.max(1, Math.min(modulo, Math.floor(maxPuntos / n)));
  const lado = n * m;
  const bytesPorFila = Math.ceil(lado / 8);
  const filas: Buffer[] = [];
  for (let y = 0; y < n; y++) {
    const fila = Buffer.alloc(bytesPorFila);
    for (let x = 0; x < lado; x++) {
      if (modules.get(y, Math.floor(x / m))) fila[x >> 3] |= 0x80 >> (x & 7);
    }
    for (let k = 0; k < m; k++) filas.push(fila);
  }
  return { bytesPorFila, filas };
}
