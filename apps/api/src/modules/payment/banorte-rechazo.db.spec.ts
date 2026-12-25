import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { BanorteProvider, initDefaultProviders } from '@boletera/payments';
import { puedeSoltarse } from '../../common/seat-paying';
import { BanorteReconciliationService } from './banorte-reconciliation.service';
import { PaymentService } from './payment.service';

/**
 * Rechazo de Banorte (25-12-2026): «declined» es rechazo; lo que no sabemos leer nunca lo es. Banorte no ha entregado su
 * manual (docs/BANORTE-PRUEBAS.md): estas respuestas son las que el adaptador supone, no respuestas reales.
 *
 * La parte de Postgres solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con
 * las migraciones aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const PRUEBA = {
  BANORTE_MERCHANT_ID: 'comercio-de-prueba',
  BANORTE_USER: 'usuario-de-prueba',
  BANORTE_API_SECRET: 'valor-de-prueba',
};
const VARIABLES = [...Object.keys(PRUEBA), 'BANORTE_WEBHOOK_SECRET', 'BANORTE_QUERY_URL'];
const antes = new Map(VARIABLES.map((k) => [k, process.env[k]]));
const realFetch = global.fetch;

beforeEach(() => {
  for (const k of VARIABLES) delete process.env[k];
  Object.assign(process.env, PRUEBA);
});
afterAll(() => {
  for (const [k, v] of antes) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  global.fetch = realFetch;
});

describe('Banorte · lo que se lee de una respuesta', () => {
  const consulta = (body: string, status = 200) => {
    global.fetch = jest.fn(async () => ({
      ok: status < 300,
      status,
      text: async () => body,
    })) as never;
    return new BanorteProvider().getPaymentStatus('ref-1');
  };

  it('consulta: un código de rechazo es declined', async () => {
    await expect(consulta('CODIGO_RESPUESTA=51')).resolves.toMatchObject({
      status: 'declined',
      rawCode: '51',
    });
  });

  it('consulta: una página de error con «failed» no es un rechazo; queda pendiente y desconocida', async () => {
    await expect(consulta('<html>Authentication failed</html>')).resolves.toEqual({
      status: 'pending',
      unrecognized: true,
    });
    await expect(consulta('Bad Gateway', 502)).resolves.toEqual({
      status: 'pending',
      rawCode: 'HTTP 502',
      unrecognized: true,
    });
  });

  it.each(['{"status":"success","message":"Referencia sin pagos"}', '{"status":0}', 'status=00'])(
    'consulta: «%s» no es un cobro (puede ser «consulta atendida»)',
    async (body) => {
      await expect(consulta(body)).resolves.toMatchObject({
        status: 'pending',
        unrecognized: true,
      });
    }
  );

  it('consulta: una página que diga «exitosa» no es un cobro', async () => {
    await expect(consulta('<html>Consulta exitosa</html>')).resolves.toMatchObject({
      status: 'pending',
    });
  });

  it('consulta: un enlace con «status=failed» dentro de una página no rechaza', async () => {
    await expect(consulta('<a href="/x?e=1&status=failed">Reintentar</a>')).resolves.toMatchObject({
      status: 'pending',
      unrecognized: true,
    });
  });

  it('aviso: «approved» con un código de rechazo se contradice y no cobra', async () => {
    await expect(
      new BanorteProvider().handleWebhook({
        REFERENCIA: 'x',
        status: 'approved',
        CODIGO_RESPUESTA: '51',
      })
    ).resolves.toMatchObject({ status: 'pending', unrecognized: true });
    await expect(
      new BanorteProvider().handleWebhook({ REFERENCIA: 'x', resultado: 'A', status: 'rechazada' })
    ).resolves.toMatchObject({ status: 'pending', unrecognized: true });
  });

  it.each([
    { resultado: 'A', CODIGO_RESPUESTA: '00', ESTATUS: 'RECHAZADA' },
    { resultado: 'A', status: 'NO APROBADA' },
    { status: 'approved', ESTATUS: 'RECHAZADA' },
    { status: 'success', resultado: 'D' },
    { status: 'approved', CODIGO_RESPUESTA: 'N7' },
    { status: 'approved', responseCode: '51' },
    { status: 'success', codigoRespuesta: '51' },
  ])('aviso: contradictorio no cobra %j', async (campos) => {
    await expect(
      new BanorteProvider().handleWebhook({ REFERENCIA: 'x', ...campos })
    ).resolves.toMatchObject({ status: 'pending', unrecognized: true });
  });

  it.each([{ status: 'approved' }, { resultado: 'A' }, { status: '00', CODIGO_RESPUESTA: '00' }])(
    'aviso: aprobado sin contradicción sigue cobrando %j',
    async (campos) => {
      await expect(
        new BanorteProvider().handleWebhook({ REFERENCIA: 'x', ...campos })
      ).resolves.toMatchObject({ status: 'completed' });
    }
  );

  it('aviso: un mensaje suelto con «failed» no rechaza', async () => {
    await expect(
      new BanorteProvider().handleWebhook({ REFERENCIA: 'x', mensaje: 'request failed' })
    ).resolves.toMatchObject({ status: 'pending', unrecognized: true });
  });
});

suite('Banorte · rechazo · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  const RUN = Date.now().toString(36);
  let seq = 0;

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, userId: true },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { id: { in: orders.map((o) => o.userId) } } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Orden SPEI pendiente en línea con `n` intentos de Banorte, del más viejo al más nuevo. */
  async function seed(n = 1) {
    seq += 1;
    const slug = `bnr-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@bnr.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: slug,
        slug,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const user = await prisma.user.create({
      data: { email: `cliente-${slug}@bnr.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: `Evento ${slug}`,
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const order = await prisma.order.create({
      data: {
        publicId: slug.toUpperCase(),
        organizationId: org.id,
        eventId: event.id,
        userId: user.id,
        buyerEmail: user.email,
        buyerName: 'Ana Pérez',
        paymentMethod: 'SPEI',
        subtotal: '100',
        fees: '0',
        taxAmount: '0',
        totalAmount: '100',
        commissionAmount: '0',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const refs: string[] = [];
    for (let i = 0; i < n; i++) {
      const externalId = `banorte_${order.id}_${i}`;
      refs.push(externalId);
      await prisma.paymentIntent.create({
        data: {
          orderId: order.id,
          provider: 'BANORTE',
          externalId,
          amount: '100',
          currency: 'MXN',
          createdAt: new Date(Date.now() - (n - i) * 1000),
        },
      });
    }
    return { order, refs };
  }

  const payments = () =>
    new PaymentService(prisma as never, {} as never, {} as never, { log: jest.fn() } as never);

  async function estado(orderId: string) {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const intents = await prisma.paymentIntent.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    });
    return { order, intents, resumen: [order.status, ...intents.map((i) => i.status)] };
  }

  it('un aviso «declined» se registra como rechazo y los lugares ya se pueden soltar', async () => {
    const s = await seed();
    await payments().handleBanorteWebhook({
      REFERENCIA: s.order.publicId,
      CODIGO_RESPUESTA: '51',
    });
    const e = await estado(s.order.id);
    expect(e.resumen).toEqual(['FAILED', 'FAILED']);
    expect(puedeSoltarse(e.order, e.intents)).toBe(true);
  });

  it('un estado que no conocemos no rechaza: sigue pendiente y avisa', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const s = await seed();
      await payments().handleBanorteWebhook({
        REFERENCIA: s.order.publicId,
        ESTATUS: 'EN_REVISION_X',
      });
      expect((await estado(s.order.id)).resumen).toEqual(['PENDING', 'PENDING']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('EN_REVISION_X'));
    } finally {
      warn.mockRestore();
    }
  });

  it('con dos intentos y un aviso que solo trae el folio no se adivina cuál rechazó', async () => {
    const s = await seed(2);
    await payments().handleBanorteWebhook({ REFERENCIA: s.order.publicId, status: 'declined' });
    expect((await estado(s.order.id)).resumen).toEqual(['PENDING', 'PENDING', 'PENDING']);
  });

  it('el rechazo tardío de un intento viejo no tumba el reintento', async () => {
    const s = await seed(2);
    await payments().handleBanorteWebhook({ REFERENCIA: s.refs[0]!, status: 'declined' });
    expect((await estado(s.order.id)).resumen).toEqual(['PENDING', 'FAILED', 'PENDING']);
  });

  it('un rechazo que llega después de una captura sin respuesta quita la marca y deja soltar', async () => {
    const s = await seed();
    await prisma.paymentIntent.updateMany({
      where: { orderId: s.order.id },
      data: { status: 'FAILED', metadata: { captureUnconfirmed: 'UNKNOWN', otro: 'dato' } },
    });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    let e = await estado(s.order.id);
    expect(puedeSoltarse(e.order, e.intents)).toBe(false);

    await payments().handleBanorteWebhook({
      REFERENCIA: s.order.publicId,
      CODIGO_RESPUESTA: '51',
    });
    e = await estado(s.order.id);
    expect(puedeSoltarse(e.order, e.intents)).toBe(true);
    expect(e.intents[0]!.metadata).toMatchObject({ otro: 'dato', rejectedCode: '51' });
  });

  it('la conciliación registra el «declined»; lo desconocido sigue pendiente y avisa una sola vez', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const rechazada = await seed();
      const rara = await seed();
      const service = new BanorteReconciliationService(prisma as never, payments());
      (service as unknown as { banorte: unknown }).banorte = {
        getPaymentStatus: async (ref: string) =>
          ref === rechazada.refs[0]
            ? { status: 'declined', rawCode: '51' }
            : ref === rara.refs[0]
              ? { status: 'pending', rawCode: 'EN_REVISION_X', unrecognized: true }
              : { status: 'pending' },
      };
      await service.reconcilePendingSpei(500);
      await service.reconcilePendingSpei(500);

      expect((await estado(rechazada.order.id)).resumen).toEqual(['FAILED', 'FAILED']);
      expect((await estado(rara.order.id)).resumen).toEqual(['PENDING', 'PENDING']);
      const avisos = warn.mock.calls.filter((c) => String(c[0]).includes(rara.order.publicId));
      expect(avisos).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
