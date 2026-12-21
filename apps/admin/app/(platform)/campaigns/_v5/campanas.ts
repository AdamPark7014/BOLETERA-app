// Lógica pura de Campañas y descuentos (v5): lectura de lo que manda la API, qué botones lleva cada campaña y las
// validaciones del formulario. La API valida otra vez; esto solo ahorra un viaje y dice el error en español.
import { pesos } from '../../_listas/dinero.ts';
import { claveDiaMx, diaCorto, diaMesAnio, horaMx } from '../../_listas/fechas.ts';
import { numero, rec, texto } from '../../_listas/leer.ts';
import { campaignCodes, localInput, statusLabel, type Campaign } from '../campaign-types.ts';

export { campaignCodes, localInput, statusLabel, type Campaign };

export const TIPO_CAMPANA: Record<string, string> = {
  presale: 'Preventa',
  early_bird: 'Anticipada',
  loyalty: 'Lealtad',
};

export function tipoTexto(tipo: string): string {
  return TIPO_CAMPANA[tipo] ?? tipo;
}

export type EventoOpcion = {
  id: string;
  titulo: string;
  etiqueta: string;
  vende: boolean;
  /** Zona horaria del recinto del evento: en ella se leen y se escriben las fechas de sus campañas. */
  zona: string | null;
};

/** «Daniel Boaventura · sáb 27 feb 2027, 21:00»: varias funciones comparten título, la fecha las distingue. */
export function etiquetaEvento(titulo: string, empieza: string | null): string {
  const dia = claveDiaMx(empieza);
  if (!empieza || !dia) return titulo;
  return `${titulo} · ${diaCorto(dia)} ${dia.slice(0, 4)}, ${horaMx(empieza)}`;
}

export function leerEvento(raw: unknown): EventoOpcion | null {
  const f = rec(raw);
  const id = texto(f.id);
  const titulo = texto(f.title);
  if (!id || !titulo) return null;
  const estado = texto(f.status);
  return {
    id,
    titulo,
    etiqueta: etiquetaEvento(titulo, texto(f.startsAt)),
    vende: estado !== 'DRAFT' && estado !== 'CANCELLED',
    zona: texto(rec(f.venue).timezone) ?? texto(f.timezone),
  };
}

export function leerEventos(payload: unknown): EventoOpcion[] {
  return (Array.isArray(payload) ? payload : []).flatMap((x) => leerEvento(x) ?? []);
}

/** Un borrador no vende: la lista abre en el primer evento que sí. */
export function eventoInicial(
  eventos: readonly EventoOpcion[],
  actual: string | null
): string | null {
  if (actual && eventos.some((e) => e.id === actual)) return actual;
  return (eventos.find((e) => e.vende) ?? eventos[0])?.id ?? null;
}

export function leerCampana(raw: unknown): Campaign | null {
  const f = rec(raw);
  const id = texto(f.id);
  const name = texto(f.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    type: texto(f.type) ?? '—',
    status: texto(f.status) ?? 'DRAFT',
    startsAt: texto(f.startsAt),
    endsAt: texto(f.endsAt),
    allocation: numero(f.allocation) ?? 0,
    quantityPerUser: numero(f.quantityPerUser) ?? 1,
    discountType: texto(f.discountType) ?? 'percentage',
    discountValue: numero(f.discountValue) ?? 0,
    points: numero(f.points),
    codes: Array.isArray(f.codes) ? f.codes.flatMap((c) => texto(c) ?? []) : [],
    redeemed: numero(f.redeemed) ?? 0,
  };
}

export function leerCampanas(payload: unknown): Campaign[] {
  return (Array.isArray(payload) ? payload : []).flatMap((x) => leerCampana(x) ?? []);
}

/** «15 %» o «$200.00». */
export function descuentoTexto(tipo: string, valor: number): string {
  if (tipo === 'fixed') return pesos(valor);
  return `${valor.toLocaleString('es-MX', { maximumFractionDigits: 2 })} %`;
}

/** «25 nov 2026, 10:00» en hora de México. */
export function vigenciaTexto(iso: string | null | undefined): string {
  const dia = claveDiaMx(iso);
  return iso && dia ? `${diaMesAnio(dia)}, ${horaMx(iso)}` : '—';
}

// ------------------------------------------------------------------ lealtad

function positiva(valor: number | null): number | null {
  return valor != null && Number.isFinite(valor) && valor > 0 ? valor : null;
}

/** Misma lectura que el cobro: puntos, o si no vienen, el descuento. Cero no cuenta. */
function reglaLealtad(c: Campaign): { valor: number; tipo: 'percentage' | 'fixed' } | null {
  if (c.type !== 'loyalty') return null;
  const puntos = positiva(c.points);
  const descuento = positiva(c.discountValue);
  if (puntos === null && descuento === null) return null;
  if (descuento !== null)
    return { valor: descuento, tipo: c.discountType === 'percentage' ? 'percentage' : 'fixed' };
  return { valor: puntos as number, tipo: 'fixed' };
}

function cobrando(c: Campaign, ahora: Date): boolean {
  if (!reglaLealtad(c) || c.status !== 'ACTIVE') return false;
  return new Date(c.startsAt ?? '') <= ahora && new Date(c.endsAt ?? '') >= ahora;
}

export function tarjetaLealtad(
  campanas: readonly Campaign[],
  ahora = new Date()
): { valor: string; nota: string; apagado: boolean } {
  const reglas = campanas.flatMap((c) => {
    const r = reglaLealtad(c);
    return r ? [{ c, r }] : [];
  });
  if (reglas.length === 0)
    return { valor: 'Apagados', nota: 'sin programa de lealtad activo', apagado: true };
  const cobra = reglas.find((x) => cobrando(x.c, ahora));
  const elegida = cobra ?? reglas[0]!;
  const valor = descuentoTexto(elegida.r.tipo, elegida.r.valor);
  return cobra
    ? { valor, nota: 'Se descuenta al cobrar, por la misma vía que un código.', apagado: false }
    : { valor, nota: 'Sin efecto mientras la campaña no está activa.', apagado: false };
}

// ------------------------------------------------------------------ resumen y botones

export function resumirCampanas(campanas: readonly Campaign[], ahora = new Date()) {
  return {
    total: campanas.length,
    activas: campanas.filter((c) => statusLabel(c, ahora) === 'Activa').length,
    canjes: campanas.reduce((t, c) => t + c.redeemed, 0),
    codigos: campanas.reduce((t, c) => t + campaignCodes(c).length, 0),
  };
}

export type TonoCampana = 'ok' | 'warn' | 'gold' | 'neutral';

export function tonoEstado(etiqueta: string): TonoCampana {
  if (etiqueta === 'Activa') return 'ok';
  if (etiqueta === 'En pausa' || etiqueta === 'Vencida' || etiqueta === 'Programada') return 'warn';
  if (etiqueta === 'Borrador') return 'gold';
  return 'neutral';
}

export type BotonesCampana = {
  principal: 'publish' | 'pause' | 'resume' | null;
  editar: boolean;
  terminar: boolean;
  eliminar: boolean;
};

/** Publicar, pausar y reanudar se deshacen con un toque; terminar y eliminar piden confirmar. */
export function botonesDe(c: Pick<Campaign, 'status' | 'redeemed'>): BotonesCampana {
  const terminada = c.status === 'ENDED';
  return {
    principal:
      c.status === 'DRAFT'
        ? 'publish'
        : c.status === 'ACTIVE'
          ? 'pause'
          : c.status === 'PAUSED'
            ? 'resume'
            : null,
    editar: !terminada,
    terminar: c.status === 'ACTIVE' || c.status === 'PAUSED',
    eliminar: c.redeemed === 0 && (c.status === 'DRAFT' || terminada),
  };
}

/** Porcentaje de canjes sobre el cupo (0 si no hay cupo). */
export function avanceCupo(canjes: number, cupo: number): number {
  return cupo > 0 ? Math.min(100, (canjes / cupo) * 100) : 0;
}

// ------------------------------------------------------------------ formulario

export type Borrador = {
  nombre: string;
  tipo: 'presale' | 'early_bird';
  descuentoTipo: 'percentage' | 'fixed';
  descuento: string;
  cupo: number;
  porPersona: number;
  desde: string;
  hasta: string;
};

/**
 * `aCampo` convierte un instante al texto de un `datetime-local` en la zona del recinto del evento; sin él se usa
 * la del navegador (solo para pruebas y pantallas sin evento).
 */
export function borradorVacio(
  ahora = new Date(),
  aCampo: (fecha: Date) => string = localInput
): Borrador {
  return {
    nombre: '',
    tipo: 'presale',
    descuentoTipo: 'percentage',
    descuento: '10',
    cupo: 10,
    porPersona: 1,
    desde: aCampo(ahora),
    hasta: aCampo(new Date(ahora.getTime() + 30 * 24 * 60 * 60 * 1000)),
  };
}

/** Devuelve el primer problema en español, o null si se puede mandar. */
export function problemaDeBorrador(b: Borrador): string | null {
  const valor = Number(b.descuento);
  if (!Number.isFinite(valor) || valor < 0) return 'El valor del descuento no puede ser negativo.';
  if (b.descuentoTipo === 'percentage' && valor > 100) return 'Un porcentaje no pasa de 100.';
  // Los dos textos son hora del mismo recinto y tienen el mismo formato: se comparan tal cual.
  if (!b.desde || !b.hasta || b.hasta <= b.desde)
    return 'El fin tiene que ser posterior al inicio.';
  return null;
}

export type Edicion = {
  nombre: string;
  descuentoTipo: 'percentage' | 'fixed';
  descuento: string;
  cupo: string;
  porPersona: string;
  desde: string;
  hasta: string;
};

export function edicionDe(
  c: Campaign,
  aCampo: (iso: string) => string = (iso) => localInput(new Date(iso))
): Edicion {
  return {
    nombre: c.name,
    descuentoTipo: c.discountType === 'fixed' ? 'fixed' : 'percentage',
    descuento: String(c.discountValue),
    cupo: String(c.allocation),
    porPersona: String(c.quantityPerUser),
    desde: c.startsAt ? aCampo(c.startsAt) : '',
    hasta: c.endsAt ? aCampo(c.endsAt) : '',
  };
}

export function problemaDeEdicion(e: Edicion, canjes: number): string | null {
  const valor = Number(e.descuento);
  const cupo = Number(e.cupo);
  const porPersona = Number(e.porPersona);
  if (!e.nombre.trim()) return 'Ponle un nombre a la campaña.';
  if (!Number.isFinite(valor) || valor < 0) return 'El descuento no puede ser negativo.';
  if (e.descuentoTipo === 'percentage' && valor > 100) return 'Un porcentaje no pasa de 100.';
  if (!Number.isInteger(cupo) || cupo < 0 || cupo > 100) return 'El cupo va de 0 a 100 boletos.';
  if (cupo < canjes) return `Ya se usaron ${canjes}: el cupo no puede ser menor.`;
  if (!Number.isInteger(porPersona) || porPersona < 1)
    return 'Cada persona puede usarla al menos 1 vez.';
  if (!e.desde || !e.hasta || e.hasta <= e.desde)
    return 'El fin tiene que ser posterior al inicio.';
  return null;
}
