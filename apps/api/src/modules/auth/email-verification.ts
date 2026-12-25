import type { PrismaClient } from '@prisma/client';
import { emailEquals, GUEST_HOLDING_DOMAIN } from '../../common/email-match';
import { isExemptFromCode } from '../../common/review-accounts';
import { invalidateUserAuthCache } from './jwt.strategy';

/**
 * Qué pasa cuando una cuenta prueba que su correo es suyo (25-12-2026): código por correo, restablecer la contraseña
 * o Google/Apple que lo afirman.
 *
 * Quien haya registrado ese correo antes sin probarlo no conserva nada: fuera su contraseña, sus sesiones, su 2FA,
 * su CLABE y los Google o Apple que haya ligado. El personal y las cuentas de revisión de las tiendas no se tocan.
 */

/**
 * Cuenta que alguien puede abrir sin haber probado el correo: con contraseña, o con un proveedor que no lo afirma.
 * Las compras de invitado de ese correo no se le cuelgan (ver `OrdersService.createOrder`).
 */
export function hasUnprovenAccess(user: {
  emailVerified?: boolean | null;
  password?: string | null;
  provider?: string | null;
  providerId?: string | null;
}): boolean {
  if (user.emailVerified) return false;
  return !!user.password || (!!user.providerId && user.provider !== 'email');
}

type ClaimDb = Pick<PrismaClient, 'user' | 'order' | 'seasonPassPurchase'>;
type Db = ClaimDb & Pick<PrismaClient, 'session' | 'pushDevice' | 'userIdentity' | '$transaction'>;

/**
 * Las compras que esperaban a que el correo quedara probado pasan a su dueña: las de invitado apartadas (con sus
 * puntos) y los abonos vendidos en caja sin cuenta. Solo las de ese mismo correo.
 */
export async function claimHeldPurchases(
  db: ClaimDb,
  userId: string,
  email: string
): Promise<number> {
  await db.seasonPassPurchase.updateMany({
    where: { userId: null, buyerEmail: emailEquals(email) },
    data: { userId },
  });
  const where = {
    buyerEmail: emailEquals(email),
    user: { email: { endsWith: GUEST_HOLDING_DOMAIN } },
  };
  const held = await db.order.findMany({ where, select: { userId: true } });
  if (!held?.length) return 0;
  const holders = [...new Set(held.map((order) => order.userId))];
  const moved = await db.order.updateMany({
    where: { ...where, userId: { in: holders } },
    data: { userId },
  });
  const rows = await db.user.findMany({
    where: { id: { in: holders } },
    select: { loyaltyPoints: true },
  });
  const points = (rows ?? []).reduce((total, row) => total + (row.loyaltyPoints ?? 0), 0);
  if (points > 0) {
    await db.user.updateMany({ where: { id: { in: holders } }, data: { loyaltyPoints: 0 } });
    const me = await db.user.findUnique({
      where: { id: userId },
      select: { updatedAt: true },
    });
    await db.user.update({
      where: { id: userId },
      data: { loyaltyPoints: { increment: points }, updatedAt: me?.updatedAt },
    });
  }
  return moved.count;
}

/**
 * Marca el correo como probado. Si ya lo estaba, solo recoge compras apartadas.
 *
 * `keepPassword`: la contraseña la acaba de poner quien probó el correo (restablecer o crear contraseña).
 * `updatedAt` solo se mueve cuando hay algo que revocar; en el personal, las cuentas de revisión y las que nunca
 * tuvieron contraseña se conserva.
 */
export async function markEmailVerified(
  db: Db,
  userId: string,
  options: { keepPassword?: boolean; now?: Date } = {}
): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      emailVerified: true,
      updatedAt: true,
      password: true,
      provider: true,
      providerId: true,
    },
  });
  if (!user) return;
  // Ya probado: nada que revocar, pero se recoge lo que haya quedado apartado desde entonces.
  if (user.emailVerified) {
    await claimHeldPurchases(db, user.id, user.email);
    return;
  }
  const now = options.now ?? new Date();
  const proof = { emailVerified: true, emailVerifiedAt: now };

  // Sin contraseña ni proveedor nadie pudo abrir una sesión sin el correo: no hay nada que cerrarle a nadie.
  if (isExemptFromCode(user) || !hasUnprovenAccess(user)) {
    await db.user.update({
      where: { id: user.id },
      data: { ...proof, updatedAt: user.updatedAt },
    });
  } else {
    await db.$transaction([
      db.session.deleteMany({ where: { userId: user.id } }),
      db.pushDevice.deleteMany({ where: { userId: user.id } }),
      // Un Google o Apple ligado antes de probar el correo pudo ponerlo quien no es su dueña.
      db.userIdentity.deleteMany({ where: { userId: user.id } }),
      db.user.update({
        where: { id: user.id },
        data: {
          ...proof,
          ...(options.keepPassword ? {} : { password: null }),
          passwordResetToken: null,
          passwordResetAt: null,
          twoFactorEnabled: false,
          twoFactorSecret: null,
          resalePayoutClabe: null,
          resalePayoutClabeAt: null,
          // Entrar con Microsoft no prueba el correo: ese acceso no sobrevive.
          provider: 'email',
          providerId: null,
          updatedAt: now,
        },
      }),
    ]);
  }
  invalidateUserAuthCache(user.id);
  await claimHeldPurchases(db, user.id, user.email);
}
