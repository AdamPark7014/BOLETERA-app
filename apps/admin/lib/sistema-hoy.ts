/**
 * Cuentas de la pantalla «Hoy» del sistema único: qué espera una decisión, cómo va cada evento y la curva de
 * ventas. Sin dependencias ni red, para probarlo solo.
 */

export type OrdenPendiente = {
  id: string;
  quien: string;
  evento: string;
  canal: string;
  boletos: number;
  monto: number | null;
  desde: string;
};

export type Reembolso = {
  id: string;
  ordenId: string | null;
  quien: string;
  evento: string;
  monto: number;
  desde: string;
};

/** Aviso de las métricas (inventario, fraude…); el ritmo de venta no entra: se ve en cada evento. */
export type AlertaZona = {
  id: string;
  titulo: string;
  nombre: string;
  /** El evento de la zona: sin él, «Agotado: General» no dice de cuál. */
  evento?: string;
  /** Cuándo es, si solo una función por venir se llama así. */
  empieza?: string;
  href: string;
  icono?: Decision['icono'];
};

/** Evento publicado que aún no pasa, con lo que se necesita para saber si hoy abre puertas sin haber vendido. */
export type EventoDeHoy = {
  id: string;
  title: string;
  startsAt: string;
  capacidad: number;
  vendidos: number;
  publicado: boolean;
};

export type Decision = {
  clave: string;
  tipo: 'sin_boletos' | 'reembolso' | 'sin_red' | 'pagos' | 'aviso' | 'cajas' | 'cuenta';
  icono:
    | 'a_sinboletos'
    | 'reembolsos'
    | 'a_atorados'
    | 'a_contracargos'
    | 'recintos'
    | 'eventos'
    | 'aforo'
    | 'liquidaciones'
    | 'taquilla';
  titulo: string;
  detalle: string;
  monto: number | null;
  desde: string | null;
  href: string;
  /** Cuántas cosas representa la fila (suma del «N cosas esperan tu decisión»). */
  cuenta: number;
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const txt = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

/** `GET /admin/orders?…` → filas y total. */
export function leerOrdenes(respuesta: unknown): { filas: OrdenPendiente[]; total: number } {
  const r = obj(respuesta);
  const filas = (Array.isArray(r.data) ? r.data : []).flatMap((cruda) => {
    const o = obj(cruda);
    const id = txt(o.id);
    if (!id) return [];
    return [
      {
        id,
        quien: txt(o.buyerName) || 'Comprador sin nombre',
        evento: txt(obj(o.event).title),
        canal: txt(o.channel),
        boletos: num(o.ticketCount) ?? 0,
        monto: num(o.chargedAmount) ?? num(o.expectedAmount),
        desde: txt(o.createdAt),
      },
    ];
  });
  return { filas, total: num(r.total) ?? filas.length };
}

/** `GET /organization/:id` → si no hay ningún dato de la cuenta de depósito. Sin respuesta legible no se afirma. */
export function leerFaltaCuenta(respuesta: unknown): boolean {
  const r = obj(respuesta);
  const o = r.data ? obj(r.data) : r;
  if (!txt(o.name)) return false;
  return !txt(o.bankAccountName) && !txt(o.bankCode) && !txt(o.bankAccountNumber);
}

/** `GET /taquilla/sessions/open` → cuándo abrió cada caja. */
export function leerCajasAbiertas(respuesta: unknown): string[] {
  const lista = Array.isArray(respuesta) ? respuesta : obj(respuesta).data;
  return (Array.isArray(lista) ? lista : [])
    .map((c) => txt(obj(c).startedAt))
    .filter((d) => Number.isFinite(Date.parse(d)));
}

/** `GET /payments/refunds?status=PENDING` → filas. */
export function leerReembolsos(respuesta: unknown): { filas: Reembolso[]; hayMas: boolean } {
  const r = obj(respuesta);
  const filas = (Array.isArray(r.data) ? r.data : []).flatMap((cruda) => {
    const f = obj(cruda);
    const id = txt(f.id);
    if (!id) return [];
    const orden = obj(f.order);
    return [
      {
        id,
        ordenId: txt(orden.id) || null,
        quien: txt(orden.buyerName) || 'Comprador sin nombre',
        evento: txt(obj(orden.event).title),
        monto: num(f.amount) ?? 0,
        desde: txt(f.requestedAt),
      },
    ];
  });
  return { filas, hayMas: r.hasMore === true };
}

const CANAL: Record<string, string> = {
  WEB: 'en la web',
  MOBILE: 'en la app',
  APP: 'en la app',
  TAQUILLA: 'en taquilla',
  PHONE: 'por teléfono',
};

const boletos = (n: number) => `${n} ${n === 1 ? 'boleto' : 'boletos'}`;

const juntar = (partes: (string | null | undefined)[]) => partes.filter(Boolean).join(' · ');

function nombres(lista: readonly string[], total: number): string {
  const dos = lista.slice(0, 2);
  const resto = total - dos.length;
  if (resto > 0) return `${dos.join(', ')} y ${resto} más`;
  return dos.join(' y ');
}

/**
 * La lista de decisiones, en orden: primero el dinero cobrado sin boleto, luego los reembolsos pedidos (el más
 * viejo arriba), las ventas sin red, los pagos sin confirmar, las zonas que se agotan y la cuenta de
 * depósito sin configurar.
 */
export function armarDecisiones(entrada: {
  porReembolsar: { filas: OrdenPendiente[]; total: number };
  reembolsos: { filas: Reembolso[]; hayMas: boolean };
  sinRed: number;
  sinConfirmar: { filas: OrdenPendiente[]; total: number };
  zonas: readonly AlertaZona[];
  eventos?: readonly EventoDeHoy[];
  faltaCuenta?: boolean;
  /** Cuándo abrió cada caja que sigue abierta. */
  cajas?: readonly string[];
  ahora?: number;
}): { filas: Decision[]; total: number } {
  const { porReembolsar, reembolsos, sinRed, sinConfirmar, zonas, faltaCuenta } = entrada;
  // Quien lleva más esperando su boleto va primero.
  const cobradas = [...porReembolsar.filas].sort((a, b) => a.desde.localeCompare(b.desde));
  const filas: Decision[] = cobradas.map((o) => ({
    clave: `sb-${o.id}`,
    tipo: 'sin_boletos',
    icono: 'a_sinboletos',
    titulo: `${o.quien} pagó y no recibió boletos`,
    detalle: juntar([
      o.boletos ? `${boletos(o.boletos)} de ${o.evento}` : o.evento,
      CANAL[o.canal] ? `comprados ${CANAL[o.canal]}` : null,
    ]),
    monto: o.monto,
    desde: o.desde || null,
    href: `/orders/${o.id}`,
    cuenta: 1,
  }));
  const demas = porReembolsar.total - porReembolsar.filas.length;
  if (demas > 0) {
    filas.push({
      clave: 'sb-mas',
      tipo: 'sin_boletos',
      icono: 'a_sinboletos',
      titulo: `${demas} más cobradas sin boleto`,
      detalle: 'Ver la lista completa',
      monto: null,
      desde: null,
      href: '/orders?estado=PENDING_REFUND',
      cuenta: demas,
    });
  }
  for (const r of [...reembolsos.filas].sort((a, b) => a.desde.localeCompare(b.desde))) {
    filas.push({
      clave: `re-${r.id}`,
      tipo: 'reembolso',
      icono: 'reembolsos',
      titulo: `Reembolso · ${r.quien}`,
      detalle: r.evento,
      monto: r.monto,
      desde: r.desde || null,
      href: r.ordenId ? `/orders/${r.ordenId}` : '/orders/refunds',
      cuenta: 1,
    });
  }
  if (reembolsos.hayMas) {
    filas.push({
      clave: 're-mas',
      tipo: 'reembolso',
      icono: 'reembolsos',
      titulo: 'Hay más reembolsos pedidos',
      detalle: 'Ver la cola completa',
      monto: null,
      desde: null,
      href: '/orders/refunds',
      cuenta: 0,
    });
  }
  // Lo que abre hoy sin un solo boleto vendido: es lo único del ritmo que ya no puede esperar.
  const sinVender = (entrada.eventos ?? []).filter(
    (e) => e.publicado && e.vendidos <= 0 && diasPara(e.startsAt, entrada.ahora ?? Date.now()) === 0
  );
  if (sinVender.length) {
    const uno = sinVender.length === 1 ? sinVender[0]! : null;
    filas.push({
      clave: 'hoy-sin-vender',
      tipo: 'aviso',
      icono: 'eventos',
      titulo: uno
        ? `${uno.title} es hoy y no ha vendido`
        : `${sinVender.length} eventos de hoy no han vendido`,
      detalle: uno
        ? `${HORA_MX.format(Date.parse(uno.startsAt))} h · 0 de ${uno.capacidad.toLocaleString('es-MX')} boletos`
        : nombres(
            // «Artista · Gira»: con varios basta el artista.
            sinVender.map((e) => e.title.split(' · ')[0]!),
            sinVender.length
          ),
      monto: null,
      desde: null,
      href: uno ? `/events/${uno.id}` : '/events',
      cuenta: 1,
    });
  }
  if (sinRed > 0) {
    filas.push({
      clave: 'sin-red',
      tipo: 'sin_red',
      icono: 'a_atorados',
      titulo: `${sinRed} ${sinRed === 1 ? 'venta sin red' : 'ventas sin red'} por revisar`,
      detalle: 'Cobradas en taquilla sin conexión',
      monto: null,
      desde: null,
      href: '/taquilla#sin-red',
      cuenta: sinRed,
    });
  }
  if (sinConfirmar.total > 0) {
    const completas = sinConfirmar.filas.length >= sinConfirmar.total;
    const masViejo = sinConfirmar.filas.map((o) => o.desde).sort()[0] ?? null;
    filas.push({
      clave: 'pagos',
      tipo: 'pagos',
      icono: 'a_atorados',
      titulo:
        sinConfirmar.total === 1
          ? `Pago de ${sinConfirmar.filas[0]?.quien ?? 'un comprador'} sin confirmar`
          : `${sinConfirmar.total} pagos sin confirmar`,
      detalle:
        sinConfirmar.total === 1
          ? (sinConfirmar.filas[0]?.evento ?? '')
          : nombres([...new Set(sinConfirmar.filas.map((o) => o.quien))], sinConfirmar.total),
      monto: completas ? sinConfirmar.filas.reduce((s, o) => s + (o.monto ?? 0), 0) : null,
      desde: masViejo,
      href: '/orders?estado=PENDING',
      cuenta: sinConfirmar.total,
    });
  }
  // Los avisos se juntan por tipo: «3 zonas agotadas» en vez de tres filas casi iguales.
  const porTitulo = new Map<string, AlertaZona[]>();
  for (const z of zonas) {
    const lista = porTitulo.get(z.titulo);
    if (lista) lista.push(z);
    else porTitulo.set(z.titulo, [z]);
  }
  for (const [titulo, lista] of porTitulo) {
    const una = lista.length === 1 ? lista[0]! : null;
    // Con varias zonas se dicen los eventos, sin repetirlos: los nombres completos llenaban media pantalla.
    const deEventos = [
      ...new Set(lista.flatMap((z) => (z.evento ? [z.evento.split(/ — | · /)[0]!] : []))),
    ];
    filas.push({
      clave: `aviso-${titulo}`,
      tipo: 'aviso',
      icono: lista[0]!.icono ?? 'recintos',
      titulo: una ? `${titulo}: ${una.nombre}` : `${titulo}: ${lista.length} zonas`,
      detalle: una
        ? [una.evento || 'Revisar el evento', una.empieza ? cuandoEs(una.empieza) : '']
            .filter(Boolean)
            .join(' · ')
        : deEventos.length
          ? nombres(deEventos, deEventos.length)
          : nombres(
              lista.map((z) => z.nombre),
              lista.length
            ),
      monto: null,
      desde: null,
      href: una ? una.href : '/analytics',
      cuenta: 1,
    });
  }
  // Un turno que lleva más de un día abierto es un corte que nadie hizo: su efectivo no se ha contado.
  const hoy = entrada.ahora ?? Date.now();
  const olvidadas = (entrada.cajas ?? [])
    .filter((c) => hoy - Date.parse(c) >= 86_400_000)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  if (olvidadas.length) {
    filas.push({
      clave: 'cajas',
      tipo: 'cajas',
      icono: 'taquilla',
      titulo:
        olvidadas.length === 1
          ? 'Una caja sigue abierta sin corte'
          : `${olvidadas.length} cajas siguen abiertas sin corte`,
      detalle: 'Falta contar su efectivo',
      monto: null,
      desde: olvidadas[0]!,
      href: '/taquilla',
      cuenta: 1,
    });
  }
  // Al final: no es de hoy, pero sin la cuenta no hay a dónde depositar lo vendido.
  if (faltaCuenta) {
    filas.push({
      clave: 'cuenta-deposito',
      tipo: 'cuenta',
      icono: 'liquidaciones',
      titulo: 'Falta la cuenta de depósito',
      detalle: 'Sin ella no se pueden depositar las liquidaciones',
      monto: null,
      desde: null,
      href: '/settings/payments',
      cuenta: 1,
    });
  }
  return { filas, total: filas.reduce((s, f) => s + f.cuenta, 0) };
}

/** «hace 45 min», «hace 2 h», «hace 3 días». */
export function haceCuanto(iso: string | null, ahora = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((ahora - t) / 60_000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

/** Dos días o más esperando: se marca en ámbar. */
export function yaEsViejo(iso: string | null, ahora = Date.now()): boolean {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && ahora - t >= 48 * 3_600_000;
}

export type Ritmo = {
  texto: string;
  tono: 'ok' | 'info' | 'warn' | 'bad' | 'gris';
  esperado: number | null;
};

const DIA_MX = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' });
const HORA_MX = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** Con una semana o menos ya no hay tiempo de esperar a que el ritmo se corrija solo. */
const DIAS_CERCA = 7;
/** «Urge» solo para hoy, mañana y pasado: si todo urge, nada se distingue. */
const DIAS_URGENTE = 2;

/** Días de calendario (hora de México) que faltan para la función; 0 = hoy. */
export function diasPara(iso: string, ahora: number): number {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return Math.round((Date.parse(DIA_MX.format(t)) - Date.parse(DIA_MX.format(ahora))) / 86_400_000);
}

/**
 * La palabra y el color del avance de un evento, con los mismos cortes que las alertas del API. Sin ventas
 * no hay verde ni azul; con ventas y sin con qué comparar dice «En venta», del mismo verde que en la ficha. El rojo se
 * guarda para lo que ya no espera: va muy abajo y la función es hoy, mañana o pasado, o es esta semana y le falta la mitad
 * del aforo contra lo que debería llevar. Con más tiempo, ámbar.
 */
export function ritmoDe(
  fila: { paceDelta: number; expectedPace: number; grossRevenue?: number } | undefined,
  publicado: boolean,
  evento: { vendidos: number; empieza: string; capacidad?: number },
  ahora = Date.now()
): Ritmo {
  if (!publicado) return { texto: 'Sin publicar', tono: 'gris', esperado: null };
  const esperado =
    fila && fila.expectedPace > 0 ? Math.round(Math.min(1, fila.expectedPace) * 100) : null;
  // Sin un lugar libre ya no hay ritmo que cuidar.
  if (evento.capacidad && evento.vendidos >= evento.capacidad)
    return { texto: 'Agotado', tono: 'ok', esperado: null };
  const dias = diasPara(evento.empieza, ahora);
  if (evento.vendidos <= 0) {
    // Hay dinero y ningún boleto: decir «Sin ventas» sería mentira; se revisa.
    if ((fila?.grossRevenue ?? 0) > 0)
      return { texto: 'Cobrado sin boletos', tono: 'bad', esperado };
    // Ni un boleto y ya debía llevar la mitad: no puede verse más tranquilo que otro que sí vendió algo.
    if (dias <= DIAS_URGENTE || (dias <= DIAS_CERCA && (esperado ?? 0) >= 50))
      return { texto: 'Urge vender', tono: 'bad', esperado };
    if (dias <= DIAS_CERCA && (esperado ?? 0) >= 30)
      return { texto: 'Sin ventas aún', tono: 'warn', esperado };
    return { texto: 'Sin ventas aún', tono: (esperado ?? 0) >= 10 ? 'warn' : 'gris', esperado };
  }
  if (!fila || esperado == null) return { texto: 'En venta', tono: 'ok', esperado: null };
  const desvio = Math.round(fila.paceDelta * 100);
  if ((desvio <= -30 && dias <= DIAS_URGENTE) || (desvio <= -50 && dias <= DIAS_CERCA))
    return { texto: 'Urge vender', tono: 'bad', esperado };
  // Al principio de la venta diez puntos son demasiados: llevar 15 % de un 23 % esperado ya es ir atrás.
  const muyAtras = desvio <= -5 && desvio <= -esperado * 0.25;
  if (desvio <= -10 || muyAtras) return { texto: 'Va lento', tono: 'warn', esperado };
  if (desvio >= 5) return { texto: 'Adelantado', tono: 'ok', esperado };
  return { texto: 'Al corriente', tono: 'info', esperado };
}

const CUANDO_ES = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const cuandoEs = (iso: string) =>
  CUANDO_ES.format(new Date(iso)).replace(/[.,]/g, '').replace(' de ', ' ');

/** El evento de un aviso y su fecha: con dos funciones del mismo nombre no se adivina cuál es. */
export function eventoConFecha(
  evento: string,
  eventos: readonly { title: string; startsAt: string }[]
): { evento: string; empieza?: string } {
  const suyos = eventos.filter((e) => e.title === evento);
  return suyos.length === 1 ? { evento, empieza: suyos[0]!.startsAt } : { evento };
}

/** «9 días» de una venta que sigue pendiente; el primer día no dice nada, es lo normal. */
export function llevaPendiente(estado: string, creada: string | null, ahora: number): string {
  if (!/^PENDING/.test(estado.toUpperCase()) || !creada) return '';
  const dias = Math.floor((ahora - Date.parse(creada)) / 86_400_000);
  return dias >= 1 ? `${dias} ${dias === 1 ? 'día' : 'días'}` : '';
}

/** Suma corrida de la serie. */
export function acumular(puntos: readonly { value: number }[]): number[] {
  let suma = 0;
  return puntos.map((p) => (suma += p.value));
}

/** Trazo SVG de una serie que ocupa `n` lugares del ancho (la de hoy se corta en la hora actual). */
export function trazo(
  valores: readonly number[],
  n: number,
  tope: number,
  ancho: number,
  alto: number,
  margen = 6
): { d: string; fin: { x: number; y: number } | null } {
  if (!valores.length || n < 1) return { d: '', fin: null };
  const x = (i: number) => margen + (i / Math.max(1, n - 1)) * (ancho - 2 * margen);
  const y = (v: number) => alto - margen - (v / (tope || 1)) * (alto - 2 * margen);
  const puntos = valores.map((v, i) => ({ x: x(i), y: y(v) }));
  const d = puntos.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  return { d, fin: puntos.at(-1) ?? null };
}
