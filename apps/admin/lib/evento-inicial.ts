const DIA = 24 * 60 * 60 * 1000;

/** El evento con que abre el portal del promotor: el próximo (el de anoche todavía cuenta) o, sin próximos, el último. */
export function eventoInicial<T extends { startsAt: string }>(
  eventos: T[],
  ahora = Date.now()
): T | null {
  const fecha = (e: T) => Date.parse(e.startsAt);
  const enOrden = [...eventos].sort((a, b) => fecha(a) - fecha(b));
  return enOrden.find((e) => fecha(e) >= ahora - DIA) ?? enOrden.at(-1) ?? null;
}
