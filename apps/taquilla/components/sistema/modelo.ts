import type { MutableRefObject, Ref } from 'react';
import type { PosMapData } from '@/components/PosSeatMap';
import type { FuncionV5 } from '@/components/v5/FuncionesV5';
import type { Etapa, PayMethod, PosBuyerType } from '@/components/v5/tipos-venta';
import type { CashState } from '@/lib/cash';
import type { VentaCongelada } from '@/lib/cobro-terminal';
import type { OrderableOffer } from '@/lib/offer-order';
import type { PosReceipt, posCheckout } from '@/lib/pos';

export type RespuestaDeVenta = Awaited<ReturnType<typeof posCheckout>>;

/** Lo que la pantalla Cobrar tiene a la vista; se congela con la venta para enseñarlo igual. */
export type VistaDeCobro = Pick<VentaCongelada, 'lugares' | 'cartel' | 'desglose'>;

/** La venta congelada de la caja y lo que su pantalla le avisa (`CobroTerminal.tsx`). */
export type TerminalDeCobro = {
  congelada: VentaCongelada | null;
  vista: MutableRefObject<VistaDeCobro | null>;
  alRecuperar: (v: VentaCongelada) => void;
  /** «Ya cobré»: ya quedó guardado; va camino al servidor. */
  alEnviar: (v: VentaCongelada) => void;
  alNoPasar: () => void;
  alSubir: (v: VentaCongelada) => void;
  alVender: (v: VentaCongelada, respuesta: RespuestaDeVenta) => void;
  /** La venta murió (por devolver o sin boleto): la caja se limpia. */
  alSoltar: () => void;
  /** Anotada para el gerente: la caja sigue vendiendo y los lugares no se sueltan. */
  alAnotar: () => void;
};

/**
 * Lo que la venta le presta a las pantallas del sistema único. La regla de negocio (apartados, cobro, sin red,
 * cortesía, terminal) sigue en `app/venta/page.tsx`; aquí solo se dibuja y se avisa lo que se tocó.
 */
export type ModeloVenta = {
  etapa: Etapa;

  // función
  eventos: readonly FuncionV5[];
  cargandoEventos: boolean;
  filtradas: readonly FuncionV5[];
  filtro: string;
  onFiltro: (v: string) => void;
  filtroRef: Ref<HTMLInputElement>;
  onElegirEvento: (e: FuncionV5) => void;
  evento: FuncionV5 | null;
  cuando: (e: FuncionV5) => string;
  onCambiarFuncion: () => void;

  // zonas y plano
  ofertas: readonly OrderableOffer[];
  oferta: OrderableOffer | null;
  /** Elegir una zona es una acción: con «Mejor disponible» aparta los mejores lugares de ella. */
  onElegirZona: (offerId: string) => void;
  /** La zona que ya está elegida: solo pasar a sus butacas. */
  onVerButacas: () => void;
  mapData: PosMapData | null;
  hayPlano: boolean;
  /** El cajero elige butaca por butaca (si no, «Mejor disponible»). */
  enButacas: boolean;
  /** Butacas marcadas: las elegidas, las apartadas para esta venta o las sugeridas. */
  elegidas: readonly string[];
  onButaca: (seatId: string, offerId?: string) => void;
  onQuitarButaca: (seatId: string) => void;
  /** Alterna «Mejor disponible» ↔ butaca por butaca (tecla M). */
  onModo: () => void;

  // cantidad y «Mejor disponible»
  cantidad: number;
  onCantidad: (n: number) => void;
  precio: number;
  asignan: string | null;
  sugerido: boolean;
  avisoLugares: string | null;
  onAvisoVisto: () => void;

  // apartado
  reloj: string | null;
  apartados: number;
  avisoApartado: { texto: string; renovable: boolean } | null;
  renovando: boolean;
  onRenovar: () => void;
  lugarPerdido: boolean;
  preguntaSoltar: boolean;
  onSoltarUltimo: () => void;
  onSeguirCobrando: () => void;

  // importes: siempre los del servidor
  total: number;
  /** Aún no llega la cotización de esta forma de pago. */
  cotizando: boolean;
  /** Total de cada forma de pago (`methodTotals` del servidor, solo con precios por método): se enseña tal cual. */
  totalesPorMetodo?: Partial<Record<'CASH' | 'CARD', string>>;
  subtotal: number;
  extras: readonly { label: string; amount: number }[];

  // tipos de comprador, datos y descuento
  tipos: readonly PosBuyerType[];
  tipoCant: Readonly<Record<string, number>>;
  onTipo: (id: string, n: number) => void;
  tipoError: string | null;
  compradorAbierto: boolean;
  onComprador: () => void;
  nombre: string;
  correo: string;
  telefono: string;
  onNombre: (v: string) => void;
  onCorreo: (v: string) => void;
  onTelefono: (v: string) => void;
  descuentoAbierto: boolean;
  codigo: string;
  onCodigo: (v: string) => void;
  onDescuento: () => void;

  // cobro
  metodo: PayMethod;
  onMetodo: (m: PayMethod) => void;
  recibido: string;
  onRecibido: (v: string) => void;
  efectivo: CashState;
  billetes: readonly number[];
  onTecla: (k: string) => void;
  /** Pago mixto: cuánto va en efectivo; el resto, a la terminal. El reparto y el cambio los calcula la venta. */
  mixto: {
    parte: string;
    onParte: (v: string) => void;
    tarjeta: number;
    error: string | null;
    /** Lo recibido y el cambio de la parte en efectivo. */
    efectivo: CashState;
    /** La cifra a la que va el teclado de la pantalla. */
    en: 'parte' | 'recibido';
    onEn: (en: 'parte' | 'recibido') => void;
  };
  autorizada: boolean;
  motivo: string;
  onMotivo: (v: string) => void;
  /** Tarjeta o mixto: antes de la terminal se confirma el total. */
  porConfirmarTotal: boolean;
  /** Se está apartando y ensayando la venta: nada se puede cambiar. */
  confirmando: boolean;
  /** El ensayo dio otra cifra que la que estaba a la vista. */
  cambioDeTotal: { antes: number; ahora: number } | null;
  /** La terminal no aprobó el cobro anterior de esta misma venta. */
  noPaso: boolean;
  terminal: TerminalDeCobro;
  /** Sin señal con tarjeta o mixto: se avisa y no se cobra. */
  tarjetaSinRed: boolean;
  puedeCobrar: boolean;
  razon: string | null;
  cobrando: boolean;
  onCobrar: () => void;
  onVolverALugares: () => void;

  // hecho
  recibo: PosReceipt | null;
  compradorRecibo?: { email?: string; phone?: string };
  folio: string | null;
  ultimaVenta: string | null;
  onNueva: () => void;
  onImprimir: () => void;

  // avisos
  sinRed: boolean;
  sinTurno: boolean;
  onAbrirTurno: () => void;
  avisoReintento: string | null;
  onEntendido: () => void;
  cobroSinCerrar: boolean;
  onRevisar: () => void;
  toast: string | null;
};
