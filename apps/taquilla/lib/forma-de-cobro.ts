/**
 * Con qué forma se cobra de verdad y cómo se le dice al ensayo. Con precio por forma de pago el total cambia al
 * cambiarla: la clave del total es la forma. Sin dependencias, para probarlo solo.
 */
import type { PaymentPart } from './cash.ts';

export type FormaDeCobro = 'CASH' | 'CARD' | 'MIXED';

/**
 * Una parte por forma de pago y sin ceros: dos partes de efectivo son UNA parte de efectivo (el servidor toma por mixto
 * dos partes con dinero).
 */
export function partesPorForma(partes: readonly PaymentPart[]): PaymentPart[] {
  const suma = new Map<PaymentPart['method'], number>();
  for (const p of partes) {
    if (p.amount > 0)
      suma.set(p.method, Math.round(((suma.get(p.method) ?? 0) + p.amount) * 100) / 100);
  }
  return [...suma].map(([method, amount]) => ({ method, amount }));
}

/**
 * Sin señal no hay ensayo, así que la versión nueva (sistema único) no cobra con tarjeta ni mixto. El efectivo sigue
 * igual. Ponerla en `true` devuelve el cobro con tarjeta sin red, y entonces sin red NO se comprueba nada: no hay
 * apartado ni ensayo que mirar y `puedeAbrirTerminal` deja abrir la terminal con la cifra de la pantalla. Esa es la
 * decisión pendiente de Adam; mientras sea `false`, sin red la terminal no se abre.
 */
export const TARJETA_SIN_RED = false;
export const AVISO_SIN_RED = 'Sin conexión: cobra en efectivo o espera la señal';

/** ¿Hay que frenar este cobro por falta de señal? Lo que la terminal ya cobró se sigue registrando. */
export function tarjetaSinSenal(v: {
  forma: string;
  conRed: boolean;
  yaCobrada: boolean;
}): boolean {
  return (
    !TARJETA_SIN_RED && !v.conRed && !v.yaCobrada && (v.forma === 'CARD' || v.forma === 'MIXED')
  );
}

/**
 * ¿Se puede abrir la terminal? Solo con los lugares de ESTA venta apartados y un ensayo vigente de ESOS lugares y de
 * ESA forma (el mixto, como mixto) que dé el total que se va a cobrar. Se pregunta al confirmar la cifra y justo antes
 * de abrir. Sin apartado o sin ensayo (abierta sin señal, total estimado, cotización suelta) la respuesta es no.
 * Las butacas de la pantalla también deben ser las ensayadas: con los mismos apartados, A,B no autoriza a cobrar B,C.
 */
export function puedeAbrirTerminal(v: {
  forma: string;
  apartados: readonly string[];
  lugares: number;
  ensayo: { total: number; forma: string; apartados: string; butacas: string } | null;
  /** Las butacas que la pantalla dice vender; vacío en admisión general. */
  butacas: readonly string[];
  total: number;
  conRed: boolean;
}): boolean {
  if (!v.conRed) return TARJETA_SIN_RED;
  return (
    v.lugares > 0 &&
    v.apartados.length === v.lugares &&
    v.ensayo != null &&
    v.ensayo.apartados === v.apartados.join() &&
    v.ensayo.forma === v.forma &&
    v.ensayo.butacas === claveDeButacas(v.butacas) &&
    Math.abs(v.ensayo.total - v.total) <= 0.009
  );
}

export function claveDeButacas(butacas: readonly string[]): string {
  return [...butacas].sort().join();
}

/**
 * Lo que la persona eligió vender. Si cambia mientras se confirma o se revisa el total, ese total ya no vale y la
 * terminal no se toca. Los apartados no entran: los pone la propia caja al confirmar.
 */
export function claveDeVenta(v: {
  eventId: string;
  offerId: string;
  forma: string;
  cantidad: number;
  butacas: readonly string[];
  tipos: readonly { buyerTypeId: string; quantity: number }[];
  codigo: string;
}): string {
  return JSON.stringify([
    v.eventId,
    v.offerId,
    v.forma,
    v.cantidad,
    claveDeButacas(v.butacas),
    v.tipos.map((t) => `${t.buyerTypeId}:${t.quantity}`).sort(),
    v.codigo,
  ]);
}

/**
 * La recotización automática que no pudo ensayar no pisa la cifra ensayada de esta misma venta y estos apartados.
 */
export function cifraQueManda<T extends { apartado?: string; venta?: string }>(
  antes: T | null,
  nueva: T | null,
  apartados: string,
  venta: string
): T | null {
  const sigueValiendo = apartados !== '' && antes?.apartado === apartados && antes.venta === venta;
  return sigueValiendo && !nueva?.apartado ? antes : nueva;
}

/**
 * Apartados con los que se ensaya la cifra de la terminal. Los que ya hay se reutilizan; si los hizo la propia caja al
 * confirmar y la cantidad cambió, se sueltan y se apartan los de ahora (si no, la venta quedaba atorada: nunca cuadraban).
 * `null` = no se pudieron soltar.
 */
export async function apartadosParaLaCifra(v: {
  actuales: string[];
  lugares: number;
  /** Los actuales los apartó la propia caja (no los eligió la persona). */
  deLaCaja: boolean;
  soltar: () => Promise<boolean>;
  apartar: () => Promise<string[]>;
}): Promise<string[] | null> {
  let holds = v.actuales;
  if (holds.length && holds.length !== v.lugares && v.deLaCaja) {
    if (!(await v.soltar())) return null;
    holds = [];
  }
  return holds.length ? holds : v.apartar();
}

/**
 * Quién hizo el apartado se pierde al recargar, así que viaja en el borrador. Sin la marca, al cambiar la cantidad la
 * caja ya no soltaba lo suyo y «Confirmar total» fallaba hasta que el apartado venciera.
 */
export function borradorDeLaCaja(deLaCaja: string, holdIds: string[]): { holdDeLaCaja?: true } {
  return holdIds.length && deLaCaja === holdIds.join() ? { holdDeLaCaja: true } : {};
}

/** Se usa solo con un apartado que sigue vivo. '' = lo eligió la persona: no se suelta solo. */
export function deLaCajaAlVolver(borrador: { holdDeLaCaja?: boolean }, holdIds: string[]): string {
  return borrador.holdDeLaCaja ? holdIds.join() : '';
}

/** La forma real de cobro: un mixto con una parte en $0 ya no es mixto. */
export function formaReal(metodo: FormaDeCobro, partes?: readonly PaymentPart[]): FormaDeCobro {
  if (metodo !== 'MIXED' || !partes) return metodo;
  const hay = (m: 'CASH' | 'CARD') => partes.some((p) => p.method === m && p.amount > 0);
  if (!hay('CARD')) return 'CASH';
  return hay('CASH') ? 'MIXED' : 'CARD';
}

/**
 * La forma de pago como viaja en el ensayo. El mixto se marca (`mixed`), también antes de repartirlo; las partes son
 * solo las reales, nunca inventadas.
 */
export function pagoDelEnsayo(metodo: FormaDeCobro, partes?: PaymentPart[]) {
  const forma = formaReal(metodo, partes);
  const reales = partes ? partesPorForma(partes) : [];
  return {
    paymentMethod: forma === 'CARD' ? ('CARD' as const) : ('CASH' as const),
    ...(forma === 'MIXED' ? { mixed: true as const } : {}),
    ...(reales.length ? { paymentParts: reales } : {}),
  };
}

/**
 * «Cobrar» con una parte del mixto en $0 (con el efectivo ya escrito): la forma que queda. La caja cambia a ella SIN
 * cobrar, ni terminal ni orden; el total de esa forma se vuelve a pedir y el siguiente toque ensaya con ella antes de la
 * terminal. `null` = no hay nada que cambiar.
 */
export function formaQueQueda(
  metodo: FormaDeCobro,
  efectivoEscrito: string,
  reparto: { valid: boolean; parts: readonly PaymentPart[] }
): 'CASH' | 'CARD' | null {
  if (metodo !== 'MIXED' || !efectivoEscrito.trim() || !reparto.valid) return null;
  const forma = formaReal(metodo, reparto.parts);
  return forma === 'MIXED' ? null : forma;
}

/** Un total solo sirve para la forma de pago con la que se pidió: al cambiarla se vuelve a pedir. */
export function totalVigente<T extends { forma: string }>(
  total: T | null,
  forma: string
): T | null {
  return total?.forma === forma ? total : null;
}
