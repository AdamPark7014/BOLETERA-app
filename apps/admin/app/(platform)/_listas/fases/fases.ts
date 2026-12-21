// Lógica pura de Preventas y códigos (las fases de venta de un evento). Sin React ni paquetes del monorepo: las
// conversiones de zona horaria entran como funciones para poder probarlo con `node --test`.
import { numero, rec, texto } from '../leer.ts';

export const TIPOS = [
  { value: 'PRESALE', label: 'Preventa' },
  { value: 'MEMBERS', label: 'Socios' },
  { value: 'PUBLIC', label: 'Público' },
  { value: 'LAST_MINUTE', label: 'Último momento' },
  { value: 'DOOR', label: 'Puerta' },
] as const;

export const ESTADOS = [
  { value: 'SCHEDULED', label: 'Programada' },
  { value: 'ACTIVE', label: 'Activa' },
  { value: 'ENDED', label: 'Terminada' },
  { value: 'CANCELLED', label: 'Cancelada' },
] as const;

export const CANALES = [
  'WEB',
  'TAQUILLA',
  'API',
  'PHONE',
  'ADMIN',
  'PROMOTER',
  'COURTESY',
  'CORPORATE',
  'MOBILE',
  'INVITATION',
  'AFFILIATE',
  'VIP',
  'RESALE',
] as const;

export type Fase = {
  id: string;
  nueva: boolean;
  nombre: string;
  tipo: string;
  codigo: string;
  /** Hora local de la zona del evento, «YYYY-MM-DDTHH:mm» (lo que lee un `datetime-local`). */
  desde: string;
  hasta: string;
  estado: string;
  canales: string[];
  cupo: number | null;
  maximoPorOrden: number | null;
  descuento: number;
  prioridad: number;
  notas: string;
};

export function etiquetaDe(
  opciones: readonly { value: string; label: string }[],
  valor: string
): string {
  return opciones.find((o) => o.value === valor)?.label ?? valor;
}

export function cupoTexto(valor: number | null): string {
  return valor == null ? 'sin tope' : `${valor} %`;
}

export function canalesTexto(canales: readonly string[], nombre: (c: string) => string): string {
  return canales.length === 0 ? 'Todos' : canales.map(nombre).join(', ');
}

export function mismosCanales(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((c, i) => c === y[i]);
}

export function leerFase(raw: unknown, aLocal: (iso: string) => string): Fase | null {
  const f = rec(raw);
  const id = texto(f.id);
  const empieza = texto(f.startsAt);
  const termina = texto(f.endsAt);
  if (!id || !empieza || !termina) return null;
  return {
    id,
    nueva: false,
    nombre: texto(f.name) ?? '',
    tipo: texto(f.kind) ?? 'PUBLIC',
    codigo: texto(f.code) ?? '',
    desde: aLocal(empieza),
    hasta: aLocal(termina),
    estado: texto(f.status) ?? 'SCHEDULED',
    canales: Array.isArray(f.channels)
      ? f.channels.filter(
          (c): c is string => typeof c === 'string' && (CANALES as readonly string[]).includes(c)
        )
      : [],
    cupo: numero(f.allocationPercent),
    maximoPorOrden: numero(f.maxPerOrder),
    descuento: numero(f.discountPercent) ?? 0,
    prioridad: numero(f.priority) ?? 100,
    notas: texto(f.notes) ?? '',
  };
}

export function leerFases(payload: unknown, aLocal: (iso: string) => string): Fase[] {
  const lista = rec(payload).phases;
  return (Array.isArray(lista) ? lista : []).flatMap((x) => leerFase(x, aLocal) ?? []);
}

/** Una fase nueva: abre ahora y cierra al empezar el evento (o en una hora si el evento ya empezó). */
export function faseNueva(
  aLocal: (fecha: Date) => string,
  empiezaEvento: string | null,
  ahora: Date = new Date()
): Fase {
  const evento = empiezaEvento ? new Date(empiezaEvento).getTime() : Number.NaN;
  const yaEmpezo = Number.isFinite(evento) && evento <= ahora.getTime();
  const unaHora = new Date(ahora.getTime() + 60 * 60 * 1000);
  const fin = !yaEmpezo && Number.isFinite(evento) ? new Date(evento) : unaHora;
  const finSeguro = fin.getTime() > ahora.getTime() ? fin : unaHora;
  return {
    id: 'nueva',
    nueva: true,
    nombre: '',
    tipo: yaEmpezo ? 'DOOR' : 'PUBLIC',
    codigo: '',
    desde: aLocal(ahora),
    hasta: aLocal(finSeguro),
    estado: 'SCHEDULED',
    canales: [],
    cupo: null,
    maximoPorOrden: null,
    descuento: 0,
    prioridad: 100,
    notas: '',
  };
}

export function faseValida(f: Fase): boolean {
  if (!f.nombre.trim()) return false;
  if (!f.desde || !f.hasta) return false;
  if (f.hasta <= f.desde) return false;
  if (f.cupo != null && (f.cupo < 1 || f.cupo > 100)) return false;
  if (f.descuento < 0 || f.descuento > 100) return false;
  if (f.maximoPorOrden != null && f.maximoPorOrden < 1) return false;
  return true;
}

/** Solo viaja lo que cambió: guardar una fase no debe pisar lo que no tocaste. */
export function cambiosDeFase(
  f: Fase,
  base: Fase,
  aIso: (local: string) => string
): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  if (f.nombre.trim() !== base.nombre.trim()) c.name = f.nombre.trim();
  if (f.tipo !== base.tipo) c.kind = f.tipo;
  if ((f.codigo.trim() || null) !== (base.codigo.trim() || null)) c.code = f.codigo.trim() || null;
  if (f.desde !== base.desde) c.startsAt = aIso(f.desde);
  if (f.hasta !== base.hasta) c.endsAt = aIso(f.hasta);
  if (f.estado !== base.estado) c.status = f.estado;
  if (!mismosCanales(f.canales, base.canales)) c.channels = f.canales;
  if (f.cupo !== base.cupo) c.allocationPercent = f.cupo;
  if (f.maximoPorOrden !== base.maximoPorOrden) c.maxPerOrder = f.maximoPorOrden;
  if (f.descuento !== base.descuento) c.discountPercent = f.descuento;
  if (f.prioridad !== base.prioridad) c.priority = f.prioridad;
  if ((f.notas.trim() || null) !== (base.notas.trim() || null)) c.notes = f.notas.trim() || null;
  return c;
}

export function cuerpoDeFase(f: Fase, aIso: (local: string) => string): Record<string, unknown> {
  return {
    name: f.nombre.trim(),
    kind: f.tipo,
    code: f.codigo.trim() || null,
    startsAt: aIso(f.desde),
    endsAt: aIso(f.hasta),
    status: f.estado,
    channels: f.canales,
    allocationPercent: f.cupo,
    maxPerOrder: f.maximoPorOrden,
    discountPercent: f.descuento,
    priority: f.prioridad,
    notes: f.notas.trim() || null,
  };
}

/** Qué se cambió, en una línea para el aviso al guardar. */
export function lineaDeCambio(
  f: Fase,
  base: Fase | null,
  nombreCanal: (c: string) => string
): string {
  if (!base) return `Fase creada · ${f.nombre.trim()}`;
  const partes: string[] = [];
  if (f.nombre.trim() !== base.nombre.trim())
    partes.push(`Nombre de la fase: ${base.nombre} → ${f.nombre.trim()}`);
  if (f.tipo !== base.tipo)
    partes.push(`Tipo de fase: ${etiquetaDe(TIPOS, base.tipo)} → ${etiquetaDe(TIPOS, f.tipo)}`);
  if ((f.codigo.trim() || 'Ninguno') !== (base.codigo.trim() || 'Ninguno')) {
    partes.push(
      `Código de acceso: ${base.codigo.trim() || 'Ninguno'} → ${f.codigo.trim() || 'Ninguno'}`
    );
  }
  if (f.desde !== base.desde) partes.push('Inicio de la fase');
  if (f.hasta !== base.hasta) partes.push('Fin de la fase');
  if (f.estado !== base.estado) {
    partes.push(
      `Estado de la fase: ${etiquetaDe(ESTADOS, base.estado)} → ${etiquetaDe(ESTADOS, f.estado)}`
    );
  }
  if (!mismosCanales(f.canales, base.canales)) {
    partes.push(
      `Canales de la fase: ${canalesTexto(base.canales, nombreCanal)} → ${canalesTexto(f.canales, nombreCanal)}`
    );
  }
  if (f.cupo !== base.cupo)
    partes.push(`Cupo de la fase: ${cupoTexto(base.cupo)} → ${cupoTexto(f.cupo)}`);
  if (f.maximoPorOrden !== base.maximoPorOrden) {
    partes.push(
      `Máximo por orden en la fase: ${base.maximoPorOrden ?? 'El de la zona'} → ${f.maximoPorOrden ?? 'El de la zona'}`
    );
  }
  if (f.descuento !== base.descuento)
    partes.push(`Descuento de la fase: ${base.descuento} % → ${f.descuento} %`);
  if (f.prioridad !== base.prioridad) partes.push(`Prioridad: ${base.prioridad} → ${f.prioridad}`);
  if ((f.notas.trim() || '—') !== (base.notas.trim() || '—')) partes.push('Notas de la fase');
  return partes.join(' · ');
}

// ------------------------------------------------------------------ línea de tiempo

export type TramoLinea = {
  id: string;
  nombre: string;
  desde: number;
  hasta: number;
  estado: string;
};

export type TramoPintado = TramoLinea & { izquierda: number; ancho: number };

/**
 * Reparte el ancho de la barra por duración (con un mínimo para que una fase corta no desaparezca) y ubica «hoy».
 * Las fases canceladas no se pintan. `hoy` es null si cae fuera de la barra.
 */
export function lineaDeTiempo(
  tramos: readonly TramoLinea[],
  ahora: number
): { tramos: TramoPintado[]; hoy: number | null } {
  const vivos = tramos
    .filter((t) => t.estado !== 'CANCELLED' && t.hasta > t.desde)
    .sort((a, b) => a.desde - b.desde);
  if (vivos.length === 0) return { tramos: [], hoy: null };
  const inicio = vivos[0]!.desde;
  const fin = Math.max(...vivos.map((t) => t.hasta));
  const total = fin - inicio;
  const minimo = 4;
  const crudo = vivos.map((t) => Math.max(minimo, ((t.hasta - t.desde) / total) * 100));
  const suma = crudo.reduce((x, y) => x + y, 0);
  let acumulado = 0;
  const pintados = vivos.map((t, i) => {
    const ancho = (crudo[i]! / suma) * 100;
    const izquierda = acumulado;
    acumulado += ancho;
    return { ...t, izquierda, ancho };
  });
  let hoy: number | null = null;
  if (ahora >= inicio && ahora <= fin) {
    // «Hoy» se ubica dentro del tramo que lo contiene, en proporción a su propio ancho.
    const tramo =
      pintados.find((t) => ahora >= t.desde && ahora <= t.hasta) ?? pintados[pintados.length - 1]!;
    const dentro =
      tramo.hasta > tramo.desde ? (ahora - tramo.desde) / (tramo.hasta - tramo.desde) : 0;
    hoy = tramo.izquierda + tramo.ancho * Math.min(1, Math.max(0, dentro));
  }
  return { tramos: pintados, hoy };
}
