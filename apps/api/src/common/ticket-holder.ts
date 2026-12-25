import { normalizeEmail, sameEmail } from './email-match';
import { isExemptFromCode } from './review-accounts';

/**
 * De quién es HOY un boleto y qué le toca ver a cada cuenta (25-12-2026). Un solo sitio: cartera, lista, detalle,
 * PDF, QR, transferencias y reventa preguntan aquí.
 *
 * Es de la cuenta si es la titular (quien aceptó la última transferencia o, sin ella, la dueña de la orden) o si el
 * correo del portador es el suyo Y lo tiene verificado. Un correo sin verificar no prueba nada.
 */

export type HolderOrder = {
  userId?: string | null;
  buyerEmail?: string | null;
  createdAt?: Date | null;
  completedAt?: Date | null;
} | null;

export type AcceptedTransfer = { toUserId: string | null; acceptedAt?: Date | null };

/** Titular por cuenta: quién y si lo es por una transferencia aceptada o por la compra. */
export type Holder = { id: string | null; byTransfer: boolean };

export const HOLDER_ORDER_SELECT = {
  userId: true,
  buyerEmail: true,
  createdAt: true,
  completedAt: true,
} as const;

/**
 * La transferencia solo cuenta si es posterior a la compra que hoy ampara el boleto: tras una reventa (o una
 * devolución y nueva venta) el boleto pasa a otra orden y las transferencias de antes ya no dan derecho a nada.
 */
export function holderFrom(
  last: AcceptedTransfer | null | undefined,
  order: HolderOrder | undefined
): Holder {
  if (last) {
    const since = order?.completedAt ?? order?.createdAt ?? null;
    if (!since || !last.acceptedAt || last.acceptedAt.getTime() >= since.getTime()) {
      return { id: last.toUserId ?? null, byTransfer: true };
    }
  }
  return { id: order?.userId ?? null, byTransfer: false };
}

/** Se regaló y no ha vuelto: ya no es de quien lo compró. */
export function givenAway(
  holder: Holder | null | undefined,
  order: HolderOrder | undefined
): boolean {
  return !!holder?.byTransfer && holder.id !== (order?.userId ?? null);
}

/**
 * ¿Lo porta esta cuenta, sin mirar correos verificados? Quien lo recibió por transferencia, o quien lo compró y el
 * boleto sigue a nombre del correo de esa compra (si cambió de nombre sin transferencia, ya no es de quien compró).
 */
export function holdsByAccount(
  userId: string,
  holder: Holder | null | undefined,
  ticketEmail: string | null | undefined,
  orderEmail: string | null | undefined
): boolean {
  if (!holder?.id || holder.id !== userId) return false;
  return holder.byTransfer || !ticketEmail || !orderEmail || sameEmail(ticketEmail, orderEmail);
}

/** ¿Este boleto es de la cuenta? Titular por cuenta, o correo del portador ya verificado. */
export function isMine(
  me: { userId: string; verified: string | null },
  holder: Holder | null | undefined,
  ticketEmail: string | null | undefined,
  orderEmail: string | null | undefined
): boolean {
  if (holdsByAccount(me.userId, holder, ticketEmail, orderEmail)) return true;
  // Regalado, el correo de la compra ya no manda (tampoco si quien lo recibió borró su cuenta).
  const email = ticketEmail ?? (holder?.byTransfer ? null : orderEmail);
  return !!me.verified && sameEmail(email, me.verified);
}

type TransferReader = {
  ticketTransfer: {
    findFirst: (args: {
      where: { ticketId: string; status: 'ACCEPTED' };
      orderBy: { acceptedAt: 'desc' };
      select: { toUserId: true; acceptedAt: true };
    }) => Promise<AcceptedTransfer | null>;
  };
};

export async function holderOf(
  prisma: TransferReader,
  ticketId: string,
  order: HolderOrder | undefined
): Promise<Holder> {
  const last = await prisma.ticketTransfer.findFirst({
    where: { ticketId, status: 'ACCEPTED' },
    orderBy: { acceptedAt: 'desc' },
    select: { toUserId: true, acceptedAt: true },
  });
  return holderFrom(last, order);
}

/**
 * Cuenta que hoy puede mover el boleto (regalarlo, venderlo, ponerle nombre): quien lo recibió o, si nunca se
 * transfirió, quien lo compró. `null` si no hay ninguna.
 */
export async function currentHolderId(
  prisma: TransferReader,
  ticketId: string,
  order: HolderOrder | undefined,
  ticketEmail?: string | null
): Promise<string | null> {
  const holder = await holderOf(prisma, ticketId, order);
  return holder.id && holdsByAccount(holder.id, holder, ticketEmail, order?.buyerEmail)
    ? holder.id
    : null;
}

/** Titular de muchos boletos con una sola consulta. */
export async function holdersOf(
  prisma: {
    ticketTransfer: {
      findMany: (args: {
        where: { ticketId: { in: string[] }; status: 'ACCEPTED' };
        orderBy: { acceptedAt: 'desc' };
        select: { ticketId: true; toUserId: true; acceptedAt: true };
      }) => Promise<Array<AcceptedTransfer & { ticketId: string }>>;
    };
  },
  tickets: Array<{ id: string; order: HolderOrder | undefined }>
): Promise<Map<string, Holder>> {
  const rows = tickets.length
    ? await prisma.ticketTransfer.findMany({
        where: { ticketId: { in: tickets.map((t) => t.id) }, status: 'ACCEPTED' },
        orderBy: { acceptedAt: 'desc' },
        select: { ticketId: true, toUserId: true, acceptedAt: true },
      })
    : [];
  const last = new Map<string, AcceptedTransfer>();
  for (const row of rows ?? []) if (!last.has(row.ticketId)) last.set(row.ticketId, row);
  return new Map(tickets.map((t) => [t.id, holderFrom(last.get(t.id), t.order)]));
}

export type AccountEmail = {
  /** Correo de la cuenta, en minúsculas. */
  email: string;
  /** El correo SOLO si la cuenta probó que es suyo; si no, `null`. */
  verified: string | null;
  /** Hay que pedirle el código (no al personal ni a las cuentas de revisión, que nunca se molestan). */
  verificationPending: boolean;
};

/** Se lee de la base en el servidor: lo que diga el token no cuenta. */
export async function accountEmail(
  prisma: {
    user: {
      findUnique: (args: {
        where: { id: string };
        select: { email: true; emailVerified: true; role: true };
      }) => Promise<{ email: string; emailVerified: boolean; role?: string } | null>;
    };
  },
  userId: string
): Promise<AccountEmail | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true, role: true },
  });
  if (!user) return null;
  const email = normalizeEmail(user.email);
  return {
    email,
    verified: user.emailVerified ? email : null,
    verificationPending: !user.emailVerified && !isExemptFromCode({ role: user.role ?? '', email }),
  };
}

/** 403 de «tu correo coincide, pero falta confirmarlo»: las apps y la web ofrecen entrar con código. */
export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED';

export function emailNotVerifiedBody(message?: string) {
  return {
    statusCode: 403,
    code: EMAIL_NOT_VERIFIED_CODE,
    message:
      message ??
      'Confirma tu correo para ver tus compras y boletos recibidos: entra con un código al correo.',
  };
}
