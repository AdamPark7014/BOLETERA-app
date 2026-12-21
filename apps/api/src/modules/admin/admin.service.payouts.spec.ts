import { ConflictException, NotFoundException } from '@nestjs/common';
import { AdminService } from './admin.service';

type PayoutRow = {
  id: string;
  organizationId: string;
  status: string;
  referenceId: string | null;
  netAmount: string;
  currency: string;
  processedAt: Date | null;
};

/** Base en memoria: `updateMany` solo afecta filas que siguen en el estado esperado. */
function build(rows: PayoutRow[], opts: { orgEmail?: string | null; enqueueFails?: boolean } = {}) {
  const prisma = {
    promoterPayout: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          rows.find((r) => r.id === where.id && r.organizationId === where.organizationId) ?? null
      ),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => {
        const row = rows.find((r) => r.id === where.id);
        if (!row) throw new Error('not found');
        return { ...row };
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = rows.find(
          (r) =>
            r.id === where.id &&
            r.organizationId === where.organizationId &&
            r.status === where.status
        );
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    organization: {
      findUnique: jest.fn(async () =>
        opts.orgEmail === null ? { email: '' } : { email: opts.orgEmail ?? 'finanzas@org.test' }
      ),
    },
  };
  const notifications = {
    enqueuePayoutReady: jest.fn(async () => {
      if (opts.enqueueFails) throw new Error('Redis caído');
    }),
  };
  const service = new AdminService(
    prisma as never,
    {} as never,
    notifications as never,
    {} as never,
    {} as never
  );
  return { service, prisma, notifications, rows };
}

function payout(status: string, extra: Partial<PayoutRow> = {}): PayoutRow {
  return {
    id: 'p1',
    organizationId: 'org1',
    status,
    referenceId: null,
    netAmount: '1250.50',
    currency: 'MXN',
    processedAt: null,
    ...extra,
  };
}

describe('AdminService.markPayoutProcessing', () => {
  it('pasa PENDING a PROCESSING y guarda la referencia', async () => {
    const { service, rows } = build([payout('PENDING')]);

    const result = await service.markPayoutProcessing('org1', 'p1', 'REF-1');

    expect(result.status).toBe('PROCESSING');
    expect(rows[0].referenceId).toBe('REF-1');
    expect(rows[0].processedAt).toBeInstanceOf(Date);
  });

  it('un saldo en contra o en cero no se paga: 409 y se queda PENDING para arrastrarse a la siguiente liquidación', async () => {
    for (const net of ['-300.00', '0']) {
      const { service, rows, prisma } = build([payout('PENDING', { netAmount: net })]);
      await expect(service.markPayoutProcessing('org1', 'p1', 'REF-1')).rejects.toBeInstanceOf(
        ConflictException
      );
      expect(rows[0].status).toBe('PENDING');
      expect(prisma.promoterPayout.updateMany).not.toHaveBeenCalled();
    }
  });

  it('conserva la referencia previa cuando no se manda otra', async () => {
    const { service } = build([payout('PENDING', { referenceId: 'PREVIA' })]);

    const result = await service.markPayoutProcessing('org1', 'p1');

    expect(result.referenceId).toBe('PREVIA');
  });

  it.each(['PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'])(
    'una liquidación %s NO se vuelve a mover a PROCESSING (409)',
    async (status) => {
      const { service, rows } = build([payout(status)]);

      await expect(service.markPayoutProcessing('org1', 'p1', 'X')).rejects.toBeInstanceOf(
        ConflictException
      );
      expect(rows[0].status).toBe(status);
      expect(rows[0].referenceId).toBeNull();
    }
  );

  it('el 409 dice en qué estado está', async () => {
    const { service } = build([payout('COMPLETED')]);

    await expect(service.markPayoutProcessing('org1', 'p1')).rejects.toThrow(/COMPLETED/);
  });

  it('dos clics a la vez: solo uno mueve la liquidación', async () => {
    const { service } = build([payout('PENDING')]);

    const results = await Promise.allSettled([
      service.markPayoutProcessing('org1', 'p1', 'A'),
      service.markPayoutProcessing('org1', 'p1', 'B'),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictException);
  });

  it('una liquidación de otra organización es 404 (no se filtra que existe)', async () => {
    const { service } = build([payout('PENDING', { organizationId: 'otra' })]);

    await expect(service.markPayoutProcessing('org1', 'p1')).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('la transición siempre lleva la organización en el where', async () => {
    const { service, prisma } = build([payout('PENDING')]);

    await service.markPayoutProcessing('org1', 'p1');

    expect(prisma.promoterPayout.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p1', organizationId: 'org1', status: 'PENDING' },
      })
    );
  });
});

describe('AdminService.markPayoutCompleted', () => {
  it('completa solo desde PROCESSING y avisa a la organización', async () => {
    const { service, notifications, rows } = build([payout('PROCESSING')]);

    const result = await service.markPayoutCompleted('org1', 'p1', 'SPEI-9');

    expect(result.status).toBe('COMPLETED');
    expect(rows[0].referenceId).toBe('SPEI-9');
    expect(notifications.enqueuePayoutReady).toHaveBeenCalledTimes(1);
    expect(notifications.enqueuePayoutReady).toHaveBeenCalledWith(
      'org1',
      1250.5,
      'finanzas@org.test',
      { currency: 'MXN' }
    );
  });

  it('manda la moneda de la liquidación (no asume MXN)', async () => {
    const { service, notifications } = build([payout('PROCESSING', { currency: 'USD' })]);

    await service.markPayoutCompleted('org1', 'p1', 'W-1');

    expect(notifications.enqueuePayoutReady).toHaveBeenCalledWith(
      'org1',
      1250.5,
      expect.any(String),
      {
        currency: 'USD',
      }
    );
  });

  it('una PENDING no puede saltar a COMPLETED (409) y no se avisa', async () => {
    const { service, notifications, rows } = build([payout('PENDING')]);

    await expect(service.markPayoutCompleted('org1', 'p1', 'X')).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(rows[0].status).toBe('PENDING');
    expect(notifications.enqueuePayoutReady).not.toHaveBeenCalled();
  });

  it('completar dos veces no avisa dos veces', async () => {
    const { service, notifications } = build([payout('PROCESSING')]);

    await service.markPayoutCompleted('org1', 'p1', 'X');
    await expect(service.markPayoutCompleted('org1', 'p1', 'Y')).rejects.toBeInstanceOf(
      ConflictException
    );

    expect(notifications.enqueuePayoutReady).toHaveBeenCalledTimes(1);
  });

  it('si el aviso falla, la liquidación igual queda completada', async () => {
    const { service, rows } = build([payout('PROCESSING')], { enqueueFails: true });

    const result = await service.markPayoutCompleted('org1', 'p1', 'X');

    expect(result.status).toBe('COMPLETED');
    expect(rows[0].status).toBe('COMPLETED');
  });

  it('sin correo en la organización no intenta avisar y no falla', async () => {
    const { service, notifications } = build([payout('PROCESSING')], { orgEmail: null });

    await expect(service.markPayoutCompleted('org1', 'p1', 'X')).resolves.toMatchObject({
      status: 'COMPLETED',
    });
    expect(notifications.enqueuePayoutReady).not.toHaveBeenCalled();
  });

  it('una liquidación de otra organización es 404', async () => {
    const { service } = build([payout('PROCESSING', { organizationId: 'otra' })]);

    await expect(service.markPayoutCompleted('org1', 'p1', 'X')).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});
