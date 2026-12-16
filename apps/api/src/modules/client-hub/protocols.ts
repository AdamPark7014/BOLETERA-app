/**
 * Protocolos de la sala (docs/SALAS-Y-ACCESOS.md §4): pasos que se marcan dentro del hilo. Catálogo en código para
 * que la IA solo pueda elegir uno de estos y nunca inventar pasos.
 */

export type ThreadTopic = 'AVANCE' | 'INCIDENCIA' | 'PREGUNTA' | 'PAGOS' | 'ACCESO' | 'AVISO';
export type ThreadPriority = 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';

export type Protocol = {
  key: string;
  title: string;
  topic: ThreadTopic;
  priority: ThreadPriority;
  steps: { key: string; label: string }[];
  /** Palabras que lo delatan (respaldo sin IA). Sin acentos y en minúsculas. */
  keywords: string[];
};

export const PROTOCOLS: Protocol[] = [
  {
    key: 'boleto-no-pasa',
    title: 'Boleto no pasa en puerta',
    topic: 'INCIDENCIA',
    priority: 'URGENTE',
    keywords: [
      'no pasa',
      'no lee',
      'rechaz',
      'qr',
      'escane',
      'puerta',
      'acceso denegado',
      'ya usado',
      'duplicado',
    ],
    steps: [
      { key: 'folio', label: 'Pedir folio o foto del boleto' },
      { key: 'buscar', label: 'Buscarlo en Puerta › Buscar' },
      { key: 'estado', label: 'Revisar estado: vendido, usado, transferido o reembolsado' },
      { key: 'decidir', label: 'Dejar pasar con registro manual o negar con motivo' },
      { key: 'cerrar', label: 'Avisar al punto y cerrar el hilo' },
    ],
  },
  {
    key: 'corte-no-cuadra',
    title: 'Corte de caja no cuadra',
    topic: 'PAGOS',
    priority: 'ALTA',
    keywords: [
      'corte',
      'caja',
      'no cuadra',
      'faltante',
      'sobrante',
      'efectivo',
      'diferencia',
      'arqueo',
    ],
    steps: [
      { key: 'turno', label: 'Identificar turno y cajero' },
      { key: 'contado', label: 'Pedir conteo físico por denominación' },
      { key: 'sistema', label: 'Comparar con el corte del sistema' },
      { key: 'anulaciones', label: 'Revisar anulaciones y reimpresiones del turno' },
      { key: 'acta', label: 'Registrar diferencia y firma del supervisor' },
    ],
  },
  {
    key: 'liquidacion',
    title: 'Liquidación o estado de cuenta',
    topic: 'PAGOS',
    priority: 'NORMAL',
    keywords: [
      'liquidacion',
      'estado de cuenta',
      'deposito',
      'pago al promotor',
      'cuando me pagan',
      'transferencia',
      'factura',
      'neto',
    ],
    steps: [
      { key: 'evento', label: 'Confirmar evento y periodo' },
      { key: 'estado', label: 'Compartir estado de cuenta del evento' },
      { key: 'retenciones', label: 'Explicar reserva, comisiones y retenciones' },
      { key: 'fecha', label: 'Dar fecha de depósito' },
    ],
  },
  {
    key: 'cambio-precio-zona',
    title: 'Cambio de precio o zona',
    topic: 'PREGUNTA',
    priority: 'NORMAL',
    keywords: ['precio', 'zona', 'subir', 'bajar', 'preventa', 'cambiar', 'nueva zona', 'tarifa'],
    steps: [
      { key: 'pedido', label: 'Confirmar por escrito el cambio exacto' },
      { key: 'impacto', label: 'Revisar boletos ya vendidos en esa zona' },
      { key: 'aplicar', label: 'Aplicar en Precios e Inventario' },
      { key: 'verificar', label: 'Verificar en la tienda y avisar' },
    ],
  },
  {
    key: 'reembolso',
    title: 'Reembolso o cancelación',
    topic: 'PAGOS',
    priority: 'ALTA',
    keywords: ['reembolso', 'devolucion', 'cancel', 'pospon', 'reprogram', 'regresar dinero'],
    steps: [
      { key: 'alcance', label: 'Definir alcance: una orden, una función o el evento' },
      { key: 'politica', label: 'Confirmar política y quién absorbe cargos' },
      { key: 'aviso', label: 'Preparar aviso a compradores' },
      { key: 'ejecutar', label: 'Ejecutar en Por reembolsar' },
    ],
  },
  {
    key: 'acceso-bloqueado',
    title: 'Acceso bloqueado o contraseña',
    topic: 'ACCESO',
    priority: 'ALTA',
    keywords: [
      'contrasena',
      'password',
      'no puedo entrar',
      'bloquead',
      'acceso',
      'usuario',
      'olvide',
      'login',
    ],
    steps: [
      { key: 'cuenta', label: 'Identificar la cuenta y la sucursal' },
      { key: 'estado', label: 'Revisar si está deshabilitada' },
      { key: 'restablecer', label: 'Habilitar o restablecer la contraseña' },
      { key: 'confirmar', label: 'Confirmar que ya entra' },
    ],
  },
];

export function protocolByKey(key: string | null | undefined): Protocol | undefined {
  return key ? PROTOCOLS.find((p) => p.key === key) : undefined;
}

export type ProtocolStep = {
  key: string;
  label: string;
  done: boolean;
  doneById?: string | null;
  doneAt?: string | null;
};

export function stepsFor(key: string): ProtocolStep[] {
  return (protocolByKey(key)?.steps ?? []).map((s) => ({ ...s, done: false }));
}

/** Minúsculas y sin acentos, para comparar palabras. */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const URGENT = [
  'urgente',
  'ahorita',
  'fila',
  'no avanza',
  'caido',
  'se cayo',
  'no funciona',
  'todos',
];
const PROGRESS = ['avance', 'listo', 'quedo', 'terminamos', 'instalad', 'ya esta'];
const NOTICE = ['aviso', 'recordatorio', 'atencion a todos'];

export type Routing = {
  topic: ThreadTopic;
  priority: ThreadPriority;
  title: string;
  protocolKey: string | null;
  source: 'ia' | 'reglas';
};

/** Respaldo sin IA: tema, prioridad, título y protocolo por palabras clave. */
export function routeByKeywords(text: string): Routing {
  const t = fold(text);
  let best: { p: Protocol; score: number } | null = null;
  for (const p of PROTOCOLS) {
    const score = p.keywords.reduce((n, k) => n + (t.includes(k) ? 1 : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { p, score };
  }
  const urgent = URGENT.some((k) => new RegExp(`(^|\\W)${k}(\\W|$)`).test(t));
  if (best) {
    const priority: ThreadPriority =
      urgent && best.p.priority !== 'URGENTE' ? 'URGENTE' : best.p.priority;
    return {
      topic: best.p.topic,
      priority,
      title: titleFrom(text),
      protocolKey: best.p.key,
      source: 'reglas',
    };
  }
  const topic: ThreadTopic = NOTICE.some((k) => t.includes(k))
    ? 'AVISO'
    : PROGRESS.some((k) => t.includes(k))
      ? 'AVANCE'
      : 'PREGUNTA';
  return {
    topic,
    priority: urgent ? 'ALTA' : topic === 'AVANCE' ? 'BAJA' : 'NORMAL',
    title: titleFrom(text),
    protocolKey: null,
    source: 'reglas',
  };
}

/** Primera frase, sin saltos, máximo 80 caracteres. */
export function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const first = clean.split(/(?<=[.!?¿?])\s/)[0] ?? clean;
  const base = first.length >= 8 ? first : clean;
  return base.length > 80 ? `${base.slice(0, 77).trimEnd()}…` : base || 'Nuevo hilo';
}
