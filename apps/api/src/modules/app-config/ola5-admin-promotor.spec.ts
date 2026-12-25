import { AdminService } from '../admin/admin.service';
import { InvitationsService } from '../auth/invitations.service';
import { channelGroup } from '../metrics/today-board.service';

/** Pedidos del admin y promotor de la app (20-12-2026). */
describe('Ola 5: admin y promotor', () => {
  it('agrupa los canales como los enseña la app', () => {
    expect(channelGroup('WEB')).toBe('web');
    expect(channelGroup('MOBILE')).toBe('app');
    expect(channelGroup('TAQUILLA')).toBe('taquilla');
    expect(channelGroup('COURTESY')).toBe('other');
  });

  describe('cancelar una orden', () => {
    const build = (status: string, intentStatus = 'FAILED') => {
      const prisma = {
        order: {
          findFirst: jest.fn().mockResolvedValue({ id: 'o1', publicId: 'BT-1', status }),
          findUnique: jest.fn().mockResolvedValue({ status }),
          findMany: jest.fn().mockResolvedValue([{ id: 'o1', status }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        paymentIntent: {
          findMany: jest.fn().mockResolvedValue([
            { orderId: 'o1', status: intentStatus, metadata: { holdIds: ['h1', 'h2'] } },
            { orderId: 'o1', status: intentStatus, metadata: { holdIds: ['h2'] } },
          ]),
        },
        seatHold: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'h1', orderId: 'o1', expiresAt: new Date(), cashierId: null },
            { id: 'h2', orderId: 'o1', expiresAt: new Date(), cashierId: null },
          ]),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $transaction: jest.fn(async (fn: (tx: unknown) => unknown): Promise<unknown> => fn(prisma)),
      };
      const inventory = {
        releaseHold: jest
          .fn()
          .mockResolvedValueOnce({ released: true })
          .mockResolvedValueOnce({ released: false }),
      };
      const audit = { log: jest.fn() };
      const svc = new AdminService(
        prisma as never,
        {} as never,
        {} as never,
        audit as never,
        inventory as never
      );
      return { svc, prisma, inventory, audit };
    };

    it('libera cada apartado una vez y lo audita', async () => {
      const { svc, inventory, audit } = build('FAILED');
      const r = await svc.cancelOrderForOrg('org', 'o1', 'cliente se arrepintió', 'u1', 'ADMIN');
      expect(inventory.releaseHold.mock.calls.map((c) => c[0])).toEqual(['h1', 'h2']);
      expect(r).toEqual({ id: 'o1', publicId: 'BT-1', status: 'CANCELLED', holdsReleased: 1 });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'order.cancelled' })
      );
    });

    it.each([
      ['PENDING', 'PENDING'],
      ['FAILED', 'PENDING'],
    ])(
      'con lugares apartados y un pago que aún puede entrar (%s) no cancela: 409 «Está pagando»',
      async (status, intent) => {
        const { svc, prisma, inventory, audit } = build(status, intent);
        await expect(svc.cancelOrderForOrg('org', 'o1', 'x', 'u1', 'ADMIN')).rejects.toMatchObject({
          status: 409,
        });
        expect(prisma.order.updateMany).not.toHaveBeenCalled();
        expect(inventory.releaseHold).not.toHaveBeenCalled();
        expect(audit.log).not.toHaveBeenCalled();
      }
    );

    it('un supervisor de taquilla no cancela una orden con lugares que no apartó: 403', async () => {
      const { svc, prisma, inventory } = build('FAILED');
      await expect(
        svc.cancelOrderForOrg('org', 'o1', 'x', 'sup-1', 'TAQUILLA_SUPERVISOR')
      ).rejects.toMatchObject({ status: 403 });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(inventory.releaseHold).not.toHaveBeenCalled();
    });

    it('sin lugares apartados se cancela aunque el pago siga pendiente (no hay asiento que soltar)', async () => {
      const { svc, prisma } = build('PENDING', 'PENDING');
      prisma.seatHold.findMany.mockResolvedValue([]);
      await expect(svc.cancelOrderForOrg('org', 'o1', 'x')).resolves.toMatchObject({
        status: 'CANCELLED',
      });
    });

    it('no cancela una venta cobrada (eso es reembolso)', async () => {
      const { svc, inventory } = build('COMPLETED');
      await expect(svc.cancelOrderForOrg('org', 'o1', 'x')).rejects.toThrow('refund');
      expect(inventory.releaseHold).not.toHaveBeenCalled();
    });
  });

  describe('invitación al equipo', () => {
    const env = process.env.TEAM_INVITE_EMAILS_ENABLED;
    afterEach(() => {
      process.env.TEAM_INVITE_EMAILS_ENABLED = env;
    });
    const build = () => {
      const prisma = {
        organization: { findUnique: jest.fn().mockResolvedValue({ id: 'org', name: 'Arena' }) },
        orgInvitation: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest
            .fn()
            .mockImplementation(({ data }) => ({ id: 'i1', createdAt: new Date(), ...data })),
        },
      };
      const notifications = { enqueueEmail: jest.fn().mockResolvedValue(undefined) };
      const svc = new InvitationsService(prisma as never, notifications as never);
      const input = {
        organizationId: 'org',
        email: 'Nueva@Arena.mx',
        role: 'TAQUILLA',
        inviterRole: 'ADMIN',
        inviterOrganizationId: 'org',
      } as never;
      return { svc, notifications, input };
    };

    it('apagado: guarda la invitación y no manda correo', async () => {
      process.env.TEAM_INVITE_EMAILS_ENABLED = 'false';
      const { svc, notifications, input } = build();
      const r = await svc.createInvitation(input);
      expect(r.emailed).toBe(false);
      expect(notifications.enqueueEmail).not.toHaveBeenCalled();
    });

    it('encendido: manda la plantilla team-invitation al correo invitado', async () => {
      process.env.TEAM_INVITE_EMAILS_ENABLED = 'true';
      const { svc, notifications, input } = build();
      const r = await svc.createInvitation(input);
      expect(r.emailed).toBe(true);
      expect(notifications.enqueueEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'nueva@arena.mx', template: 'team-invitation' })
      );
    });
  });
});
