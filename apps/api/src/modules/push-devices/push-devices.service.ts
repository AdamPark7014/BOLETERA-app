import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Aparatos activos por usuario: más que eso casi siempre son tokens viejos. */
export const PUSH_DEVICES_PER_USER = 10;

const PLATFORMS = new Set(['ANDROID', 'IOS']);

export function normalizePushDevice(body: {
  platform?: unknown;
  token?: unknown;
  appVersion?: unknown;
  locale?: unknown;
}) {
  const platform = String(body.platform ?? '')
    .trim()
    .toUpperCase();
  if (!PLATFORMS.has(platform)) throw new BadRequestException('platform: ANDROID o IOS.');
  const token = String(body.token ?? '').trim();
  if (token.length < 16 || token.length > 512 || /\s/.test(token)) {
    throw new BadRequestException('token inválido.');
  }
  const short = (v: unknown, max: number) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s ? s.slice(0, max) : null;
  };
  return {
    platform,
    token,
    appVersion: short(body.appVersion, 32),
    locale: short(body.locale, 16),
  };
}

/**
 * Registro de teléfonos para avisos push (Adam, 20-12-2026). Solo guarda; el envío
 * con Firebase y APNs se conecta cuando Adam dé el proyecto y la llave `.p8`.
 */
@Injectable()
export class PushDevicesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Alta o renovación. Si el token era de otra cuenta (mismo teléfono), pasa a esta. */
  async register(userId: string, body: Parameters<typeof normalizePushDevice>[0]) {
    const d = normalizePushDevice(body);
    const now = new Date();
    const device = await this.prisma.pushDevice.upsert({
      where: { token: d.token },
      create: { userId, ...d, lastSeenAt: now },
      update: { userId, ...d, lastSeenAt: now, disabledAt: null },
      select: { id: true, platform: true, lastSeenAt: true },
    });
    // Los más viejos por encima del tope se apagan (no se borran: se ve qué pasó).
    const active = await this.prisma.pushDevice.findMany({
      where: { userId, disabledAt: null },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true },
    });
    const extra = active.slice(PUSH_DEVICES_PER_USER).map((x) => x.id);
    if (extra.length) {
      await this.prisma.pushDevice.updateMany({
        where: { id: { in: extra } },
        data: { disabledAt: now },
      });
    }
    return { ok: true, device };
  }

  /** Al cerrar sesión: el teléfono deja de recibir avisos de esta cuenta. */
  async unregister(userId: string, token: unknown) {
    const t = typeof token === 'string' ? token.trim() : '';
    if (!t) throw new BadRequestException('token requerido.');
    await this.prisma.pushDevice.updateMany({
      where: { userId, token: t, disabledAt: null },
      data: { disabledAt: new Date() },
    });
    return { ok: true };
  }

  async list(userId: string) {
    const devices = await this.prisma.pushDevice.findMany({
      where: { userId, disabledAt: null },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, platform: true, appVersion: true, lastSeenAt: true, createdAt: true },
    });
    return { devices };
  }
}
