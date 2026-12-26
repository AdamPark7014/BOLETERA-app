import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  bloquearVenta,
  claveDeCaja,
  claveDeVenta,
  datosDeOrden,
  duenoDeOrden,
  efectivoDeOrden,
  exigirSinReembolsoEnCurso,
  formaDeVenta,
  leerVenta,
  leerVentaBloqueada,
  leerVentas,
  registrarPendientes,
  turnoVivo,
  repartoDeVenta,
  saldarOrden,
  vistaDeVenta,
  type VentaLeida,
} from '../../common/venta-de-caja';
import {
  cobroAsentado,
  cuentaDeVenta,
  decidirDevolucion,
  enCentavos,
  enPesos,
  esCobroDeCaja,
  ESTADOS_SIN_BOLETOS,
  type Cuenta,
  type Decision,
  type Forma,
} from '../../common/dinero-de-venta';
import { fueCambioDeBoletos } from '../../common/payment-parts';
import { LETRAS_MOTIVO } from '../../common/motivo';
import { TOPE_APARTADO_MS } from '../../common/hold-payment-window';
import { roundMoney2 } from './pos-org-settings';
import { SUBIDA_VIVE_MS, VENTA_ATENDIDA, VENTA_PENDIENTE, VENTA_SUBIENDO } from './pendientes';
import { TaquillaPosService } from './taquilla-pos.service';
import type { DevolverVentaDto, RegistrarDevolucionDto } from './venta-de-caja.dto';

export type AnotarVentaDto = {
  terminalId: string;
  sessionId: string;
  monto: number;
  forma: string;
  /** La parte en efectivo de una venta mixta y, si se manda, la de tarjeta: deben sumar `monto`. */
  efectivo?: number;
  tarjeta?: number;
  moneda?: string;
  referencia?: string;
  sinReferenciaMotivo?: string;
  holdIds?: string[];
  /** Solo para anotar una venta que ya anotó otra caja u otro cajero. */
  managerPin?: string;
};

/** Quién pide: `userId` queda en la bitácora; `actorId` es el cajero que debe ser dueño del turno (sin él, SUPER_ADMIN). */
export type Quien = { userId: string; actorId?: string; role?: string };

const MONTO_MAXIMO = 10_000_000;

const texto = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

const invalido = (code: string, message: string) =>
  new BadRequestException({ statusCode: 400, code, message });

const conflicto = (code: string, message: string, extra: Record<string, unknown> = {}) =>
  new ConflictException({ statusCode: 409, code, message, ...extra });

function claveValida(v: unknown) {
  const clave = texto(v, 81);
  if (!clave || clave.length > 80) throw new BadRequestException('Falta la clave de la venta');
  return clave;
}

function montoValido(v: unknown) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > MONTO_MAXIMO) {
    throw invalido('MONTO_INVALIDO', 'El monto de la venta no es válido.');
  }
  return roundMoney2(n);
}

function formaValida(v: unknown): Forma {
  if (v === 'CASH' || v === 'CARD' || v === 'MIXED') return v;
  throw invalido('FORMA_INVALIDA', 'Falta cómo se cobró: efectivo, tarjeta o mixto.');
}

const monedaPedida = (v: unknown) =>
  typeof v === 'string' && (Object.values(Currency) as string[]).includes(v)
    ? (v as Currency)
    : undefined;

const noCuadra = (total: number | null) =>
  invalido(
    'REPARTO_NO_CUADRA',
    total == null
      ? 'En una venta mixta, escribe cuánto fue en efectivo y cuánto con tarjeta.'
      : `El efectivo y la tarjeta deben sumar $${enPesos(total).toFixed(2)}.`
  );

/**
 * Lo que la caja dijo de una mixta, en centavos: las dos partes mayores a cero y, con el total conocido, sumándolo.
 * Con una sola parte, la otra es lo que falta para el total.
 */
function repartoDicho(efectivo: unknown, tarjeta: unknown, total: number | null) {
  const centavos = (v: unknown) => (v == null ? null : enCentavos(v));
  let e = centavos(efectivo);
  let t = centavos(tarjeta);
  if (total != null) {
    if (e == null && t != null) e = total - t;
    if (t == null && e != null) t = total - e;
  }
  if (e == null || t == null || !(e > 0 && t > 0) || (total != null && e + t !== total)) {
    throw noCuadra(total);
  }
  return { efectivo: e, total: e + t };
}

const pideElPin = (mensaje: string) =>
  new ForbiddenException({ statusCode: 403, code: 'PIN_REQUERIDO', message: mensaje });

/** Sale efectivo del cajón y no se cumplen las condiciones para hacerlo sin PIN. */
const pideElPinEnEfectivo = () =>
  invalido('PIN_GERENTE_REQUERIDO', 'Devolver este efectivo pide el PIN de gerente.');

const NOTA_DEL_TOQUE = 'Venta rechazada: efectivo devuelto al cliente';

const ventaAjena = () =>
  conflicto(
    'TRANSICION_INVALIDA',
    'Esa venta la anotó otra caja u otro cajero: la registra quien la cobró, o un gerente con su PIN.'
  );

/**
 * La venta de caja en el servidor (26-12-2026): anotar lo que la terminal ya cobró, devolverlo y consultar su estado.
 * Registrar lo hace el cobro (`quickCheckout` → orden) y anular, la revisión con supervisor.
 */
@Injectable()
export class VentaDeCajaService {
  constructor(
    private prisma: PrismaService,
    private pos: TaquillaPosService
  ) {}

  private aSolas<T>(
    organizationId: string,
    clientSaleId: string,
    hacer: (tx: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await bloquearVenta(tx, organizationId, clientSaleId);
      return hacer(tx);
    });
  }

  /** Lectura sin candados y de una sola foto de la base. */
  private leer<T>(hacer: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(hacer, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  private async turno(terminalId: string, sessionId: unknown) {
    const session = await this.prisma.posCashierSession.findUnique({
      where: { id: String(sessionId ?? '') },
      select: { id: true, terminalId: true, cashierId: true, status: true },
    });
    if (!session || session.terminalId !== terminalId) {
      throw new BadRequestException('Abre tu turno en esta terminal antes de vender.');
    }
    return { ...session, abierto: session.status === 'ACTIVE' };
  }

  /** De los apartados con que se cobra: hasta cuándo se puede registrar la venta y en qué moneda. */
  private async deLosApartados(organizationId: string, sessionId: string, holdIds: string[]) {
    if (!holdIds.length) return { limite: null as Date | null, moneda: undefined };
    const holds = await this.prisma.seatHold.findMany({
      where: {
        id: { in: holdIds },
        sessionId,
        channel: 'TAQUILLA',
        event: { organizationId },
      },
      select: { createdAt: true, event: { select: { currency: true } } },
    });
    if (!holds.length) return { limite: null, moneda: undefined };
    return {
      limite: new Date(Math.min(...holds.map((h) => h.createdAt.getTime())) + TOPE_APARTADO_MS),
      moneda: holds[0].event.currency,
    };
  }

  /**
   * «Ya cobré»: el servidor sabe de la venta antes de registrarla. Repetirlo no cambia la fila; solo completa la
   * referencia o el efectivo si todavía no los tiene.
   */
  async anotar(
    clientSaleIdCrudo: string,
    data: AnotarVentaDto,
    organizationId: string | undefined,
    quien: Quien
  ) {
    const terminal = await this.pos.assertTerminalInOrg(data.terminalId, organizationId);
    const org = terminal.organizationId;
    const clientSaleId = claveValida(clientSaleIdCrudo);
    const monto = montoValido(data.monto);
    const forma = formaValida(data.forma);
    // En una mixta, 0 o nada es «no lo sé»: no se supone.
    const dijoReparto = data.tarjeta != null || Boolean(Number(data.efectivo ?? 0));
    const efectivo =
      forma === 'CASH'
        ? monto
        : forma === 'CARD' || !dijoReparto
          ? 0
          : enPesos(repartoDicho(data.efectivo, data.tarjeta, enCentavos(monto)).efectivo);
    const session = await this.turno(terminal.id, data.sessionId);
    if (quien.actorId && session.cashierId !== quien.actorId) {
      throw new ForbiddenException('Ese turno es de otro cajero.');
    }
    // Con el turno ya cerrado solo anota un gerente, y sin la señal: ese turno no cambia.
    if (!session.abierto && !data.managerPin) {
      throw invalido('TURNO_CERRADO', 'Ese turno ya se cerró: avisa a tu gerente.');
    }
    const referencia = texto(data.referencia, 80);
    const sinReferenciaMotivo = referencia ? null : texto(data.sinReferenciaMotivo, 300);
    const holdIds = Array.isArray(data.holdIds)
      ? data.holdIds.filter((id) => typeof id === 'string').slice(0, 50)
      : [];
    const apartados = await this.deLosApartados(org, session.id, holdIds);
    const ajena = (v: { cashierId: string | null; terminalId: string | null }) =>
      v.cashierId !== session.cashierId || v.terminalId !== terminal.id;
    // Con orden, la venta es de quien la cobró según la orden.
    const duenoDe = (l: VentaLeida) => (l.orden ? duenoDeOrden(l.orden) : l.venta);
    const antes = duenoDe(await leerVenta(this.prisma, org, clientSaleId));
    let conPin = false;
    if (antes && ajena(antes) && !data.managerPin) throw ventaAjena();
    if ((antes && ajena(antes)) || !session.abierto) {
      await this.pos.verifyManagerPin(org, data.managerPin!);
      conPin = true;
    }

    return this.aSolas(org, clientSaleId, async (tx) => {
      const leida = await leerVenta(tx, org, clientSaleId);
      const dueno = duenoDe(leida);
      if (!conPin && dueno && ajena(dueno)) throw ventaAjena();
      const fila = leida.venta;
      if (fila) {
        const completar = {
          ...(fila.referencia
            ? {}
            : referencia
              ? { referencia }
              : !fila.sinReferenciaMotivo && sinReferenciaMotivo
                ? { sinReferenciaMotivo }
                : {}),
          // A una fila de tarjeta no se le pone efectivo, y la señal solo la pone la caja en el turno de la venta.
          ...(fila.forma === 'MIXED' && !fila.cerradaEn && !Number(fila.efectivo) && efectivo
            ? { efectivo }
            : {}),
          ...(fila.registraDevoluciones || fila.sessionId !== session.id || !session.abierto
            ? {}
            : { registraDevoluciones: true }),
        };
        if (Object.keys(completar).length) {
          leida.venta = await tx.posVenta.update({ where: { id: fila.id }, data: completar });
        }
      } else {
        leida.venta = await tx.posVenta.create({
          data: {
            organizationId: org,
            clientSaleId,
            terminalId: terminal.id,
            sessionId: session.id,
            cashierId: session.cashierId,
            monto,
            efectivo,
            moneda: apartados.moneda ?? monedaPedida(data.moneda) ?? 'MXN',
            forma,
            referencia,
            sinReferenciaMotivo,
            holdIds,
            limiteRegistro: apartados.limite,
            registraDevoluciones: session.abierto,
          },
        });
      }
      return vistaDeVenta({ ...leida, venta: leida.venta! });
    });
  }

  /**
   * El dinero se devolvió. `devolucionId` identifica esta devolución: repetirla no la asienta dos veces. Sin PIN solo si la
   * venta fue con tarjeta, se devolvió a la tarjeta (no del cajón) con su referencia y la anota su cajero, en su caja y
   * con ese turno abierto; lo demás pide PIN de gerente y motivo. Con boletos no se devuelve por aquí.
   *
   * `anotadaSinRed`: la caja la anotó sin conexión, así que no hay PIN que pedir. Si la sube su cajero en su caja, la
   * venta se cierra y la devolución queda «por registrar» (cuenta como devuelta en ese turno y el gerente la ve hasta que
   * la registre). Si la sube alguien más, no se toca.
   */
  async devolver(
    clientSaleIdCrudo: string,
    data: DevolverVentaDto,
    organizationId: string | undefined,
    quien: Quien
  ) {
    const terminal = await this.pos.assertTerminalInOrg(data.terminalId, organizationId);
    const org = terminal.organizationId;
    const clientSaleId = claveValida(clientSaleIdCrudo);
    const llave = texto(data.devolucionId, 80);
    if (!llave) {
      throw invalido('DEVOLUCION_ID_REQUERIDO', 'Falta el identificador de la devolución.');
    }
    // Los dos puntos son de las llaves que pone el servidor («resuelta:N»).
    if (llave.includes(':')) {
      throw invalido('DEVOLUCION_ID_INVALIDO', 'El identificador de la devolución no es válido.');
    }
    if (data.delCajon != null && typeof data.delCajon !== 'boolean') {
      throw new BadRequestException('delCajon va como verdadero o falso.');
    }
    const delCajon = typeof data.delCajon === 'boolean' ? data.delCajon : null;
    const referencia = texto(data.referencia, 80);
    const motivo = texto(data.motivo, 300) ?? texto(data.sinReferenciaMotivo, 300);
    const dicho = data.monto == null ? null : enCentavos(montoValido(data.monto));
    const antes = await leerVenta(this.prisma, org, clientSaleId);
    // Venta que el servidor no conoce: la caja dice qué cobró.
    let declarada: {
      monto: number;
      forma: Forma;
      efectivo: number;
      session: Awaited<ReturnType<VentaDeCajaService['turno']>>;
    } | null = null;
    if (!antes.venta && !antes.orden) {
      const forma = formaValida(data.forma);
      // De una mixta, el total es lo que suman las dos partes; `monto` es lo que se devuelve ahora.
      const reparto =
        forma !== 'MIXED' || (data.cobroEfectivo == null && data.cobroTarjeta == null)
          ? null
          : repartoDicho(data.cobroEfectivo, data.cobroTarjeta, null);
      const monto = reparto ? enPesos(reparto.total) : montoValido(data.monto);
      const session = await this.turno(terminal.id, data.sessionId);
      // Declarar en un turno ya cerrado es cosa del gerente, y queda fuera de turno.
      if (!session.abierto && !data.managerPin) {
        throw forma !== 'CARD' && data.delCajon !== false
          ? pideElPinEnEfectivo()
          : pideElPin('Ese turno ya se cerró: la devolución la registra un gerente con su PIN.');
      }
      declarada = {
        monto,
        forma,
        efectivo: forma === 'CASH' ? monto : reparto ? enPesos(reparto.efectivo) : 0,
        session,
      };
    }

    const evaluar = (leida: VentaLeida) => {
      const { orden, venta } = leida;
      const forma = orden
        ? formaDeVenta(orden)
        : ((venta?.forma as Forma | undefined) ?? declarada!.forma);
      const dueno = orden
        ? duenoDeOrden(orden)
        : (venta ?? {
            cashierId: declarada!.session.cashierId,
            terminalId: terminal.id,
            sessionId: declarada!.session.id,
          });
      const cuenta = cuentaDeVenta({
        orden,
        venta: venta ?? (declarada ? { monto: declarada.monto } : null),
        devoluciones: leida.devoluciones,
      });
      const decision = decidirDevolucion(cuenta, leida.devoluciones, {
        llave,
        monto: dicho,
        delCajon,
        forma,
      });
      // Mixta sin reparto conocido: lo tiene que decir quien devuelve, y sumar el total.
      const dicha = declarada && {
        monto: declarada.monto,
        forma: declarada.forma,
        efectivo: declarada.efectivo,
      };
      const reparto = repartoDeVenta(
        { ...leida, venta: venta ?? (dicha as unknown as VentaLeida['venta']) },
        cuenta
      );
      return { forma, dueno, cuenta, decision, reparto };
    };
    // Con boletos el dinero se devuelve anulando la orden, no aquí.
    const conBoletos = (l: VentaLeida) =>
      l.orden?.status === 'COMPLETED' || l.orden?.status === 'PARTIALLY_REFUNDED';
    const faltaDelCajon = () =>
      invalido('FALTA_DEL_CAJON', 'Indica si el dinero salió en efectivo del cajón.');

    /** El reparto que la caja dice para una mixta que no lo tiene, ya validado; `null` si no hacía falta. */
    const repartoNuevoDe = (v: ReturnType<typeof evaluar>) => {
      if (v.decision.tipo !== 'ASENTAR' || v.reparto.conocido) return null;
      if (data.cobroEfectivo == null && data.cobroTarjeta == null) {
        throw invalido(
          'REPARTO_REQUERIDO',
          'Venta mixta: escribe cuánto fue en efectivo y cuánto con tarjeta.'
        );
      }
      const total = v.cuenta.asentado ?? v.cuenta.cobrado;
      const dichoAhora = repartoDicho(data.cobroEfectivo, data.cobroTarjeta, total || null);
      if (v.decision.monto > dichoAhora.total) {
        throw invalido('MONTO_INVALIDO', 'Lo devuelto es más de lo que se cobró.');
      }
      return { efectivo: enPesos(dichoAhora.efectivo), total: enPesos(dichoAhora.total) };
    };

    const sinRed = data.anotadaSinRed === true && !data.managerPin;
    // Con un toque, sin PIN: nunca con PIN de por medio ni con lo anotado sin conexión.
    const conUnToque = async (
      db: Prisma.TransactionClient,
      leida: VentaLeida,
      v: ReturnType<typeof evaluar>,
      abierto: { id: string } | null
    ) =>
      !data.managerPin &&
      data.anotadaSinRed !== true &&
      (await this.efectivoRechazado(db, leida, v, terminal.id, abierto, quien.actorId));
    // Quien la cobró: su cajero, en su caja.
    const suya = (v: ReturnType<typeof evaluar>) =>
      !!quien.actorId &&
      v.dueno.cashierId === quien.actorId &&
      v.dueno.terminalId === terminal.id;

    const primera = evaluar(antes);
    if (primera.decision.tipo === 'FALTA_DEL_CAJON') throw faltaDelCajon();
    if (!conBoletos(antes)) repartoNuevoDe(primera);
    let conPin = false;
    if (
      primera.decision.tipo === 'ASENTAR' &&
      !conBoletos(antes) &&
      !(await conUnToque(
        this.prisma,
        antes,
        primera,
        await this.turnoAbierto(this.prisma, terminal.id, quien.actorId, data.devueltaEnTurno)
      ))
    ) {
      const libre = await this.sinPin(
        this.prisma,
        primera,
        terminal.id,
        referencia,
        delCajon,
        quien.actorId
      );
      if (!libre && !(sinRed && suya(primera))) {
        // Anotada sin conexión por otro cajero u otra caja: la venta queda como está, para el gerente.
        if (sinRed) throw pideElPin('Esa devolución la registra un gerente con su PIN.');
        if (!data.managerPin && primera.decision.delCajon > 0) throw pideElPinEnEfectivo();
        if (!motivo || motivo.length < LETRAS_MOTIVO) throw this.faltaMotivo();
        if (!data.managerPin) throw pideElPin('Devolver esta venta pide el PIN de gerente.');
      }
    }
    // Un PIN que se manda se comprueba aunque no hiciera falta: uno equivocado no pasa en silencio.
    if (data.managerPin && !conBoletos(antes)) {
      await this.pos.verifyManagerPin(org, data.managerPin);
      conPin = true;
    }

    return this.aSolas(org, clientSaleId, async (tx) => {
      // La marca de subida se lee antes que la orden: si la subida termina en medio, la orden ya se ve.
      const subiendo = await tx.auditEvent.findFirst({
        where: {
          organizationId: org,
          action: VENTA_SUBIENDO,
          entityId: clientSaleId,
          createdAt: { gt: new Date(Date.now() - SUBIDA_VIVE_MS) },
        },
        select: { id: true },
      });
      let leida = await leerVentaBloqueada(tx, org, clientSaleId);
      const { orden } = leida;
      // Con el PIN del gerente, lo que se anotó sin conexión queda registrado. Si más abajo se rechaza, se deshace.
      if (conPin && leida.devoluciones.some((d) => d.porRegistrar)) {
        if (!motivo || motivo.length < LETRAS_MOTIVO) throw this.faltaMotivo();
        await registrarPendientes(tx, org, clientSaleId, quien.userId, motivo);
        await this.cerrarCuentas(tx, org, clientSaleId, orden?.id, quien, {
          referencia,
          motivo,
          terminalId: terminal.id,
          conPin,
        });
        leida = await leerVenta(tx, org, clientSaleId);
      }
      const actual = evaluar(leida);
      const { cuenta, decision, forma } = actual;
      const contestar = async (montoDelCajon: number) => {
        const venta = leida.venta ?? (await this.crearDeOrden(tx, org, leida, quien));
        return { ...vistaDeVenta({ ...leida, venta }), montoDelCajon: enPesos(montoDelCajon) };
      };
      if (decision.tipo === 'DISTINTA') {
        throw conflicto(
          'DEVOLUCION_DISTINTA',
          'Esa devolución ya se asentó con otros datos: para una devolución nueva usa otro identificador.'
        );
      }
      if (decision.tipo === 'REPETIDA') return contestar(decision.delCajon);
      if (orden?.status === 'PENDING') {
        throw conflicto(
          'ORDER_PENDING',
          'La venta sigue en proceso: todavía no devuelvas el dinero. Vuelve a revisar en unos minutos.'
        );
      }
      if (conBoletos(leida)) {
        throw conflicto(
          'TRANSICION_INVALIDA',
          'Esa venta sí tiene boletos: no devuelvas el dinero. Búscala en Buscar.',
          { publicId: orden?.publicId }
        );
      }
      if (decision.tipo === 'FALTA_DEL_CAJON') throw faltaDelCajon();
      if (decision.tipo === 'NADA') return contestar(0);
      if (decision.tipo === 'MONTO_INVALIDO') {
        throw invalido(
          'MONTO_INVALIDO',
          cuenta.disponible == null
            ? 'Indica cuánto se devolvió.'
            : `Esa venta solo tiene $${enPesos(cuenta.disponible).toFixed(2)} por devolver.`
        );
      }
      exigirSinReembolsoEnCurso(cuenta);
      const repartoNuevo = repartoNuevoDe(actual);
      // La venta pudo cambiar, o el turno cerrarse, entre la primera lectura y el candado. Sin PIN hace falta el turno
      // abierto de quien devuelve, y que no se cierre mientras se anota.
      const abierto = conPin
        ? null
        : await this.turnoAbierto(tx, terminal.id, quien.actorId, data.devueltaEnTurno);
      const unToque = !conPin && (await conUnToque(tx, leida, actual, abierto));
      const exenta =
        unToque ||
        (await this.sinPin(tx, actual, terminal.id, referencia, delCajon, quien.actorId));
      const quedaPorRegistrar = !conPin && !exenta && sinRed && suya(actual);
      if (!conPin && !exenta && !quedaPorRegistrar) {
        throw decision.delCajon > 0
          ? pideElPinEnEfectivo()
          : pideElPin('Devolver esta venta pide el PIN de gerente.');
      }
      if (!exenta && !quedaPorRegistrar && (!motivo || motivo.length < LETRAS_MOTIVO)) {
        throw this.faltaMotivo();
      }
      if (!conPin && !abierto) {
        throw pideElPin('Ese turno ya se cerró: la devolución la registra un gerente con su PIN.');
      }
      if (subiendo) {
        throw conflicto(
          'SALE_SYNCING',
          'Esa venta se está subiendo ahora. No devuelvas el dinero: espera un momento y vuelve a revisar.'
        );
      }

      // Devolver cierra la venta: ya no se registra.
      const cierre = {
        cerradaEn: new Date(),
        cerradaPor: 'DEVOLUCION' as const,
        cerradaUsuario: quien.userId,
      };
      let venta = leida.venta;
      if (!venta) {
        venta = orden
          ? await this.crearDeOrden(tx, org, leida, quien)
          : await tx.posVenta.create({
              data: {
                organizationId: org,
                clientSaleId,
                terminalId: terminal.id,
                sessionId: declarada!.session.id,
                cashierId: declarada!.session.cashierId,
                monto: declarada!.monto,
                efectivo: declarada!.efectivo,
                moneda: monedaPedida(data.moneda) ?? 'MXN',
                forma,
                holdIds: [],
                ...cierre,
              },
            });
      }
      // Si nadie sabía cuánto se cobró, lo dice lo que se devolvió.
      const faltaMonto = venta.monto == null && !venta.sinCobro;
      if (!venta.cerradaEn || faltaMonto || repartoNuevo) {
        venta = await tx.posVenta.update({
          where: { id: venta.id },
          data: {
            ...(venta.cerradaEn ? {} : cierre),
            ...(faltaMonto ? { monto: repartoNuevo?.total ?? enPesos(decision.monto) } : {}),
            // El reparto de una mixta queda escrito: con él cuenta el efectivo del corte.
            ...(repartoNuevo ? { efectivo: repartoNuevo.efectivo } : {}),
          },
        });
      }
      // La salida cae en el turno que cobró. Si ya cerró: con PIN el efectivo sale del cajón de ahora (el turno abierto de
      // quien devuelve en esta caja); sin PIN queda fuera de turno. El turno cerrado no cambia.
      const turnoQueDevuelve =
        (await turnoVivo(
          tx,
          venta.sessionId ?? (orden ? duenoDeOrden(orden).sessionId : null)
        )) ??
        (conPin && decision.delCajon > 0
          ? await this.turnoAbierto(tx, terminal.id, quien.userId, data.devueltaEnTurno)
          : null);
      const porque = motivo ?? (unToque ? NOTA_DEL_TOQUE : null);
      await tx.posDevolucion.create({
        data: {
          organizationId: org,
          clientSaleId,
          llave,
          tipo: 'CAJA',
          monto: enPesos(decision.monto),
          delCajon: enPesos(decision.delCajon),
          moneda: venta.moneda,
          forma,
          referencia,
          motivo: porque,
          terminalId: terminal.id,
          sessionId: turnoQueDevuelve?.id ?? null,
          userId: quien.userId,
          porRegistrar: quedaPorRegistrar,
          efectivoSinPin: unToque,
        },
      });
      const vista = await this.cerrarCuentas(tx, org, clientSaleId, orden?.id, quien, {
        referencia,
        motivo: porque,
        terminalId: terminal.id,
        conPin,
      });
      return { ...vista, montoDelCajon: enPesos(decision.delCajon) };
    });
  }

  /** El turno abierto de ese cajero en esa caja, sin que se pueda cerrar hasta que termine la transacción. */
  private async turnoAbierto(
    tx: Prisma.TransactionClient,
    terminalId: string,
    actorId: string | undefined,
    sessionId?: string
  ) {
    if (!actorId) return null;
    const dicho = sessionId ? Prisma.sql`AND id = ${sessionId}` : Prisma.empty;
    const [turno] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "PosCashierSession"
      WHERE "terminalId" = ${terminalId} AND "cashierId" = ${actorId} AND status = 'ACTIVE' ${dicho}
      ORDER BY "startedAt" DESC LIMIT 1 FOR SHARE`;
    return turno ?? null;
  }

  /**
   * El efectivo de una venta que el propio cobro rechazó se devuelve con un toque: el cliente está enfrente. Todo sale de
   * datos del servidor: el rastro del cobro (orden de caja sin un solo boleto, o la venta que él mismo rechazó), todo en
   * efectivo, completo y sin nada devuelto antes, y quien lo devuelve es quien cobró, en su caja y en ese turno abierto.
   * La que el gerente liberó ya no es cosa del cajero: pide su PIN.
   */
  private async efectivoRechazado(
    db: Prisma.TransactionClient,
    leida: VentaLeida,
    v: { cuenta: Cuenta; decision: Decision },
    terminalId: string,
    abierto: { id: string } | null,
    actorId: string | undefined
  ) {
    const { orden, venta, devoluciones } = leida;
    const { decision } = v;
    if (!abierto || !actorId || decision.tipo !== 'ASENTAR' || devoluciones.length) return false;
    if (venta?.cerradaPor === 'GERENTE') return false;
    const suyo = orden ? duenoDeOrden(orden) : venta;
    if (!suyo || suyo.cashierId !== actorId || suyo.terminalId !== terminalId) return false;
    if (suyo.sessionId !== abierto.id || (venta?.sessionId ?? abierto.id) !== abierto.id) {
      return false;
    }
    const cobrado = orden ? this.cobroEnEfectivo(orden, v.cuenta) : this.rechazoEnEfectivo(venta!);
    // Completo: lo que dice el cobro, no lo que pida la caja.
    if (!cobrado || decision.monto !== cobrado || decision.delCajon !== cobrado) return false;
    return (
      !orden || !(await db.ticket.count({ where: { orderItem: { orderId: orden.id } } }))
    );
  }

  /** Lo cobrado, en centavos, por una orden de caja sin boletos cuyo cobro asentado fue todo en efectivo. */
  private cobroEnEfectivo(orden: NonNullable<VentaLeida['orden']>, cuenta: Cuenta) {
    const { asentado } = cuenta;
    if (!esCobroDeCaja(orden) || !claveDeCaja(orden) || fueCambioDeBoletos(orden.posOps)) return null;
    if (!(ESTADOS_SIN_BOLETOS as readonly string[]).includes(orden.status)) return null;
    if (!asentado || !cobroAsentado(orden.payment) || orden.payment!.method !== 'CASH') return null;
    if (formaDeVenta(orden) !== 'CASH' || orden.refunds.length) return null;
    return enCentavos(efectivoDeOrden(orden)) === asentado ? asentado : null;
  }

  /** Lo mismo cuando no quedó orden: lo que el servidor anotó al rechazar ese cobro, igual a lo que dice la venta. */
  private rechazoEnEfectivo(venta: NonNullable<VentaLeida['venta']>) {
    if (venta.cerradaPor !== 'SERVIDOR' || venta.orderId || venta.forma !== 'CASH') return null;
    const cobrado = enCentavos(venta.rechazadaEnEfectivo ?? 0);
    const igual = [venta.monto, venta.efectivo].every((v) => enCentavos(v ?? 0) === cobrado);
    return cobrado > 0 && igual ? cobrado : null;
  }

  private faltaMotivo() {
    return invalido('MOTIVO_REQUERIDO', `Escribe el motivo: al menos ${LETRAS_MOTIVO} letras.`);
  }

  /**
   * Tras asentar o registrar una devolución: con el cobro asentado queda como reembolso de la orden y, si no se debe nada,
   * la orden se cierra y la venta deja de estar pendiente.
   */
  private async cerrarCuentas(
    tx: Prisma.TransactionClient,
    organizationId: string,
    clientSaleId: string,
    orderId: string | undefined,
    quien: Quien,
    nota: { referencia: string | null; motivo: string | null; terminalId: string; conPin: boolean }
  ) {
    if (orderId) await saldarOrden(tx, orderId);
    const despues = await leerVenta(tx, organizationId, clientSaleId);
    const vista = vistaDeVenta({ ...despues, venta: despues.venta! });
    if (vista.porDevolver === 0 && !vista.porRegistrar) {
      // La cola sin red no la vuelve a subir y sale de las ventas por atender del panel.
      const atendida = await tx.auditEvent.findFirst({
        where: { organizationId, action: VENTA_ATENDIDA, entityId: clientSaleId },
        select: { id: true },
      });
      if (!atendida) {
        await tx.auditEvent.create({
          data: {
            organizationId,
            userId: quien.userId,
            action: VENTA_ATENDIDA,
            entityType: VENTA_PENDIENTE,
            entityId: clientSaleId,
            metadata: {
              nota: nota.referencia
                ? `Devuelta, referencia ${nota.referencia}`
                : (nota.motivo ?? 'Devuelta'),
              desde: 'caja',
              terminalId: nota.terminalId,
              sessionId: vista.sessionId,
              total: vista.monto,
              forma: vista.forma,
              conPin: nota.conPin,
            },
          },
        });
      }
    }
    return vista;
  }

  /**
   * El gerente registra, con su PIN, las devoluciones que la caja anotó sin conexión. No asienta nada nuevo: las mismas,
   * con su llave; repetirlo no cambia nada.
   */
  async registrar(
    clientSaleIdCrudo: string,
    data: RegistrarDevolucionDto,
    organizationId: string | undefined,
    quien: Quien
  ) {
    const terminal = await this.pos.assertTerminalInOrg(data.terminalId, organizationId);
    const org = terminal.organizationId;
    const clientSaleId = claveValida(clientSaleIdCrudo);
    const motivo = texto(data.motivo, 300);
    if (!motivo || motivo.length < LETRAS_MOTIVO) throw this.faltaMotivo();
    if (!data.managerPin) throw pideElPin('Registrar la devolución pide el PIN de gerente.');
    await this.pos.verifyManagerPin(org, data.managerPin);
    return this.aSolas(org, clientSaleId, async (tx) => {
      const leida = await leerVentaBloqueada(tx, org, clientSaleId);
      if (!leida.venta) throw this.noEncontrada();
      const registradas = await registrarPendientes(tx, org, clientSaleId, quien.userId, motivo);
      if (!registradas) return vistaDeVenta({ ...leida, venta: leida.venta });
      return this.cerrarCuentas(tx, org, clientSaleId, leida.orden?.id, quien, {
        referencia: null,
        motivo,
        terminalId: terminal.id,
        conPin: true,
      });
    });
  }

  private noEncontrada() {
    return new NotFoundException({
      statusCode: 404,
      code: 'VENTA_NO_ENCONTRADA',
      message: 'No se encontró esa venta.',
    });
  }

  /**
   * Devolver sin PIN es solo del cajero que cobró, en su caja y con ese turno todavía abierto, con tarjeta, a la tarjeta
   * (no del cajón) y con la referencia de la devolución. Lo demás lo decide el gerente.
   */
  private async sinPin(
    db: Prisma.TransactionClient,
    v: {
      forma: Forma;
      dueno: { cashierId: string | null; terminalId: string | null; sessionId: string | null };
    },
    terminalId: string,
    referencia: string | null,
    delCajon: boolean | null,
    actorId: string | undefined
  ) {
    const { cashierId, sessionId } = v.dueno;
    if (v.forma !== 'CARD' || delCajon !== false || !referencia) return false;
    if (!actorId || cashierId !== actorId || v.dueno.terminalId !== terminalId || !sessionId) {
      return false;
    }
    const turno = await db.posCashierSession.findUnique({
      where: { id: sessionId },
      select: { status: true },
    });
    return turno?.status === 'ACTIVE';
  }

  /** La venta se conocía solo por su orden: su fila, ya cerrada. */
  private crearDeOrden(
    tx: Prisma.TransactionClient,
    organizationId: string,
    leida: VentaLeida,
    quien: Quien
  ) {
    const orden = leida.orden!;
    return tx.posVenta.create({
      data: {
        ...datosDeOrden(orden),
        organizationId,
        clientSaleId: orden.clientSaleId!,
        holdIds: [],
        cerradaEn: new Date(),
        cerradaPor: 'DEVOLUCION',
        cerradaUsuario: quien.userId,
      },
    });
  }

  /** El estado de una venta por su clave. */
  async ver(clientSaleIdCrudo: string, terminalId: string, organizationId: string | undefined) {
    const terminal = await this.pos.assertTerminalInOrg(terminalId, organizationId);
    const clientSaleId = claveValida(clientSaleIdCrudo);
    const leida = await this.leer((tx) => leerVenta(tx, terminal.organizationId, clientSaleId));
    if (!leida.venta) throw this.noEncontrada();
    return vistaDeVenta({ ...leida, venta: leida.venta });
  }

  /**
   * Las ventas del turno con su estado y su monto, para el corte. Con el corte a ciegas y el turno sin contar, las
   * registradas van sin monto: la lista no debe servir para sumar lo que se espera en el cajón.
   */
  async lista(sessionId: string, organizationId: string | undefined, quien: Quien) {
    const session = await this.pos.assertSessionInOrg(sessionId, organizationId);
    if (quien.role === 'TAQUILLA' && session.cashierId !== quien.userId) {
      throw new ForbiddenException('Ese turno es de otro cajero.');
    }
    const org = session.terminal.organizationId;
    const ciego =
      session.status === 'ACTIVE' && (await this.pos.getPosSettings(org)).blindCount === true;
    const ventas = await this.leer(async (tx) => {
      const filas = await tx.posVenta.findMany({
        // Una venta que quedó sin turno sale en la lista de su caja.
        where: {
          organizationId: org,
          OR: [{ sessionId: session.id }, { sessionId: null, terminalId: session.terminalId }],
        },
        orderBy: { createdAt: 'asc' },
        select: { clientSaleId: true },
      });
      const leidas = await leerVentas(
        tx,
        org,
        filas.map((f) => f.clientSaleId)
      );
      return filas.map((f) => {
        const leida = leidas.get(f.clientSaleId)!;
        return vistaDeVenta({ ...leida, venta: leida.venta! });
      });
    });
    return {
      ventas: ventas.map((v) =>
        ciego && v.estado === 'REGISTRADA' ? { ...v, monto: null, reparto: null } : v
      ),
    };
  }
}
