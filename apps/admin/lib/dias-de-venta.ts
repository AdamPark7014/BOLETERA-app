export type DiaVenta = { key: string; tickets: number; revenue: number; orders: number };

const MS_DIA = 86_400_000;

/** Los días con venta y los que hubo en medio en cero: sin ellos, dos semanas calladas se ven como un día. */
export function diasSeguidos(dias: readonly DiaVenta[], tope = 60, hasta?: string): DiaVenta[] {
  if (!dias.length) return [];
  const por = new Map(dias.map((d) => [d.key, d]));
  const claves = [...por.keys()].sort();
  const ultima = claves[claves.length - 1]!;
  // Hasta hoy: si la gráfica acabara en la última venta, una semana callada no se vería.
  const fin = Date.parse(`${hasta && hasta > ultima ? hasta : ultima}T12:00:00Z`);
  const inicio = Math.max(Date.parse(`${claves[0]}T12:00:00Z`), fin - (tope - 1) * MS_DIA);
  const salida: DiaVenta[] = [];
  for (let t = inicio; t <= fin; t += MS_DIA) {
    const key = new Date(t).toISOString().slice(0, 10);
    salida.push(por.get(key) ?? { key, tickets: 0, revenue: 0, orders: 0 });
  }
  return salida;
}

const DIA_MX = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' });

/** Hasta qué día llega la gráfica de un evento: hoy, o el día de la función si ya pasó. */
export function hastaCuando(empieza: string, ahora = Date.now()): string {
  const t = Date.parse(empieza);
  return DIA_MX.format(Number.isFinite(t) ? Math.min(t, ahora) : ahora);
}

export const fechaCorta = (dia: string) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${dia}T12:00:00Z`)
  );

export const fechaLarga = (dia: string) =>
  new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${dia}T12:00:00Z`));
