/**
 * Revisión antes de la primera venta real: qué tiene y qué le falta al servidor para cobrar de verdad.
 *
 * Solo lee la configuración y el latido de la conciliación; no cobra, no llama a la pasarela y no cambia nada.
 * Nunca devuelve valores de llaves: solo si están o no.
 */
export type EstadoDePunto = 'listo' | 'falta' | 'aviso';

export type PuntoDePrimeraVenta = {
  id: string;
  titulo: string;
  estado: EstadoDePunto;
  detalle: string;
  /** Quién lo resuelve: el dueño (llaves, decisiones) o el equipo técnico. */
  loResuelve: 'Adam' | 'sistema';
};

export type LatidoDeConciliacion = {
  enabled: boolean;
  intervalSeconds: number;
  lastOkAt: Date | null;
  lastError: string | null;
} | null;

const LLAVES_CENTUMPAY = [
  'CENTUMPAY_API_KEY',
  'CENTUMPAY_API_SECRET',
  'CENTUMPAY_API_TOTP',
  'CENTUMPAY_API_HASH',
] as const;

function tiene(env: NodeJS.ProcessEnv, clave: string): boolean {
  return (env[clave] ?? '').trim() !== '';
}

function encendido(valor: string | undefined): boolean {
  return ['1', 'true', 'si', 'sí'].includes((valor ?? '').trim().toLowerCase());
}

/** La conciliación debe haber corrido bien hace poco: es la que confirma los pagos de CentumPay. */
export const CONCILIACION_MAXIMO_ATRASO_MS = 10 * 60 * 1000;

export function revisarPrimeraVenta(
  env: NodeJS.ProcessEnv,
  conciliacion: LatidoDeConciliacion,
  ahora: Date = new Date()
): { listo: boolean; puntos: PuntoDePrimeraVenta[] } {
  const puntos: PuntoDePrimeraVenta[] = [];

  const faltanLlaves = LLAVES_CENTUMPAY.filter((k) => !tiene(env, k));
  puntos.push({
    id: 'pasarela-llaves',
    titulo: 'Llaves de CentumPay en el servidor',
    estado: faltanLlaves.length === 0 ? 'listo' : 'falta',
    detalle:
      faltanLlaves.length === 0
        ? 'Están las cuatro llaves.'
        : `Faltan ${faltanLlaves.length} de 4 llaves de CentumPay.`,
    loResuelve: 'Adam',
  });

  const pruebas = encendido(env.CENTUMPAY_TEST_MODE);
  const real = (env.CENTUMPAY_LIVE ?? '').trim() === '1';
  puntos.push({
    id: 'pasarela-cobro-real',
    titulo: 'Cobro real con tarjeta',
    estado: pruebas ? 'falta' : real ? 'listo' : 'falta',
    detalle: pruebas
      ? 'La pasarela está en modo pruebas: no hace cargos reales.'
      : real
        ? 'El cobro real está encendido.'
        : 'El cobro real está apagado (CENTUMPAY_LIVE distinto de 1): la tienda no ofrece tarjeta.',
    loResuelve: 'Adam',
  });

  const origen = (env.PAYMENTS_PUBLIC_URL || env.WEB_URL || '').trim();
  const origenBien = /^https:\/\//i.test(origen) && !/localhost|127\.0\.0\.1/i.test(origen);
  puntos.push({
    id: 'direccion-publica',
    titulo: 'Dirección pública de la tienda',
    estado: origenBien ? 'listo' : 'falta',
    detalle: origenBien
      ? 'La tienda tiene dirección pública con https.'
      : 'Falta WEB_URL o PAYMENTS_PUBLIC_URL con https: el comprador no podría volver de la pasarela.',
    loResuelve: 'sistema',
  });

  const atraso = conciliacion?.lastOkAt ? ahora.getTime() - conciliacion.lastOkAt.getTime() : null;
  const conciliacionBien =
    Boolean(conciliacion?.enabled) && atraso !== null && atraso <= CONCILIACION_MAXIMO_ATRASO_MS;
  puntos.push({
    id: 'conciliacion',
    titulo: 'Conciliación de pagos corriendo',
    estado: conciliacionBien ? 'listo' : 'falta',
    detalle: !conciliacion
      ? 'El proceso que confirma los pagos nunca ha corrido en este servidor.'
      : !conciliacion.enabled
        ? 'El proceso que confirma los pagos está apagado en Automatizaciones.'
        : atraso === null
          ? 'El proceso que confirma los pagos no ha terminado bien ninguna vez.'
          : conciliacionBien
            ? 'Corrió bien hace menos de 10 minutos. Es la que confirma los pagos de CentumPay.'
            : `Lleva ${Math.round(atraso / 60_000)} minutos sin correr bien: un pago hecho no se confirmaría solo.`,
    loResuelve: 'sistema',
  });

  const correo = tiene(env, 'BREVO_API_KEY') || tiene(env, 'SMTP_HOST');
  puntos.push({
    id: 'correo',
    titulo: 'Correo para mandar los boletos',
    estado: correo ? 'listo' : 'falta',
    detalle: correo
      ? 'El correo está configurado.'
      : 'Sin correo configurado: el comprador no recibe su confirmación ni sus boletos por correo.',
    loResuelve: 'Adam',
  });

  const produccion = (env.NODE_ENV ?? '').trim() === 'production';
  puntos.push({
    id: 'modo-produccion',
    titulo: 'Servidor en modo producción',
    estado: produccion ? 'listo' : 'falta',
    detalle: produccion
      ? 'El servidor corre en modo producción: no acepta pagos de demostración.'
      : 'El servidor no está en modo producción: podría aceptar pagos de demostración.',
    loResuelve: 'sistema',
  });

  const avisos = encendido(env.OPS_ALERTS_ENABLED) && tiene(env, 'OPS_ALERT_EMAIL');
  puntos.push({
    id: 'avisos-de-fallas',
    titulo: 'Avisos de fallas por correo',
    estado: avisos ? 'listo' : 'aviso',
    detalle: avisos
      ? 'Los avisos de fallas están encendidos.'
      : 'Los avisos de fallas están apagados: si un cobro queda sin orden, nadie se entera hasta abrir el panel.',
    loResuelve: 'Adam',
  });

  puntos.push({
    id: 'devoluciones',
    titulo: 'Devolución del dinero',
    estado: 'aviso',
    detalle:
      'CentumPay no devuelve por sistema: la devolución se hace a mano en su portal y luego se marca como completada en la orden.',
    loResuelve: 'Adam',
  });

  return { listo: puntos.every((p) => p.estado !== 'falta'), puntos };
}
