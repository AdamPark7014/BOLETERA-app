import { createHash } from 'node:crypto';
import { OrdersService } from './orders.service';
import {
  DIAS_TRAS_EL_EVENTO,
  enlaceAbre,
  firmarEnlace,
  venceElEnlace,
  type OrdenDelEnlace,
} from './order-share-token';

/** Enlace de la orden que genera la taquilla (26-12-2026): firmado, aparte y sin rotar el del comprador. */
const DIA = 24 * 60 * 60 * 1000;
const TOKEN_DEL_COMPRADOR = 'enlace-del-correo';
const emitido = new Date('2026-12-20T10:00:00Z');

const orden = (cambios: Partial<OrdenDelEnlace> = {}): OrdenDelEnlace => ({
  id: 'o1',
  organizationId: 'org1',
  accessTokenAt: emitido,
  ...cambios,
});

const secretos = { jwt: process.env.JWT_SECRET, qr: process.env.TICKET_QR_SECRET };
beforeAll(() => {
  process.env.TICKET_QR_SECRET = 'clave-de-prueba-del-qr-de-al-menos-treinta-y-dos-caracteres';
});
afterAll(() => {
  process.env.TICKET_QR_SECRET = secretos.qr;
});

describe('firma del enlace de taquilla', () => {
  const vence = Date.now() + 10 * DIA;

  it('abre la orden para la que se firmó', () => {
    expect(enlaceAbre(firmarEnlace(orden(), vence), orden())).toBe(true);
  });

  it('no abre otra orden, otra organización ni un enlace alterado', () => {
    const t = firmarEnlace(orden(), vence);
    expect(enlaceAbre(t, orden({ id: 'o2' }))).toBe(false);
    expect(enlaceAbre(t, orden({ organizationId: 'org2' }))).toBe(false);
    expect(enlaceAbre(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), orden())).toBe(false);
    // Alargar la caducidad sin firmar de nuevo no sirve.
    const [, , firma] = t.split('.');
    expect(enlaceAbre(`s1.${(vence + 100 * DIA).toString(36)}.${firma}`, orden())).toBe(false);
    expect(enlaceAbre('s1.basura', orden())).toBe(false);
  });

  it('vencido no abre', () => {
    const t = firmarEnlace(orden(), Date.now() - 1);
    expect(enlaceAbre(t, orden())).toBe(false);
  });

  it('un correo nuevo (otro accessTokenAt) no apaga el enlace de taquilla', () => {
    const t = firmarEnlace(orden(), vence);
    expect(enlaceAbre(t, orden({ accessTokenAt: new Date(emitido.getTime() + 60_000) }))).toBe(
      true
    );
  });

  it('con la cuenta borrada (accessTokenAt vacío) no abre ni se firma', () => {
    const t = firmarEnlace(orden(), vence);
    expect(enlaceAbre(t, orden({ accessTokenAt: null }))).toBe(false);
    expect(() => firmarEnlace(orden({ accessTokenAt: null }), vence)).toThrow();
  });

  it('vence días después del evento, o desde hoy si el evento ya pasó', () => {
    const ahora = Date.parse('2026-12-26T00:00:00Z');
    const evento = new Date('2027-03-15T22:00:00Z');
    expect(venceElEnlace(evento, ahora)).toBe(evento.getTime() + DIAS_TRAS_EL_EVENTO * DIA);
    expect(venceElEnlace(new Date('2026-01-01T00:00:00Z'), ahora)).toBe(
      ahora + DIAS_TRAS_EL_EVENTO * DIA
    );
  });
});

/** Compra de taquilla con dos boletos. */
function servicio(cambios: Record<string, unknown> = {}, boletosQueConserva = ['t1', 't2']) {
  const order = {
    id: 'o1',
    publicId: 'BT-1',
    organizationId: 'org1',
    userId: null,
    status: 'COMPLETED',
    buyerName: 'Ana Prueba',
    buyerEmail: 'ana@example.com',
    buyerPhone: '+520000000000',
    billingAddress: null,
    totalAmount: '500.00',
    subtotal: '450.00',
    commissionAmount: '25.00',
    chargeLines: [{ to: 'plataforma', amount: 25 }],
    refundedAt: new Date(),
    currency: 'MXN',
    createdAt: new Date(),
    accessTokenHash: createHash('sha256').update(TOKEN_DEL_COMPRADOR).digest('hex'),
    accessTokenAt: emitido,
    accessTokenPrevHash: null,
    posOps: { cashPart: 500, cashReceived: 1000, sessionId: 's1' },
    cashierId: 'cajero-1',
    clientSaleId: 'venta-aparato-1',
    payment: { id: 'p1' },
    refunds: [{ id: 'r1', amount: 500 }],
    devolucion: { monto: 500 },
    pendingPayment: null,
    event: { startsAt: new Date(Date.now() + 30 * DIA), endsAt: null },
    items: [
      {
        id: 'i1',
        tickets: [
          { id: 't1', code: 'C1', buyerName: null, buyerEmail: 'ana@example.com' },
          { id: 't2', code: 'C2', buyerName: null, buyerEmail: 'ana@example.com' },
        ],
      },
    ],
    ...cambios,
  };
  const prisma = {
    user: { findUnique: jest.fn(async () => null) },
    order: { findUnique: jest.fn(async () => order), updateMany: jest.fn() },
  };
  const svc = Object.create(OrdersService.prototype) as OrdersService;
  Object.assign(svc, {
    prisma,
    getByPublicId: async () => order,
    ticketsHeldByRequester: async () => boletosQueConserva.map((id) => ({ id })),
    deadlineDaysByOrg: async () => new Map(),
    buyerDeadlineDays: () => ({}),
  });
  return { svc, prisma, order };
}

function tokenDe(shareUrl: string): string {
  return new URL(shareUrl).searchParams.get('t') ?? '';
}

describe('GET orders/:publicId con el enlace de la taquilla', () => {
  it('generarlo no rota el token del comprador: su enlace del correo sigue abriendo', async () => {
    const { svc, prisma } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    await expect(
      svc.getForRequester('BT-1', { accessToken: TOKEN_DEL_COMPRADOR } as never)
    ).resolves.toMatchObject({ publicId: 'BT-1' });
    const r = await svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never);
    expect(r.items[0]!.tickets).toHaveLength(2);
    expect(JSON.stringify(r)).not.toMatch(/ana@example\.com|0000000000/);
  });

  it('pedirlo dos veces da dos enlaces y los dos abren', async () => {
    const { svc } = servicio();
    const a = await svc.mintStaffShareLink('o1');
    const b = await svc.mintStaffShareLink('o1');
    for (const { shareUrl } of [a, b]) {
      await expect(
        svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never)
      ).resolves.toMatchObject({ publicId: 'BT-1' });
    }
  });

  it('la orden pública no devuelve lo interno de la caja', async () => {
    const { svc } = servicio();
    const r = (await svc.getForRequester('BT-1', {
      accessToken: TOKEN_DEL_COMPRADOR,
    } as never)) as Record<string, unknown>;
    expect(r).not.toHaveProperty('posOps');
    expect(r).not.toHaveProperty('cashierId');
    expect(r).not.toHaveProperty('clientSaleId');
    expect(r).not.toHaveProperty('commissionAmount');
    expect(r).not.toHaveProperty('chargeLines');
  });

  it('una compra sin token (cuenta borrada) no se comparte', async () => {
    const { svc } = servicio({ accessTokenAt: null });
    await expect(svc.mintStaffShareLink('o1')).rejects.toThrow('ya no se puede compartir');
  });

  it('con el enlace de taquilla sin código del correo, los boletos no traen su código', async () => {
    const { svc } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    const r = await svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never);
    expect(r.deviceVerified).toBe(false);
    expect(r.items[0]!.tickets.every((t: { code: string | null }) => t.code === null)).toBe(true);
  });

  it.each(['REFUNDED', 'CANCELLED'])(
    'orden %s: el enlace enseña solo el estado, sin boletos ni datos',
    async (status) => {
      const { svc } = servicio();
      const { shareUrl } = await svc.mintStaffShareLink('o1');
      const viva = servicio({ status });
      const r = await viva.svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never);
      expect(r).toMatchObject({ status, soloEstado: true, items: [], refunds: [] });
      expect(JSON.stringify(r)).not.toMatch(/Ana Prueba|ana@example|C1|C2|cajero-1/);
      // Lista cerrada: ni montos, ni fecha del reembolso, ni ids internos.
      for (const k of [
        'totalAmount',
        'subtotal',
        'commissionAmount',
        'chargeLines',
        'refundedAt',
        'id',
        'userId',
      ]) {
        expect(r).not.toHaveProperty(k);
      }
    }
  );

  it('con todos sus boletos transferidos enseña solo el estado; con alguno, solo los que conserva', async () => {
    const { svc } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    const todos = servicio({}, []);
    await expect(
      todos.svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never)
    ).resolves.toMatchObject({ soloEstado: true, items: [] });
    const uno = servicio({}, ['t1']);
    const r = await uno.svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never);
    const tickets = r.items[0]!.tickets as { id: string; code: string | null }[];
    expect(tickets.find((t) => t.id === 't2')).toMatchObject({ code: null });
  });

  it('QR, PDF y cartera con el enlace de taquilla piden el teléfono confirmado (no un 403 sin salida)', async () => {
    const { svc, order } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    await expect(
      svc.assertTicketAccess(order as never, { accessToken: tokenDe(shareUrl) } as never)
    ).rejects.toMatchObject({ response: { code: 'DEVICE_VERIFICATION_REQUIRED' } });
  });

  it('la vista «solo estado» del evento no trae ids, dirección ni configuración', async () => {
    const { svc } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    const viva = servicio({
      status: 'REFUNDED',
      event: {
        id: 'e1',
        organizationId: 'org1',
        title: 'Noche de prueba',
        slug: 'noche',
        startsAt: new Date(Date.now() + 30 * DIA),
        endsAt: null,
        status: 'PUBLISHED',
        metadata: { interno: true },
        venue: { id: 'v1', name: 'Foro', city: 'Puebla', address: 'Calle 1' },
      },
    });
    const r = await viva.svc.getForRequester('BT-1', { accessToken: tokenDe(shareUrl) } as never);
    expect(r.event).toEqual({
      title: 'Noche de prueba',
      slug: 'noche',
      startsAt: expect.any(Date),
      status: 'PUBLISHED',
      venue: { name: 'Foro', city: 'Puebla' },
    });
  });

  it('las acciones del comprador no aceptan el enlace de la taquilla; pedir el código del correo sí', async () => {
    const { svc, prisma } = servicio();
    const { shareUrl } = await svc.mintStaffShareLink('o1');
    const req = { accessToken: tokenDe(shareUrl) } as never;
    // reenviar, reembolsar, reintentar el pago, CLABE: authorizeBuyerAction sin opciones.
    await expect(svc.authorizeBuyerAction('BT-1', req)).rejects.toThrow('No tienes acceso');
    // El código del teléfono llega al correo del comprador: con el enlace de taquilla se puede pedir.
    await expect(
      svc.authorizeBuyerAction('BT-1', req, { enlaceDeTaquilla: true })
    ).resolves.toMatchObject({ publicId: 'BT-1' });
    expect(prisma.order.findUnique).toHaveBeenCalled();
  });
});
