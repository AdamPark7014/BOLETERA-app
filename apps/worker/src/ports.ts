/**
 * Lo MÍNIMO que cada job necesita de la base y del reloj.
 *
 * Los jobs no importan `@boletera/database`: importan estas formas. Así un test
 * puede ejercitar el barrido de holds con un doble en memoria, sin Postgres ni
 * cliente de Prisma generado — que es la razón por la que el worker no tenía un
 * solo test. `index.ts` es el único que conoce el `prisma` de verdad, y encaja
 * aquí de forma estructural.
 */

/** Un hold vencido tal y como lo devuelve el `UPDATE ... RETURNING` del barrido. */
export type ExpiredHold = {
  id: string;
  eventId: string;
  seatId: string | null;
  offerId: string | null;
  quantity: number;
};

/** Función de plantilla etiquetada, igual que `$queryRaw` / `$executeRaw`. */
export type TaggedQuery = <T = unknown>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T>;

/** Cliente dentro de una transacción: sólo lo que usa el barrido. */
export type SweepTx = {
  $queryRaw: TaggedQuery;
  $executeRaw: TaggedQuery;
  ticket: {
    updateMany(args: {
      where: { eventId: string; seatId: { in: string[] }; status: string };
      data: { status: string };
    }): Promise<{ count: number }>;
  };
};

/** Cliente de base que necesita el job de holds. */
export type HoldsDb = {
  $transaction<T>(
    fn: (tx: SweepTx) => Promise<T>,
    options?: { timeout?: number; maxWait?: number }
  ): Promise<T>;
};

/** Una moneda del resumen de liquidaciones pendientes. */
export type PayoutGroup = {
  currency: string;
  _count: number;
  _sum: { netAmount: unknown };
};

/** Cliente de base que necesita el job de liquidaciones. */
export type PayoutsDb = {
  promoterPayout: {
    findMany(args: { where: { status: string }; take: number }): Promise<Array<{ id: string }>>;
    /**
     * Opcional: con él el job también registra cuántas liquidaciones esperan y
     * cuánto suman, por moneda. Sin él (los tests antiguos) solo avisa por el log.
     */
    groupBy?(args: {
      by: ['currency'];
      where: { status: string };
      _count: true;
      _sum: { netAmount: true };
    }): Promise<PayoutGroup[]>;
  };
};

/** Log inyectable: los tests capturan en vez de escribir en la consola. */
export type Logger = {
  info(message: string): void;
  error(message: string): void;
};

export const consoleLogger: Logger = {
  info: (message) => console.log(message),
  error: (message) => console.error(message),
};

/** Estado con el que una corrida queda registrada. */
export type RunStatus = 'OK' | 'WARN' | 'ERROR';

/**
 * Lo que un job cuenta al terminar. Devolver nada (`void`) significa «corrí y no
 * había trabajo»: solo late. Nunca debe llevar datos personales: se guarda tal cual.
 */
export type JobOutcome = {
  /** Cuántos elementos atendió (holds liberados, órdenes vencidas, avisos reenviados…). */
  processed?: number;
  /** Una línea para la pantalla («3 órdenes vencidas»). */
  message?: string;
  /**
   * `ERROR` sin lanzar excepción: sirve para fallos esperables (el API aún
   * arrancando) que deben verse en la pantalla pero no llenar el log de errores.
   */
  status?: RunStatus;
  /** Conteos estructurados para la pantalla (sin datos personales). */
  detail?: Record<string, unknown>;
  /** Guarda la corrida aunque no haya procesado nada (chequeos periódicos). */
  record?: boolean;
};

/** Cómo se presenta un job en el registro de procesos. */
export type JobSpec = {
  /** Clave estable (`expire-pending-orders`): es el `AutomationJob.name`. */
  key: string;
  /** Una línea de qué hace, en español. */
  description: string;
  /** Cada cuánto debe correr. El reloj del worker marca la resolución mínima. */
  intervalSeconds: number;
};

/** Un job del worker: nombre para el log y una función sin argumentos. */
export type Job = {
  name: string;
  /** Sin `spec` el job corre en cada tick y no se registra (lo que había antes). */
  spec?: JobSpec;
  run: () => Promise<void | JobOutcome>;
};

/** Una corrida terminada, lista para el registro. */
export type RunRecord = {
  key: string;
  description: string;
  intervalSeconds: number;
  startedAt: Date;
  finishedAt: Date;
  status: RunStatus;
  processed: number;
  message: string | null;
  detail: Record<string, unknown> | null;
  /** Fuerza guardar la fila de `AutomationRun` aunque no haya procesado nada. */
  forceRecord: boolean;
};

/** Dónde queda el latido y el historial de las corridas. */
export type RunRecorder = {
  record(run: RunRecord): Promise<void>;
  /** Claves de los jobs apagados por operación (`AutomationJob.enabled = false`). */
  disabledKeys?(): Promise<ReadonlySet<string>>;
};
