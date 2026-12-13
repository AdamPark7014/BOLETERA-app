import { createHmac } from 'crypto';
import { buildQrPayload } from '@boletera/crypto';
import { ROLES_KEY } from '../auth/roles.decorator';
import { AccessController } from './access.controller';
import { isEventDay, keysExpireAt } from './access.manifest-keys';
import { AccessService } from './access.service';

const SECRET = 'prueba-clave-del-qr-0123456789-abcdefghij';
const EVENT_ID = 'ev-ballet';

/** Evento de las 20:00 hora de México (UTC-6, sin horario de verano en diciembre). */
const STARTS = new Date('2026-12-14T02:00:00.000Z'); // 13-dic 20:00 en CDMX
const baseEvent = {
  id: EVENT_ID,
  title: 'Ballet',
  organizationId: 'org-a',
  startsAt: STARTS,
  endsAt: new Date('2026-12-14T04:00:00.000Z'),
  timezone: 'America/Mexico_City',
  status: 'SCHEDULED',
};

const gate = { organizationId: 'org-a', role: 'SCANNER', userId: 'u-scan' };

/** Lo que hace RotatingTicketCode.kt en el teléfono: ventana de 15 s, HMAC con la clave del boleto. */
function phoneVerifies(k: string, qr: string, nowMs: number): boolean {
  const { t, e, s } = JSON.parse(qr) as { t: string; e: string; s: string };
  const key = Buffer.from(k, 'hex');
  const window = Math.floor(nowMs / 15_000);
  return [window, window - 1].some(
    (w) =>
      createHmac('sha256', key).update(`v2:${t}:${e}:${w}`).digest('hex').slice(0, 32) ===
      s.replace(/^v2\./, '')
  );
}

describe('manifiesto de la puerta · claves por boleto', () => {
  const savedSecret = process.env.TICKET_QR_SECRET;
  beforeAll(() => {
    process.env.TICKET_QR_SECRET = SECRET;
  });
  afterAll(() => {
    if (savedSecret === undefined) delete process.env.TICKET_QR_SECRET;
    else process.env.TICKET_QR_SECRET = savedSecret;
  });

  function build(event: Partial<typeof baseEvent> | null = {}) {
    const prisma = {
      event: {
        findUnique: jest.fn().mockResolvedValue(event === null ? null : { ...baseEvent, ...event }),
      },
      ticket: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't-1', status: 'SOLD', keyEpoch: 0 },
          { id: 't-2', status: 'USED', keyEpoch: 2 },
        ]),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new AccessService(prisma as never, audit as never);
    return { service, prisma, audit };
  }

  // Día del evento: 13-dic 12:00 hora de México.
  const eventDay = new Date('2026-12-13T18:00:00.000Z');

  describe('solo el día del evento', () => {
    it('el día del evento entrega `k` por boleto, anuncia el vencimiento y deja bitácora', async () => {
      const { service, audit } = build();
      const res = await service.getEventManifest(EVENT_ID, gate, { withKeys: true }, eventDay);

      expect(res.keys).toEqual({ included: true, expiresAt: expect.any(String) });
      expect(res.entries).toHaveLength(2);
      for (const e of res.entries as unknown as { k?: string }[])
        expect(e.k).toMatch(/^[0-9a-f]{64}$/);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'access.manifest.keys_issued',
          entityId: EVENT_ID,
          organizationId: 'org-a',
          userId: 'u-scan',
        })
      );
      // La bitácora nunca lleva las claves.
      expect(JSON.stringify(audit.log.mock.calls)).not.toMatch(/[0-9a-f]{64}/);
    });

    it('días antes: la lista sí, las claves no', async () => {
      const { service, audit } = build();
      const res = await service.getEventManifest(
        EVENT_ID,
        gate,
        { withKeys: true },
        new Date('2026-12-10T18:00:00.000Z')
      );
      expect(res.keys).toEqual({ included: false, expiresAt: null, reason: 'NOT_EVENT_DAY' });
      expect(res.entries).toHaveLength(2);
      for (const e of res.entries as unknown as { k?: string }[]) expect(e.k).toBeUndefined();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('la víspera, aunque falten pocas horas: la lista sí, las claves no', async () => {
      const { service, audit } = build();
      // 12-dic 23:00 hora de México: faltan 21 h para el inicio (antes entraba por el margen de ±12 h).
      const res = await service.getEventManifest(
        EVENT_ID,
        gate,
        { withKeys: true },
        new Date('2026-12-13T05:00:00.000Z')
      );
      expect(res.keys).toMatchObject({ included: false, reason: 'NOT_EVENT_DAY' });
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('un día después: sin claves', async () => {
      const { service } = build();
      const res = await service.getEventManifest(
        EVENT_ID,
        gate,
        { withKeys: true },
        new Date('2026-12-15T18:00:00.000Z')
      );
      expect(res.keys).toMatchObject({ included: false, reason: 'NOT_EVENT_DAY' });
    });

    it('evento cancelado: sin claves aunque sea su día', async () => {
      const { service } = build({ status: 'CANCELLED' });
      const res = await service.getEventManifest(EVENT_ID, gate, { withKeys: true }, eventDay);
      expect(res.keys).toMatchObject({ included: false, reason: 'EVENT_CANCELLED' });
    });

    it('sin pedirlas (`keys=1`) la respuesta es la de siempre: ni `k` ni `keys`', async () => {
      const { service, audit } = build();
      const res = await service.getEventManifest(EVENT_ID, gate, {}, eventDay);
      expect(res).not.toHaveProperty('keys');
      expect(Object.keys((res.entries as object[])[0]).sort()).toEqual(['h', 'id', 'st']);
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('isEventDay: solo el día local del evento; sin margen antes de la medianoche local', () => {
      const ev = { startsAt: STARTS, endsAt: baseEvent.endsAt, timezone: 'America/Mexico_City' }; // 13-dic 20:00-22:00 local
      // Mismo día local aunque en UTC ya sea el 14.
      expect(isEventDay(ev, new Date('2026-12-13T06:00:00Z'))).toBe(true); // 00:00 local exacto
      expect(isEventDay(ev, new Date('2026-12-13T14:00:00Z'))).toBe(true); // 08:00 local
      expect(isEventDay(ev, new Date('2026-12-14T05:30:00Z'))).toBe(true); // 23:30 local
      // Un minuto antes de la medianoche local de la víspera: NO (antes había ±12 h).
      expect(isEventDay(ev, new Date('2026-12-13T05:59:00Z'))).toBe(false); // 23:59 del 12
      expect(isEventDay(ev, new Date('2026-12-12T20:00:00Z'))).toBe(false);
      // Después de la ventana: no.
      expect(isEventDay(ev, new Date('2026-12-14T16:00:00Z'))).toBe(false); // 10:00 local del 14
      // Zona inválida cae en Ciudad de México.
      expect(
        isEventDay({ startsAt: STARTS, timezone: 'Mars/Olympus' }, new Date('2026-12-13T14:00:00Z'))
      ).toBe(true);
    });

    it('isEventDay: una función nocturna sigue dentro pasada la medianoche, hasta el vencimiento', () => {
      // 13-dic 22:00 local a 14-dic 03:00 local.
      const ev = {
        startsAt: new Date('2026-12-14T04:00:00Z'),
        endsAt: new Date('2026-12-14T09:00:00Z'),
        timezone: 'America/Mexico_City',
      };
      expect(isEventDay(ev, new Date('2026-12-14T07:00:00Z'))).toBe(true); // 01:00 local del 14
      expect(isEventDay(ev, new Date('2026-12-14T11:30:00Z'))).toBe(true); // 05:30 local (fin + 2.5 h)
      expect(isEventDay(ev, new Date('2026-12-14T12:30:00Z'))).toBe(false); // 06:30 local: ya venció
    });

    it('isEventDay: el cambio de día se calcula en la zona del evento, no en la del servidor', () => {
      // 20:00 en Tokio (UTC+9) del 13-dic = 11:00 UTC del 13-dic.
      const tokyo = { startsAt: new Date('2026-12-13T11:00:00Z'), timezone: 'Asia/Tokyo' };
      expect(isEventDay(tokyo, new Date('2026-12-12T15:00:00Z'))).toBe(true); // 00:00 del 13 en Tokio
      expect(isEventDay(tokyo, new Date('2026-12-12T14:59:00Z'))).toBe(false); // 23:59 del 12 en Tokio
      // Nepal (UTC+5:45): la medianoche local cae en un cuarto de hora.
      const nepal = { startsAt: new Date('2026-12-13T14:00:00Z'), timezone: 'Asia/Kathmandu' };
      expect(isEventDay(nepal, new Date('2026-12-12T18:15:00Z'))).toBe(true); // 00:00 del 13 en Katmandú
      expect(isEventDay(nepal, new Date('2026-12-12T18:14:00Z'))).toBe(false);
    });

    it('keysExpireAt: lo más tarde entre 3 h tras el fin y la medianoche local', () => {
      // Inicio 20:00 local, fin 22:00 local → fin + 3 h = 01:00 local del 14; medianoche = 00:00 → 01:00.
      expect(
        keysExpireAt({
          startsAt: STARTS,
          endsAt: baseEvent.endsAt,
          timezone: 'America/Mexico_City',
        }).toISOString()
      ).toBe('2026-12-14T07:00:00.000Z');
      // Función de mañana (08:00 local) sin fin: inicio + 12 h = 20:00; medianoche local 00:00 del 14.
      const morning = new Date('2026-12-13T14:00:00.000Z');
      expect(
        keysExpireAt({
          startsAt: morning,
          endsAt: null,
          timezone: 'America/Mexico_City',
        }).toISOString()
      ).toBe('2026-12-14T06:00:00.000Z');
    });
  });

  describe('quién y de qué organización', () => {
    it.each(['CUSTOMER', 'PROMOTER', 'FINANCE', 'SUPPORT', undefined])(
      'el rol %s recibe 403 y no se consulta nada',
      async (role) => {
        const { service, prisma } = build();
        await expect(
          service.getEventManifest(
            EVENT_ID,
            { ...gate, role: role as string },
            { withKeys: true },
            eventDay
          )
        ).rejects.toMatchObject({ status: 403 });
        expect(prisma.event.findUnique).not.toHaveBeenCalled();
        expect(prisma.ticket.findMany).not.toHaveBeenCalled();
      }
    );

    it.each(['SCANNER', 'TAQUILLA', 'ADMIN'])(
      'el rol de puerta %s de la organización recibe las claves',
      async (role) => {
        const { service } = build();
        const res = await service.getEventManifest(
          EVENT_ID,
          { ...gate, role },
          { withKeys: true },
          eventDay
        );
        expect(res.keys).toMatchObject({ included: true });
      }
    );

    it('otra organización: 403 sin leer ni un boleto', async () => {
      const { service, prisma, audit } = build({ organizationId: 'org-b' });
      await expect(
        service.getEventManifest(EVENT_ID, gate, { withKeys: true }, eventDay)
      ).rejects.toMatchObject({ status: 403 });
      expect(prisma.ticket.findMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('un usuario de puerta sin organización: 403', async () => {
      const { service } = build();
      await expect(
        service.getEventManifest(EVENT_ID, { ...gate, organizationId: null }, {}, eventDay)
      ).rejects.toMatchObject({ status: 403 });
    });

    it('también la lista sin claves se filtra por organización (el hueco que había)', async () => {
      const { service, prisma } = build({ organizationId: 'org-b' });
      await expect(service.getEventManifest(EVENT_ID, gate, {}, eventDay)).rejects.toMatchObject({
        status: 403,
      });
      expect(prisma.ticket.findMany).not.toHaveBeenCalled();
    });

    it('un SUPER_ADMIN de otra organización ve la lista pero NO recibe `k`', async () => {
      for (const organizationId of [null, 'org-c']) {
        const { service, audit } = build({ organizationId: 'org-b' });
        const res = await service.getEventManifest(
          EVENT_ID,
          { role: 'SUPER_ADMIN', organizationId, userId: 'u-super' },
          { withKeys: true },
          eventDay
        );
        expect(res.keys).toEqual({
          included: false,
          expiresAt: null,
          reason: 'OTHER_ORGANIZATION',
        });
        expect(res.entries).toHaveLength(2);
        for (const e of res.entries as unknown as { k?: string }[]) expect(e.k).toBeUndefined();
        expect(audit.log).not.toHaveBeenCalled();
      }
    });

    it('un SUPER_ADMIN de la organización dueña sí recibe las claves', async () => {
      const { service } = build();
      const res = await service.getEventManifest(
        EVENT_ID,
        { role: 'SUPER_ADMIN', organizationId: 'org-a', userId: 'u-super' },
        { withKeys: true },
        eventDay
      );
      expect(res.keys).toMatchObject({ included: true });
    });

    it('SUPER_ADMIN cruza organizaciones; un evento inexistente da 404', async () => {
      const { service } = build({ organizationId: 'org-b' });
      await expect(
        service.getEventManifest(
          EVENT_ID,
          { role: 'SUPER_ADMIN', organizationId: null },
          {},
          eventDay
        )
      ).resolves.toMatchObject({ eventId: EVENT_ID });

      const missing = build(null);
      await expect(
        missing.service.getEventManifest('nada', gate, {}, eventDay)
      ).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  describe('la clave `k` valida el mismo código que el QR', () => {
    it('un código generado como el del QR se valida en el teléfono solo con `k`', async () => {
      const { service } = build();
      const now = new Date('2026-12-13T18:00:07.000Z');
      const res = await service.getEventManifest(EVENT_ID, gate, { withKeys: true }, now);
      const entries = res.entries as unknown as { id: string; k: string }[];

      for (const [entry, epoch] of [
        [entries[0], 0],
        [entries[1], 2], // boleto transferido: época 2
      ] as const) {
        const qr = buildQrPayload(entry.id, EVENT_ID, SECRET, epoch);
        expect(phoneVerifies(entry.k, qr, Date.now())).toBe(true);
      }
    });

    it('la clave de un boleto no sirve para otro ni para un código viejo de otra época', async () => {
      const { service } = build();
      const res = await service.getEventManifest(EVENT_ID, gate, { withKeys: true }, eventDay);
      const [a, b] = res.entries as unknown as { id: string; k: string }[];
      expect(a.k).not.toBe(b.k);

      // La clave de t-1 no valida el QR de t-2.
      expect(phoneVerifies(a.k, buildQrPayload(b.id, EVENT_ID, SECRET, 2), Date.now())).toBe(false);
      // t-2 va en época 2: el QR que firmaría el teléfono de quien lo regaló (época 0) ya no vale.
      expect(phoneVerifies(b.k, buildQrPayload(b.id, EVENT_ID, SECRET, 0), Date.now())).toBe(false);
      // Un código de otro evento tampoco.
      expect(phoneVerifies(a.k, buildQrPayload(a.id, 'ev-otro', SECRET, 0), Date.now())).toBe(
        false
      );
    });

    it('la clave nunca es el secreto maestro y no lo revela', async () => {
      const { service } = build();
      const res = await service.getEventManifest(EVENT_ID, gate, { withKeys: true }, eventDay);
      const text = JSON.stringify(res);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(Buffer.from(SECRET).toString('hex'));
    });
  });

  describe('controlador', () => {
    it('manda Cache-Control: no-store y pasa organización, rol y usuario del token', async () => {
      const access = { getEventManifest: jest.fn().mockResolvedValue({ ok: true }) };
      const controller = new AccessController(access as never);
      const res = { setHeader: jest.fn() };

      await controller.manifest(
        { user: { sub: 'u-scan', role: 'SCANNER', organizationId: 'org-a' } },
        res as never,
        EVENT_ID,
        'cur',
        '500',
        '1'
      );

      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
      expect(access.getEventManifest).toHaveBeenCalledWith(
        EVENT_ID,
        { organizationId: 'org-a', role: 'SCANNER', userId: 'u-scan' },
        { cursor: 'cur', limit: 500, withKeys: true }
      );
    });

    it('sin `keys=1` no pide claves, y la ruta solo admite roles de puerta', async () => {
      const access = { getEventManifest: jest.fn().mockResolvedValue({}) };
      const controller = new AccessController(access as never);
      await controller.manifest(
        { user: { sub: 'u', role: 'TAQUILLA', organizationId: 'org-a' } },
        { setHeader: jest.fn() } as never,
        EVENT_ID
      );
      expect(access.getEventManifest.mock.calls[0][2]).toMatchObject({ withKeys: false });

      const roles: string[] = Reflect.getMetadata(ROLES_KEY, AccessController.prototype.manifest);
      expect(roles).toEqual(
        expect.arrayContaining(['SCANNER', 'TAQUILLA', 'ADMIN', 'SUPER_ADMIN'])
      );
      expect(roles).not.toContain('CUSTOMER');
      expect(roles).not.toContain('PROMOTER');
    });
  });
});
