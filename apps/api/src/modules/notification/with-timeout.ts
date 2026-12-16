/**
 * Acota una promesa en el tiempo. Con Redis caído, `queue.add` de Bull se queda
 * esperando decenas de segundos (cola sin conexión + reintentos de ioredis): útil
 * para no perder comandos, pero inaceptable en un webhook de pago o en una
 * pantalla. Pasado el plazo se rechaza para que quien llama decida (buzón de avisos).
 *
 * La promesa original sigue su curso: si Redis vuelve, el aviso puede llegar a la
 * cola además de estar en el buzón. El procesador de avisos envía una sola vez por
 * clave lógica (`sendOnce`), así que el costo es, como mucho, un duplicado rarísimo
 * —no un aviso perdido.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message = 'La cola no respondió a tiempo'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
