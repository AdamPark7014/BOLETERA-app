import { PaymentService } from './payment.service';

/** El pago incrustado pregunta por su orden: completa al aprobarse y no abusa de la pasarela. */
describe('checkCentumPayOrder', () => {
  function build(capture: jest.Mock, status = 'PENDING') {
    const order = { id: 'ord_1', status };
    const prisma = {
      order: {
        findUnique: jest.fn(async () => ({ ...order })),
        updateMany: jest.fn(async () => {
          order.status = 'FAILED';
        }),
      },
      paymentIntent: {
        findFirst: jest.fn(async () => ({
          id: 'pi_1',
          externalId: 'venta-1',
          orderId: 'ord_1',
          metadata: { gatewayAccountId: 'server' },
        })),
        update: jest.fn(),
      },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const gateways = {
      accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
      provider: { capture },
    };
    const service = new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      gateways as never
    );
    const complete = jest.spyOn(service, 'completeOrder').mockImplementation((async () => {
      order.status = 'COMPLETED';
    }) as never);
    return { service, complete };
  }

  it('completa la orden cuando CentumPay aprueba', async () => {
    const { service, complete } = build(jest.fn(async () => ({ success: true })));
    await expect(service.checkCentumPayOrder('pub-1')).resolves.toEqual({ status: 'COMPLETED' });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('falla la orden cuando CentumPay rechaza', async () => {
    const { service } = build(jest.fn(async () => ({ success: false, errorCode: 'DECLINED' })));
    await expect(service.checkCentumPayOrder('pub-1')).resolves.toEqual({ status: 'FAILED' });
  });

  it('dos preguntas seguidas consultan una sola vez, y una orden cerrada ninguna', async () => {
    const capture = jest.fn(async () => ({
      success: false,
      errorCode: 'AWAITING_CONFIRMATION',
    }));
    const { service } = build(capture);
    await service.checkCentumPayOrder('pub-1');
    await service.checkCentumPayOrder('pub-1');
    expect(capture).toHaveBeenCalledTimes(1);

    const closed = jest.fn();
    await build(closed, 'COMPLETED').service.checkCentumPayOrder('pub-1');
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('rechazo de una venta anterior', () => {
  it('no tumba el reintento que el comprador ya abrió', async () => {
    const prisma = {
      order: {
        findUnique: jest.fn(async () => ({ id: 'ord_1', status: 'PENDING' })),
        updateMany: jest.fn(),
      },
      paymentIntent: {
        // La venta rechazada es pi_1; la vigente ya es pi_2.
        findFirst: jest.fn(async ({ select }: { select?: { id?: boolean } }) =>
          select?.id
            ? { id: 'pi_2' }
            : {
                id: 'pi_1',
                externalId: 'venta-1',
                orderId: 'ord_1',
                metadata: { gatewayAccountId: 'server' },
              }
        ),
        update: jest.fn(),
      },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const gateways = {
      accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
      provider: { capture: jest.fn(async () => ({ success: false, errorCode: 'DECLINED' })) },
    };
    const service = new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      gateways as never
    );
    await service.checkCentumPayOrder('pub-1');
    expect(prisma.paymentIntent.update).toHaveBeenCalledWith({
      where: { id: 'pi_1' },
      data: { status: 'FAILED' },
    });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
});
