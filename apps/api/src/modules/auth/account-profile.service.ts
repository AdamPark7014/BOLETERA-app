import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { EmailCodeLoginService } from './email-code-login.service';
import { markEmailVerified } from './email-verification';
import { invalidateUserAuthCache } from './jwt.strategy';

/** Nombre, apellido y celular como los valida el alta (México, +52 y 10 dígitos). */
export function normalizeProfilePatch(body: {
  fullName?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  phone?: unknown;
}) {
  const out: { firstName?: string; lastName?: string; phone?: string | null } = {};
  const clean = (v: unknown) =>
    String(v ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  if (body.fullName !== undefined) {
    const full = clean(body.fullName);
    if (!full || full.length > 160) throw new BadRequestException('Escribe tu nombre completo.');
    const [first, ...rest] = full.split(' ');
    out.firstName = first;
    out.lastName = rest.join(' ');
  } else {
    if (body.firstName !== undefined) out.firstName = clean(body.firstName);
    if (body.lastName !== undefined) out.lastName = clean(body.lastName);
  }
  if (out.firstName !== undefined && (!out.firstName || out.firstName.length > 80)) {
    throw new BadRequestException('Escribe tu nombre.');
  }
  if (out.lastName !== undefined && out.lastName.length > 80) {
    throw new BadRequestException('El apellido es muy largo.');
  }
  if (body.phone !== undefined) {
    const raw = body.phone == null ? '' : String(body.phone).trim();
    if (!raw) {
      out.phone = null;
    } else {
      const digits = raw.replace(/\D/g, '');
      const national = digits.length === 12 && digits.startsWith('52') ? digits.slice(2) : digits;
      if (national.length !== 10) throw new BadRequestException('El celular lleva 10 dígitos.');
      out.phone = `+52${national}`;
    }
  }
  if (!Object.keys(out).length) throw new BadRequestException('No hay nada que cambiar.');
  return out;
}

/**
 * Editar la cuenta desde la app (Adam, 20-12-2026). El correo no se cambia aquí: es la
 * llave de los boletos y de las transferencias.
 */
@Injectable()
export class AccountProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly codeLogin: EmailCodeLoginService
  ) {}

  /** Nombre y celular. No es un cambio de seguridad: conserva `updatedAt` (no cierra sesiones). */
  async update(userId: string, body: Parameters<typeof normalizeProfilePatch>[0]) {
    const patch = normalizeProfilePatch(body ?? {});
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, active: true, updatedAt: true },
    });
    if (!user?.active) throw new UnauthorizedException();
    await this.prisma.user.update({
      where: { id: userId },
      data: { ...patch, updatedAt: user.updatedAt },
    });
    return this.auth.me(userId);
  }

  /**
   * Cambiar la contraseña pidiendo la actual. Una cuenta que entraba solo con código
   * (o con Google/Apple) crea la suya con el código que llega al correo.
   * Cierra la sesión en los demás aparatos y devuelve una sesión nueva para este.
   */
  async changePassword(
    userId: string,
    body: { currentPassword?: unknown; newPassword?: unknown; code?: unknown }
  ) {
    const next = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (next.length < 8 || next.length > 128) {
      throw new BadRequestException('La contraseña nueva necesita 8 caracteres o más.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.active) throw new UnauthorizedException();
    if (user.password) {
      const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      if (!current || !(await bcrypt.compare(current, user.password))) {
        throw new BadRequestException('La contraseña actual no coincide.');
      }
      if (await bcrypt.compare(next, user.password)) {
        throw new BadRequestException('La contraseña nueva es igual a la actual.');
      }
    } else {
      if (body.code == null || body.code === '') {
        throw new BadRequestException(
          'Tu cuenta no tiene contraseña. Pide un código al correo para crear una.'
        );
      }
      const owner = await this.codeLogin.consumeCode(user.email, body.code);
      if (owner !== user.id) throw new BadRequestException('El código no es de esta cuenta.');
      // El código llegó a su correo: queda probado antes de poner la contraseña.
      await markEmailVerified(this.prisma, user.id);
    }
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password: await bcrypt.hash(next, 10),
        passwordResetToken: null,
        passwordResetAt: null,
      },
    });
    invalidateUserAuthCache(user.id);
    return this.auth.issueSession(updated);
  }
}
