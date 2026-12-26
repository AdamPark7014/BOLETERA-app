/**
 * La venta de caja en el servidor (`/taquilla/ventas`): anotar lo que la terminal cobró, anotar su devolución y leer el
 * estado de las del turno.
 */
import { apiJson } from './auth';
import type { FilaDelServidor, VentaCongelada, partesDeDevolucion } from './cobro-terminal';

const clave = (v: VentaCongelada) => v.cobro.clientSaleId ?? v.id;
const ruta = (v: VentaCongelada) => `/taquilla/ventas/${encodeURIComponent(clave(v))}`;

/** Lo que el servidor guarda de la venta congelada. */
const datos = (v: VentaCongelada) => ({
  terminalId: v.cobro.terminalId,
  sessionId: v.cobro.sessionId,
  monto: v.total,
  forma: v.forma,
  moneda: v.moneda,
});

export function anotarVenta(v: VentaCongelada, senal?: AbortSignal, managerPin?: string) {
  return apiJson<FilaDelServidor>(`${ruta(v)}/anotar`, {
    method: 'POST',
    signal: senal,
    body: JSON.stringify({
      ...datos(v),
      efectivo: v.efectivo?.importe ?? 0,
      holdIds: v.cobro.holdIds,
      referencia: v.referencia,
      sinReferenciaMotivo: v.motivo,
      managerPin,
    }),
  });
}

/** `parte.devolucionId` es la llave: repetirla no asienta la devolución dos veces. */
export function devolverVenta(
  v: VentaCongelada,
  parte: ReturnType<typeof partesDeDevolucion>[number],
  gerente?: { pin: string; motivo: string },
  senal?: AbortSignal,
  /** Se anotó sin conexión y se sube sin PIN: el servidor la guarda «por registrar» si no queda exenta. */
  sinRed = false
) {
  return apiJson<FilaDelServidor>(`${ruta(v)}/devolver`, {
    method: 'POST',
    signal: senal,
    body: JSON.stringify({
      ...datos(v),
      ...parte,
      devueltaEnTurno: v.devueltaEnTurno,
      ...(gerente ? { managerPin: gerente.pin, motivo: gerente.motivo } : {}),
      ...(!gerente && sinRed ? { anotadaSinRed: true } : {}),
    }),
  });
}

/** Un gerente registra, con su PIN, lo que el servidor tiene como devuelto «por registrar». */
export function registrarVenta(
  v: VentaCongelada,
  gerente: { pin: string; motivo: string },
  senal?: AbortSignal
) {
  return apiJson<FilaDelServidor>(`${ruta(v)}/registrar`, {
    method: 'POST',
    signal: senal,
    body: JSON.stringify({
      terminalId: v.cobro.terminalId,
      managerPin: gerente.pin,
      motivo: gerente.motivo,
    }),
  });
}

export const ventasDelTurno = (sessionId: string) =>
  apiJson<{ ventas: FilaDelServidor[] }>(
    `/taquilla/ventas?sessionId=${encodeURIComponent(sessionId)}`
  );
