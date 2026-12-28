import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type PosImpresion, type PosImpresora } from '@prisma/client';
import { eventTimeZone } from '@boletera/shared';
import { assertNotSample } from '../../common/sample-event';
import { givenAway, holdersOf } from '../../common/ticket-holder';
import { PrismaService } from '../prisma/prisma.service';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import type { Documento } from './documento';
import {
  MAX_BOLETOS,
  type CrearImpresoraDto,
  type EditarImpresoraDto,
  type ImprimirDto,
  type ResultadoDto,
} from './impresion.dto';
import { traducir } from './lenguajes';
import { ajusteInvalido, perfilDe, PERFILES } from './perfiles';
import { boletos, prueba, recibo } from './plantillas';

/** Quién pide. `soloSusVentas`: el gerente de recinto solo toca las ventas que él cobró. */
export type Quien = { userId: string; soloSusVentas?: boolean };

/**
 * ¿Es una dirección de la red del recinto? El teléfono se conecta a donde diga esta ficha: con una dirección de internet,
 * alguien podría mandar los boletos a otro lado.
 */
export function esDireccionLocal(host: string): boolean {
  if (/^(?=.{7,120}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?\.local$/i.test(host)) return true;
  const partes = host.split('.');
  if (partes.length !== 4 || !partes.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) < 256))
    return false;
  const [a, b] = partes.map(Number);
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/** Salió, pudo salir o se está mandando: el siguiente papel ya es reimpresión. */
const CUENTA_COMO_PAPEL = ['IMPRESA', 'INCIERTA', 'PENDIENTE'] as const;

@Injectable()
export class ImpresionService {
  constructor(
    private prisma: PrismaService,
    private caja: TaquillaPosService
  ) {}

  perfiles() {
    return Object.entries(PERFILES).map(([clave, { nombre, perfil }]) => ({
      clave,
      nombre,
      perfil,
    }));
  }

  // ---- Impresoras -------------------------------------------------------------------------------------------------

  async impresoras(organizationId: string) {
    const lista = await this.prisma.posImpresora.findMany({
      where: { organizationId },
      orderBy: [{ predeterminada: 'desc' }, { nombre: 'asc' }],
    });
    return lista.map((i) => this.vista(i));
  }

  async crear(organizationId: string, userId: string, dto: CrearImpresoraDto) {
    // El DTO hereda los campos opcionales de editar: aquí sí son obligatorios.
    if (dto.nombre == null || dto.host == null || dto.perfil == null) {
      throw new BadRequestException('Falta el nombre, la dirección o el tipo de la impresora.');
    }
    const datos = this.revisar(dto);
    return this.prisma.$transaction(async (tx) => {
      await this.candado(tx, `impresoras:${organizationId}`);
      const primera = (await tx.posImpresora.count({ where: { organizationId } })) === 0;
      const predeterminada = primera || dto.predeterminada === true;
      if (predeterminada) await this.quitarPredeterminada(tx, organizationId);
      const creada = await tx.posImpresora.create({
        data: {
          ...datos,
          nombre: dto.nombre.trim(),
          host: dto.host.trim(),
          perfil: dto.perfil,
          organizationId,
          predeterminada,
        },
      });
      await this.anotar(tx, 'pos.printer_created', creada, userId);
      return this.vista(creada);
    });
  }

  async editar(organizationId: string, userId: string, id: string, dto: EditarImpresoraDto) {
    const datos = this.revisar(dto);
    return this.prisma.$transaction(async (tx) => {
      await this.candado(tx, `impresoras:${organizationId}`);
      await this.exigir(tx, organizationId, id);
      if (dto.predeterminada === true) await this.quitarPredeterminada(tx, organizationId);
      const nueva = await tx.posImpresora.update({
        where: { id },
        data: {
          ...datos,
          ...(typeof dto.predeterminada === 'boolean'
            ? { predeterminada: dto.predeterminada }
            : {}),
        },
      });
      await this.anotar(tx, 'pos.printer_updated', nueva, userId);
      return this.vista(nueva);
    });
  }

  /** Se borra la ficha; lo impreso conserva el nombre de la impresora. */
  async borrar(organizationId: string, userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const impresora = await this.exigir(tx, organizationId, id);
      await tx.posImpresora.deleteMany({ where: { id, organizationId } });
      await this.anotar(tx, 'pos.printer_deleted', impresora, userId);
    });
    return { id, borrada: true };
  }

  // ---- Imprimir ---------------------------------------------------------------------------------------------------

  /**
   * Registra la impresión y entrega los bytes para que el teléfono los mande a la impresora. Repetir con la misma llave
   * devuelve lo mismo; si ya salió (o pudo salir), `datos` va en null para no sacar dos papeles.
   */
  async imprimir(organizationId: string, quien: Quien, dto: ImprimirDto) {
    const previa = await this.porLlave(organizationId, dto);
    if (previa) return this.repetir(previa, organizationId, quien);

    const impresora = await this.elegir(organizationId, dto.impresoraId);
    if (dto.tipo !== 'PRUEBA' && !dto.orderId) {
      throw new BadRequestException('Falta la venta que se quiere imprimir.');
    }
    const orderId = dto.tipo === 'PRUEBA' ? null : dto.orderId!;
    const orden = orderId ? await this.ordenPara(organizationId, quien, orderId) : null;
    const ids = orden && dto.tipo === 'BOLETOS' ? this.elegidos(orden, dto.codigos) : [];

    let creada: PosImpresion;
    try {
      creada = await this.prisma.$transaction(async (tx) => {
        // Dos teléfonos con la misma orden a la vez: solo uno saca el original.
        if (orderId) await this.candado(tx, `impresion:${orderId}`);
        const copia = await this.copias(tx, organizationId, orderId, dto.tipo, ids);
        const fila = await tx.posImpresion.create({
          data: {
            organizationId,
            llave: dto.llave,
            tipo: dto.tipo,
            copia,
            impresoraId: impresora.id,
            impresoraNombre: impresora.nombre,
            orderId,
            ticketIds: ids,
            motivo: dto.motivo?.trim() || null,
            userId: quien.userId,
          },
        });
        if (orderId) {
          await tx.auditEvent.create({
            data: {
              action: copia > 0 ? 'pos.reprinted' : 'pos.printed',
              entityType: 'Order',
              entityId: orderId,
              organizationId,
              userId: quien.userId,
              metadata: {
                impresionId: fila.id,
                tipo: dto.tipo,
                copia,
                boletos: ids.length,
                impresora: impresora.nombre,
                motivo: fila.motivo,
              },
            },
          });
        }
        return fila;
      });
    } catch (error) {
      // Dos toques que llegaron juntos: el segundo recibe lo mismo que el primero.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const ganadora = await this.porLlave(organizationId, dto);
        if (ganadora) return this.repetir(ganadora, organizationId, quien);
      }
      throw error;
    }
    return this.entrega(creada, impresora, orden);
  }

  /** Cómo acabó, según quien mandó los bytes. Lo que ya se dio por impreso no cambia. */
  async resultado(organizationId: string, quien: Quien, id: string, dto: ResultadoDto) {
    const fila = await this.prisma.posImpresion.findFirst({
      where: { id, organizationId, userId: quien.userId },
    });
    if (!fila) throw new NotFoundException('No se encontró esa impresión.');
    const detalle = dto.detalle?.trim() || null;
    const { count } = await this.prisma.posImpresion.updateMany({
      where: {
        id,
        estado: 'PENDIENTE',
        // Un «no salió» atrasado no tapa el intento que ya va en camino.
        ...(dto.estado === 'FALLO' && dto.intento ? { intentos: dto.intento } : {}),
      },
      data: { estado: dto.estado, detalle, terminadaEn: new Date() },
    });
    if (count === 1) {
      await this.prisma.posImpresora.updateMany({
        where: { id: fila.impresoraId, organizationId },
        data:
          dto.estado === 'IMPRESA'
            ? { ultimaVezEn: new Date(), ultimoError: null }
            : { ultimoError: detalle ?? 'No contestó' },
      });
    }
    const final = await this.prisma.posImpresion.findUniqueOrThrow({ where: { id } });
    return this.resumen(final);
  }

  /** Lo que ya se imprimió de una venta: la app dice «Impreso» o «Reimprimir». */
  async historial(organizationId: string, quien: Quien, orderId: string) {
    await this.ordenPara(organizationId, quien, orderId, false);
    const filas = await this.prisma.posImpresion.findMany({
      where: { organizationId, orderId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return filas.map((f) => this.resumen(f));
  }

  // ---- Por dentro -------------------------------------------------------------------------------------------------

  private async porLlave(organizationId: string, dto: ImprimirDto) {
    const fila = await this.prisma.posImpresion.findUnique({
      where: { organizationId_llave: { organizationId, llave: dto.llave } },
    });
    if (
      fila &&
      (fila.tipo !== dto.tipo || fila.orderId !== (dto.tipo === 'PRUEBA' ? null : dto.orderId))
    ) {
      throw new ConflictException('Esa llave ya se usó para otra impresión.');
    }
    if (fila && dto.impresoraId && fila.impresoraId !== dto.impresoraId) {
      throw new ConflictException('Esa llave ya se usó en otra impresora.');
    }
    return fila;
  }

  private async repetir(fila: PosImpresion, organizationId: string, quien: Quien) {
    if (fila.userId !== quien.userId) throw new NotFoundException('No se encontró esa impresión.');
    if (fila.estado === 'IMPRESA' || fila.estado === 'INCIERTA') {
      return { ...this.resumen(fila), impresora: null, consultaEstado: false, datos: null };
    }
    const impresora = await this.elegir(organizationId, fila.impresoraId);
    // Otra vez la orden: entre el primer intento y este pudo devolverse.
    const orden = fila.orderId ? await this.ordenPara(organizationId, quien, fila.orderId) : null;
    // Los que ya no valen (usados, devueltos o regalados) se quedan fuera; los demás sí salen.
    const ids = orden
      ? fila.ticketIds.filter((id) => orden.boletos.some((b) => b.id === id))
      : fila.ticketIds;
    if (fila.ticketIds.length && !ids.length) {
      throw new ConflictException('Los boletos de esta venta ya no se pueden imprimir.');
    }
    const lista = await this.prisma.$transaction(async (tx) => {
      if (fila.orderId) await this.candado(tx, `impresion:${fila.orderId}`);
      // Mientras esta fallaba pudo salir otro papel de la misma venta en otra impresora.
      const copia = await this.copias(tx, organizationId, fila.orderId, fila.tipo, ids, fila.id);
      const { count } = await tx.posImpresion.updateMany({
        where: { id: fila.id, estado: { in: ['FALLO', 'PENDIENTE'] } },
        data: {
          estado: 'PENDIENTE',
          detalle: null,
          terminadaEn: null,
          copia: Math.max(copia, fila.copia),
          ticketIds: ids,
          intentos: { increment: 1 },
        },
      });
      if (count !== 1) throw new ConflictException('Esa impresión ya terminó.');
      return tx.posImpresion.findUniqueOrThrow({ where: { id: fila.id } });
    });
    return this.entrega(lista, impresora, orden);
  }

  /** Cuántos papeles de lo mismo salieron ya o pudieron salir. Se cuenta con el candado de la orden tomado. */
  private async copias(
    tx: Prisma.TransactionClient,
    organizationId: string,
    orderId: string | null,
    tipo: PosImpresion['tipo'],
    ids: string[],
    menos?: string
  ) {
    if (!orderId) return 0;
    return tx.posImpresion.count({
      where: {
        organizationId,
        orderId,
        tipo,
        estado: { in: [...CUENTA_COMO_PAPEL] },
        ...(ids.length ? { ticketIds: { hasSome: ids } } : {}),
        ...(menos ? { id: { not: menos } } : {}),
      },
    });
  }

  private async entrega(
    fila: PosImpresion,
    impresora: PosImpresora,
    orden: Awaited<ReturnType<ImpresionService['ordenPara']>> | null
  ) {
    const perfil = perfilDe(impresora.perfil, impresora.ajustes);
    let doc: Documento;
    if (fila.tipo === 'PRUEBA' || !orden) {
      doc = prueba(impresora.nombre, perfil.columnas, fila.createdAt);
    } else if (fila.tipo === 'RECIBO') {
      const datos = await this.caja.generateReceipt(orden.id, 'impresion', fila.organizationId);
      doc = recibo(datos, orden.organization.name, orden.currency, fila.copia);
    } else {
      doc = boletos(
        orden.boletos
          .filter((b) => fila.ticketIds.includes(b.id))
          .map((b) => ({
            codigo: b.code,
            evento: orden.event.title,
            empieza: orden.event.startsAt,
            zona: eventTimeZone({ timezone: orden.event.timezone }),
            recinto: orden.event.venue?.name,
            seccion: b.section,
            fila: b.row,
            asiento: b.seatNumber,
            oferta: b.oferta,
            tipoDeComprador: b.tipoDeComprador,
            notaDePuerta: b.notaDePuerta,
            precio: b.precio,
            moneda: orden.currency,
            folio: orden.publicId,
          })),
        fila.copia
      );
    }
    return {
      ...this.resumen(fila),
      /** Se devuelve al avisar el resultado. */
      intento: fila.intentos,
      impresora: {
        id: impresora.id,
        nombre: impresora.nombre,
        host: impresora.host,
        puerto: impresora.puerto,
      },
      /** El teléfono pregunta por papel y tapa antes, y espera el aviso de terminado después. */
      consultaEstado: perfil.lenguaje === 'ESCPOS' && perfil.consultaEstado,
      datos: traducir(doc, perfil).toString('base64') as string | null,
    };
  }

  /** La venta con los boletos que todavía valen y siguen siendo de quien la compró. */
  private async ordenPara(
    organizationId: string,
    quien: Quien,
    orderId: string,
    paraImprimir = true
  ) {
    const orden = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        organizationId,
        ...(quien.soloSusVentas ? { cashierId: quien.userId } : {}),
      },
      select: {
        id: true,
        publicId: true,
        status: true,
        currency: true,
        userId: true,
        buyerEmail: true,
        createdAt: true,
        completedAt: true,
        organization: { select: { name: true } },
        event: {
          select: {
            title: true,
            startsAt: true,
            timezone: true,
            esMuestra: true,
            venue: { select: { name: true } },
          },
        },
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            unitPrice: true,
            buyerTypeName: true,
            buyerTypeDoorNote: true,
            offer: { select: { name: true } },
            tickets: {
              where: { status: 'SOLD' },
              orderBy: [{ section: 'asc' }, { row: 'asc' }, { seatNumber: 'asc' }, { code: 'asc' }],
              select: { id: true, code: true, section: true, row: true, seatNumber: true },
            },
          },
        },
      },
    });
    if (!orden) throw new NotFoundException('No se encontró esa venta.');
    if (paraImprimir) {
      assertNotSample(orden.event, 'channel');
      if (orden.status !== 'COMPLETED') {
        throw new BadRequestException('Esta venta no está cobrada o tiene una devolución.');
      }
    }
    const vigentes = orden.items.flatMap((item) =>
      item.tickets.map((t) => ({
        ...t,
        oferta: item.offer?.name ?? null,
        tipoDeComprador: item.buyerTypeName,
        notaDePuerta: item.buyerTypeDoorNote,
        precio: Number(item.unitPrice),
      }))
    );
    // Regalado a otra persona: el papel ya no le toca a quien compró.
    const titulares = await holdersOf(
      this.prisma,
      vigentes.map((t) => ({ id: t.id, order: orden }))
    );
    return { ...orden, boletos: vigentes.filter((t) => !givenAway(titulares.get(t.id), orden)) };
  }

  private elegidos(
    orden: Awaited<ReturnType<ImpresionService['ordenPara']>>,
    codigos?: string[]
  ): string[] {
    const pedidos = codigos?.length
      ? orden.boletos.filter((b) => codigos.includes(b.code))
      : orden.boletos;
    if (codigos?.length && pedidos.length !== new Set(codigos).size) {
      throw new BadRequestException('Uno de esos boletos ya no se puede imprimir.');
    }
    if (!pedidos.length) {
      throw new BadRequestException('Esta venta no tiene boletos por imprimir.');
    }
    if (pedidos.length > MAX_BOLETOS) {
      throw new BadRequestException(`Se imprimen hasta ${MAX_BOLETOS} boletos a la vez.`);
    }
    return pedidos.map((b) => b.id);
  }

  private async elegir(organizationId: string, id?: string) {
    const impresora = await this.prisma.posImpresora.findFirst({
      where: { organizationId, activa: true, ...(id ? { id } : {}) },
      orderBy: [{ predeterminada: 'desc' }, { createdAt: 'asc' }],
    });
    if (!impresora) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'NO_PRINTER',
        message: id
          ? 'Esa impresora ya no está disponible.'
          : 'Todavía no hay una impresora dada de alta.',
      });
    }
    return impresora;
  }

  private revisar(dto: EditarImpresoraDto) {
    if (dto.host != null && !esDireccionLocal(dto.host.trim())) {
      throw new BadRequestException(
        'La dirección debe ser de la red del recinto, por ejemplo 192.168.1.50.'
      );
    }
    const malo = dto.ajustes ? ajusteInvalido(dto.ajustes) : null;
    if (malo) throw new BadRequestException(`El ajuste «${malo}» no es válido.`);
    if (dto.nombre != null && !dto.nombre.trim()) {
      throw new BadRequestException('Ponle un nombre a la impresora.');
    }
    return {
      ...(dto.nombre != null ? { nombre: dto.nombre.trim() } : {}),
      ...(dto.ubicacion !== undefined ? { ubicacion: dto.ubicacion?.trim() || null } : {}),
      ...(dto.host != null ? { host: dto.host.trim() } : {}),
      ...(dto.puerto != null ? { puerto: dto.puerto } : {}),
      ...(dto.perfil != null ? { perfil: dto.perfil } : {}),
      ...(dto.ajustes != null ? { ajustes: dto.ajustes as Prisma.InputJsonObject } : {}),
      ...(typeof dto.activa === 'boolean' ? { activa: dto.activa } : {}),
    };
  }

  private async exigir(tx: Prisma.TransactionClient, organizationId: string, id: string) {
    const impresora = await tx.posImpresora.findFirst({ where: { id, organizationId } });
    if (!impresora) throw new NotFoundException('No se encontró esa impresora.');
    return impresora;
  }

  private quitarPredeterminada(tx: Prisma.TransactionClient, organizationId: string) {
    return tx.posImpresora.updateMany({
      where: { organizationId, predeterminada: true },
      data: { predeterminada: false },
    });
  }

  private async candado(tx: Prisma.TransactionClient, llave: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${llave}))`;
  }

  private anotar(
    tx: Prisma.TransactionClient,
    action: string,
    impresora: PosImpresora,
    userId: string
  ) {
    return tx.auditEvent.create({
      data: {
        action,
        entityType: 'PosImpresora',
        entityId: impresora.id,
        organizationId: impresora.organizationId,
        userId,
        metadata: {
          nombre: impresora.nombre,
          host: impresora.host,
          puerto: impresora.puerto,
          perfil: impresora.perfil,
        },
      },
    });
  }

  private vista(i: PosImpresora) {
    return {
      id: i.id,
      nombre: i.nombre,
      ubicacion: i.ubicacion,
      host: i.host,
      puerto: i.puerto,
      perfil: i.perfil,
      ajustes: i.ajustes,
      activa: i.activa,
      predeterminada: i.predeterminada,
      ultimaVezEn: i.ultimaVezEn,
      ultimoError: i.ultimoError,
    };
  }

  private resumen(f: PosImpresion) {
    return {
      id: f.id,
      llave: f.llave,
      tipo: f.tipo,
      estado: f.estado,
      copia: f.copia,
      boletos: f.ticketIds.length,
      impresoraNombre: f.impresoraNombre,
      detalle: f.detalle,
      createdAt: f.createdAt,
    };
  }
}
