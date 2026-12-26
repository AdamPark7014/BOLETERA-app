import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { OrderStatus, type Currency, type Prisma } from '@prisma/client';

/**
 * Cobros que no son órdenes de boletos (reventa, abonos y membresías) que entraron y no se pudieron entregar. Viven en
 * su propia tabla con PENDING_REFUND: aquí se leen juntos, y una persona los cierra cuando ya devolvió el dinero en el
 * portal del banco. No se llama a ninguna pasarela.
 */
export const TIPOS_DE_COBRO_EXTERNO = ['reventa', 'abono', 'membresia'] as const;
export type TipoDeCobroExterno = (typeof TIPOS_DE_COBRO_EXTERNO)[number];

export type CobroExternoPorDevolver = {
  tipo: TipoDeCobroExterno;
  id: string;
  folio: string;
  concepto: string;
  comprador: string;
  correo: string;
  monto: number;
  moneda: Currency;
  formaDePago: string;
  /** Referencia del cobro en el banco, para encontrarlo en su portal. */
  referencia: string | null;
  motivo: string | null;
  desde: Date;
};

const ENTIDAD: Record<TipoDeCobroExterno, string> = {
  reventa: 'ResaleCheckout',
  abono: 'SeasonPassCheckout',
  membresia: 'MembershipCheckout',
};

/** Lo que anota `settleExternalCharge` cuando el dinero entró y no se pudo entregar. */
export const COBRO_EXTERNO_SIN_ENTREGAR = [
  'resale.listing_unavailable',
  'season_pass.sold_out',
  'membership.cancelled',
  'membership.plan_full',
] as const;
const ACCIONES = [...COBRO_EXTERNO_SIN_ENTREGAR, 'payment.settlement_mismatch'];

const COMUN = {
  id: true,
  publicId: true,
  buyerName: true,
  buyerEmail: true,
  amount: true,
  currency: true,
  paymentMethod: true,
  updatedAt: true,
} as const;

export async function cobrosExternosPorDevolver(
  db: Prisma.TransactionClient,
  organizationId: string
): Promise<CobroExternoPorDevolver[]> {
  const where = { organizationId, status: OrderStatus.PENDING_REFUND };
  const [reventas, abonos, membresias] = await Promise.all([
    db.resaleCheckout.findMany({
      where,
      select: {
        ...COMUN,
        listing: { select: { ticket: { select: { event: { select: { title: true } } } } } },
      },
    }),
    db.seasonPassCheckout.findMany({
      where,
      select: { ...COMUN, seasonPass: { select: { name: true } } },
    }),
    db.membershipCheckout.findMany({
      where,
      select: { ...COMUN, plan: { select: { name: true } } },
    }),
  ]);
  const filas = [
    ...reventas.map((c) => ({
      ...c,
      tipo: 'reventa' as const,
      concepto: c.listing.ticket.event.title,
    })),
    ...abonos.map((c) => ({ ...c, tipo: 'abono' as const, concepto: c.seasonPass.name })),
    ...membresias.map((c) => ({ ...c, tipo: 'membresia' as const, concepto: c.plan.name })),
  ];
  if (!filas.length) return [];

  // Lo que de verdad cobró el banco y por qué no se entregó quedó en la bitácora: el `Payment` se deshizo con la entrega.
  const rastros = await db.auditEvent.findMany({
    where: { entityId: { in: filas.map((f) => f.id) }, action: { in: ACCIONES } },
    orderBy: { createdAt: 'asc' },
    select: { entityId: true, metadata: true },
  });
  const rastro = new Map(
    rastros.map((r) => [r.entityId, (r.metadata ?? {}) as Record<string, unknown>])
  );
  return filas
    .map((f) => {
      const meta = rastro.get(f.id) ?? {};
      return {
        tipo: f.tipo,
        id: f.id,
        folio: f.publicId,
        concepto: f.concepto,
        comprador: f.buyerName,
        correo: f.buyerEmail,
        monto: typeof meta.settledAmount === 'number' ? meta.settledAmount : Number(f.amount),
        moneda: f.currency,
        formaDePago: f.paymentMethod,
        referencia: typeof meta.externalId === 'string' ? meta.externalId : null,
        motivo: typeof meta.message === 'string' ? meta.message : null,
        desde: f.updatedAt,
      };
    })
    .sort((a, b) => a.desde.getTime() - b.desde.getTime());
}

/** La persona ya devolvió el dinero en el portal: se cierra una sola vez y queda quién, cuánto y con qué referencia. */
export async function cerrarCobroExterno(
  db: Prisma.TransactionClient,
  p: {
    organizationId: string;
    tipo: string;
    id: string;
    referencia?: string;
    por: string;
    userId?: string;
  }
) {
  const tipo = TIPOS_DE_COBRO_EXTERNO.find((t) => t === p.tipo);
  if (!tipo) throw new BadRequestException('tipo debe ser reventa, abono o membresia');
  const referencia = p.referencia?.trim().slice(0, 120);
  if (!referencia) {
    throw new BadRequestException('Escribe la referencia de la devolución que da el banco');
  }
  const cobro = (await cobrosExternosPorDevolver(db, p.organizationId)).find(
    (c) => c.tipo === tipo && c.id === p.id
  );
  if (!cobro) throw new NotFoundException('Ese cobro no está pendiente de devolver');
  const cambio = {
    where: {
      id: cobro.id,
      organizationId: p.organizationId,
      status: OrderStatus.PENDING_REFUND,
    },
    data: { status: OrderStatus.REFUNDED },
  };
  const { count } =
    tipo === 'reventa'
      ? await db.resaleCheckout.updateMany(cambio)
      : tipo === 'abono'
        ? await db.seasonPassCheckout.updateMany(cambio)
        : await db.membershipCheckout.updateMany(cambio);
  if (count !== 1) throw new ConflictException('Otra persona ya marcó esta devolución');
  await db.auditEvent.create({
    data: {
      action: 'payment.external_refunded',
      entityType: ENTIDAD[tipo],
      entityId: cobro.id,
      organizationId: p.organizationId,
      userId: p.userId,
      metadata: {
        chargePublicId: cobro.folio,
        amount: cobro.monto,
        currency: cobro.moneda,
        externalId: cobro.referencia,
        reference: referencia,
        processedBy: p.por,
      },
    },
  });
  return { tipo, id: cobro.id, folio: cobro.folio, monto: cobro.monto, moneda: cobro.moneda };
}
