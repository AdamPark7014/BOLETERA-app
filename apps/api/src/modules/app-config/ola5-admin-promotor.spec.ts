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
    const build = (status: string, open: Array<{ expiresAt: Date | null }> = []) => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
        order: {
          findFirst: jest.fn().mockResolvedValue({ id: 'o1', publicId: 'BT-1', status }),
          findUnique: jest.fn().mockResolvedValue({ status }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        paymentIntent: {
          // Con `status` en el filtro se preguntan los intentos abiertos; sin él, los holdIds de la orden.
          findMany: jest.fn(async ({ where }: { where: { status?: string } }) =>
            where.status
              ? open
              : [{ metadata: { holdIds: ['h1', 'h2'] } }, { metadata: { holdIds: ['h2'] } }]
          ),
        },
      };
      const inventory = {
        releaseHold: jest
          .fn()
          .mockResolvedValueOnce({ released: true })
          .mockResolvedValueOnce({ released: false }),
      };
      const audit = { log: jest.fn() };
      const payments = { settleExpiredIntents: jest.fn().mockResolvedValue('clear') };
      const svc = new AdminService(
        prisma as never,
        payments as never,
        {} as never,
        audit as never,
        inventory as never
      );
      return { svc, prisma, inventory, audit };
    };

    it('libera cada apartado una vez y lo audita', async () => {
      const { svc, inventory, audit } = build('PENDING');
      const r = await svc.cancelOrderForOrg('org', 'o1', 'cliente se arrepintió', 'u1');
      expect(inventory.releaseHold.mock.calls.map((c) => c[0])).toEqual(['h1', 'h2']);
      expect(r).toEqual({ id: 'o1', publicId: 'BT-1', status: 'CANCELLED', holdsReleased: 1 });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'order.cancelled' })
      );
    });

    it('no cancela una venta cobrada (eso es reembolso)', async () => {
      for (const status of ['COMPLETED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']) {
        const { svc, prisma, inventory } = build(status);
        await expect(svc.cancelOrderForOrg('org', 'o1', 'x')).rejects.toThrow('refund');
        expect(prisma.order.updateMany).not.toHaveBeenCalled();
        expect(inventory.releaseHold).not.toHaveBeenCalled();
      }
    });

    it.each(['PENDING', 'FAILED'])(
      'orden %s con un intento de pago abierto: 409 «Está pagando» sin tocar estado ni lugares',
      async (status) => {
        const { svc, prisma, inventory, audit } = build(status, [
          { expiresAt: new Date('2027-01-01T10:00:00Z') },
          { expiresAt: new Date('2027-01-01T11:00:00Z') },
        ]);
        await expect(svc.cancelOrderForOrg('org', 'o1', 'x')).rejects.toMatchObject({
          status: 409,
          response: {
            code: 'ORDER_PAYING',
            message: 'Está pagando',
            venceEn: '2027-01-01T11:00:00.000Z',
          },
        });
        expect(prisma.order.updateMany).not.toHaveBeenCalled();
        expect(inventory.releaseHold).not.toHaveBeenCalled();
        expect(audit.log).not.toHaveBeenCalled();
      }
    );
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
