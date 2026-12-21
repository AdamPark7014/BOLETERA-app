import { ENQUEUE_TIMEOUT_MS, NotificationService, jobOptionsFor } from './notification.service';
import { OUTBOX_MAX_ATTEMPTS } from './notification-outbox.service';

/**
 * Los avisos que confirman dinero no se pierden si la cola (Redis) no responde:
 * quedan en el buzón y se reenvían. Aquí se prueba el contrato de
 * `NotificationService`; el buzón en sí se prueba en `notification-outbox.service.spec.ts`.
 */

type OutboxFake = ReturnType<typeof outboxFake>;

function outboxFake() {
  type Row = { id: string; kind: string; payload: any; attempts: number; status: string };
  const rows: Row[] = [];
  const queue: Row[] = [];
  return {
    rows,
    save: jest.fn(async (input: any) => {
      const row = {
        id: `n${rows.length + 1}`,
        kind: input.kind,
        payload: input.payload,
        orderId: input.orderId ?? null,
        organizationId: input.organizationId ?? null,
        error: input.error,
        attempts: input.error === undefined ? 0 : 1,
        status: 'PENDING',
      };
      rows.push(row as never);
      queue.push(row as never);
      return { id: row.id, created: true };
    }),
    claimNext: jest.fn(async () => {
      const row = queue.shift();
      if (!row) return null;
      row.attempts += 1;
      return row;
    }),
    markSent: jest.fn(async (id: string) => {
      rows.find((r) => r.id === id)!.status = 'SENT';
    }),
    markAttemptFailed: jest.fn(async (id: string, attempts: number) => {
      const exhausted = attempts >= OUTBOX_MAX_ATTEMPTS;
      rows.find((r) => r.id === id)!.status = exhausted ? 'FAILED' : 'PENDING';
      return exhausted;
    }),
  };
}

function build(opts: { queueFails?: boolean; outboxFails?: boolean } = {}) {
  const queue = {
    on: jest.fn(),
    add: jest.fn(async (..._args: unknown[]) => {
      if (opts.queueFails) throw new Error('Connection is closed.');
    }),
    getFailed: jest.fn(async () => [] as unknown[]),
    getWaitingCount: jest.fn(async () => 1),
    getActiveCount: jest.fn(async () => 2),
    getCompletedCount: jest.fn(async () => 3),
    getFailedCount: jest.fn(async () => 4),
    getDelayedCount: jest.fn(async () => 5),
  };
  const prisma = {
    order: {
      findUnique: jest.fn(async () => ({ organizationId: 'org1' })),
      findMany: jest.fn(async () => [] as unknown[]),
    },
    event: {
      findUnique: jest.fn(async () => ({ organizationId: 'org1' })),
      findMany: jest.fn(async () => [] as unknown[]),
    },
  };
  const outbox: OutboxFake = outboxFake();
  if (opts.outboxFails) outbox.save.mockRejectedValue(new Error('base caída'));
  const service = new NotificationService(
    queue as never,
    {} as never,
    prisma as never,
    outbox as never
  );
  return { service, queue, prisma, outbox };
}

describe('NotificationService: buzón de avisos', () => {
  describe('con la cola sana', () => {
    it('encola normal y no toca el buzón', async () => {
      const { service, queue, outbox } = build();

      await service.enqueueOrderConfirmation('o1', 'a@b.com', 'Ana', { accessToken: 'T' });

      expect(queue.add).toHaveBeenCalledTimes(1);
      expect(queue.add.mock.calls[0]).toEqual([
        'dispatch',
        expect.objectContaining({ type: 'order.confirmation', orderId: 'o1', accessToken: 'T' }),
        expect.objectContaining({ attempts: expect.any(Number) }),
      ]);
      expect(outbox.save).not.toHaveBeenCalled();
    });

    it('conserva las opciones de siempre por tipo de aviso', () => {
      expect(jobOptionsFor('ticket.pdf')).toMatchObject({ delay: 5000 });
      expect(jobOptionsFor('fraud.alert')).toMatchObject({ priority: 1 });
      expect(jobOptionsFor('event.cancelled')).toMatchObject({ attempts: 3 });
      expect(jobOptionsFor('order.confirmation').delay).toBeUndefined();
    });

    it('el recordatorio ya NO lleva retraso fijo de 24 h', async () => {
      const { service, queue } = build();

      await service.enqueueEventReminder('e1', 'u1', 'a@b.com', 'Concierto');

      const options = queue.add.mock.calls[0][2] as { delay?: number; attempts?: number };
      expect(options.delay).toBeUndefined();
      expect(options.attempts).toBe(3);
    });
  });

  describe('con la cola caída', () => {
    it('la confirmación de compra queda en el buzón y NO lanza (no tumba el webhook)', async () => {
      const { service, outbox } = build({ queueFails: true });

      await expect(
        service.enqueueOrderConfirmation('o1', 'a@b.com', 'Ana', { accessToken: 'SECRETO' })
      ).resolves.toBeUndefined();

      expect(outbox.save).toHaveBeenCalledTimes(1);
      const saved = outbox.save.mock.calls[0][0] as any;
      expect(saved).toMatchObject({
        kind: 'order.confirmation',
        orderId: 'o1',
        organizationId: 'org1',
      });
      expect(saved.error).toEqual(expect.objectContaining({ message: 'Connection is closed.' }));
    });

    it('si la cola no contesta a tiempo, el aviso va al buzón (no cuelga el webhook de pago)', async () => {
      jest.useFakeTimers();
      try {
        const { service, queue, outbox } = build();
        queue.add.mockReturnValue(new Promise(() => undefined) as never);

        const pending = service.enqueueOrderConfirmation('o1', 'a@b.com', 'Ana');
        await jest.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);

        await expect(pending).resolves.toBeUndefined();
        expect(outbox.rows).toHaveLength(1);
        expect((outbox.save.mock.calls[0][0] as any).error).toEqual(
          expect.objectContaining({ message: 'La cola no respondió a tiempo' })
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('un aviso que NO usa buzón también se rinde al plazo en vez de colgar a quien lo pidió', async () => {
      jest.useFakeTimers();
      try {
        const { service, queue } = build();
        queue.add.mockReturnValue(new Promise(() => undefined) as never);

        const pending = service.enqueueFraudAlert('o1', 90, 'HIGH');
        const assertion = expect(pending).rejects.toThrow('La cola no respondió a tiempo');
        await jest.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);

        await assertion;
      } finally {
        jest.useRealTimers();
      }
    });
    it.each([
      [
        'enqueueTicketPDF',
        (s: NotificationService) => s.enqueueTicketPDF('o1', 'a@b.com'),
        'ticket.pdf',
      ],
      [
        'enqueuePaymentPending',
        (s: NotificationService) => s.enqueuePaymentPending('o1', 'a@b.com'),
        'payment.pending',
      ],
      [
        'enqueuePaymentReceived',
        (s: NotificationService) => s.enqueuePaymentReceived('o1', 'a@b.com'),
        'payment.received',
      ],
      [
        'enqueueRefundNotification',
        (s: NotificationService) => s.enqueueRefundNotification('o1', 'a@b.com', 100),
        'refund.notification',
      ],
      [
        'enqueueEventCancelled',
        (s: NotificationService) => s.enqueueEventCancelled('e1', 'clima'),
        'event.cancelled',
      ],
      [
        'enqueuePayoutReady',
        (s: NotificationService) => s.enqueuePayoutReady('org1', 100, 'a@b.com'),
        'payout.ready',
      ],
      [
        'enqueueEventReminder',
        (s: NotificationService) => s.enqueueEventReminder('e1', 'u1', 'a@b.com', 'X'),
        'event.reminder',
      ],
    ])('%s también queda en el buzón', async (_name, call, kind) => {
      const { service, outbox } = build({ queueFails: true });

      await expect(call(service)).resolves.toBeUndefined();

      expect(outbox.rows.map((r) => r.kind)).toEqual([kind]);
    });

    it('el aviso de liquidación guarda su organización y su moneda', async () => {
      const { service, outbox } = build({ queueFails: true });

      await service.enqueuePayoutReady('org9', 250, 'fin@org.test', { currency: 'USD' });

      expect(outbox.rows[0]).toMatchObject({
        organizationId: 'org9',
        payload: { type: 'payout.ready', amount: 250, currency: 'USD' },
      });
    });

    it.each([
      [
        'enqueueEmail',
        (s: NotificationService) =>
          s.enqueueEmail({ to: 'a@b.com', subject: 's', template: 't', data: {} }),
      ],
      ['enqueueFraudAlert', (s: NotificationService) => s.enqueueFraudAlert('o1', 90, 'HIGH')],
      [
        'enqueueResaleAlert',
        (s: NotificationService) => s.enqueueResaleAlert('l1', 'a@b.com', 'X'),
      ],
    ])('%s NO usa el buzón y conserva su comportamiento (lanza)', async (_name, call) => {
      const { service, outbox } = build({ queueFails: true });

      await expect(call(service)).rejects.toThrow('Connection is closed.');
      expect(outbox.save).not.toHaveBeenCalled();
    });

    it('si tampoco se puede guardar en el buzón, se relanza el error original', async () => {
      const { service } = build({ queueFails: true, outboxFails: true });

      await expect(service.enqueueOrderConfirmation('o1', 'a@b.com', 'Ana')).rejects.toThrow(
        'Connection is closed.'
      );
    });

    it('busca la organización del evento cuando el aviso es de un evento', async () => {
      const { service, prisma, outbox } = build({ queueFails: true });
      prisma.event.findUnique.mockResolvedValueOnce({ organizationId: 'orgEvento' });

      await service.enqueueEventCancelled('e1');

      expect((outbox.save.mock.calls[0][0] as any).organizationId).toBe('orgEvento');
    });

    it('si no puede resolver la organización igual guarda el aviso', async () => {
      const { service, prisma, outbox } = build({ queueFails: true });
      prisma.order.findUnique.mockRejectedValueOnce(new Error('timeout'));

      await service.enqueuePaymentReceived('o1', 'a@b.com');

      expect(outbox.rows).toHaveLength(1);
      expect((outbox.save.mock.calls[0][0] as any).organizationId).toBeNull();
    });
  });

  describe('drainOutbox', () => {
    async function withPending(count: number, svc: ReturnType<typeof build>) {
      svc.queue.add.mockRejectedValue(new Error('Connection is closed.'));
      for (let i = 0; i < count; i++) {
        await svc.service.enqueuePaymentReceived(`o${i}`, 'a@b.com');
      }
      svc.queue.add.mockReset();
      svc.queue.add.mockResolvedValue(undefined as never);
    }

    it('reencola cada aviso con sus opciones y lo marca enviado', async () => {
      const svc = build();
      await withPending(2, svc);

      const result = await svc.service.drainOutbox();

      expect(result).toEqual({ claimed: 2, sent: 2, retry: 0, failed: 0 });
      expect(svc.queue.add).toHaveBeenCalledTimes(2);
      expect(svc.outbox.rows.map((r) => r.status)).toEqual(['SENT', 'SENT']);
      expect(svc.queue.add.mock.calls[0][1]).toMatchObject({
        type: 'payment.received',
        orderId: 'o0',
      });
    });

    it('con la cola todavía caída corta la pasada al primer fallo (no gasta intentos del resto)', async () => {
      const svc = build();
      await withPending(3, svc);
      svc.queue.add.mockRejectedValue(new Error('Connection is closed.'));

      const result = await svc.service.drainOutbox();

      expect(result).toEqual({ claimed: 1, sent: 0, retry: 1, failed: 0 });
      expect(svc.outbox.claimNext).toHaveBeenCalledTimes(1);
      expect(svc.outbox.markAttemptFailed).toHaveBeenCalledTimes(1);
    });

    it('al agotar los intentos lo cuenta como fallido', async () => {
      const svc = build();
      await withPending(1, svc);
      svc.queue.add.mockRejectedValue(new Error('Connection is closed.'));
      // El aviso ya fue reclamado 7 veces: este es el intento 8.
      (svc.outbox.rows[0] as any).attempts = OUTBOX_MAX_ATTEMPTS - 1;

      const result = await svc.service.drainOutbox();

      expect(result).toEqual({ claimed: 1, sent: 0, retry: 0, failed: 1 });
      expect(svc.outbox.rows[0].status).toBe('FAILED');
    });

    it('un aviso con formato ilegible se descarta como intento fallido, sin tumbar la pasada', async () => {
      const svc = build();
      svc.outbox.rows.push({
        id: 'raro',
        kind: 'x',
        payload: null,
        attempts: 0,
        status: 'PENDING',
      });
      svc.outbox.claimNext.mockResolvedValueOnce({ ...svc.outbox.rows[0], attempts: 1 } as never);

      const result = await svc.service.drainOutbox();

      expect(result.retry).toBe(1);
      expect(svc.queue.add).not.toHaveBeenCalled();
    });

    it('sin nada pendiente no hace nada', async () => {
      const svc = build();

      await expect(svc.service.drainOutbox()).resolves.toEqual({
        claimed: 0,
        sent: 0,
        retry: 0,
        failed: 0,
      });
    });

    it('respeta el tope de la pasada', async () => {
      const svc = build();
      await withPending(5, svc);

      const result = await svc.service.drainOutbox(2);

      expect(result.sent).toBe(2);
    });
  });

  describe('getQueueSnapshot', () => {
    it('devuelve los conteos cuando Redis responde', async () => {
      const { service } = build();

      await expect(service.getQueueSnapshot()).resolves.toEqual({
        available: true,
        waiting: 1,
        active: 2,
        completed: 3,
        failed: 4,
        delayed: 5,
      });
    });

    it('con Redis caído dice «no disponible» en lugar de colgar o lanzar', async () => {
      const { service, queue } = build();
      queue.getWaitingCount.mockRejectedValue(new Error('Connection is closed.'));

      const snapshot = await service.getQueueSnapshot();

      expect(snapshot).toEqual({ available: false, reason: 'Connection is closed.' });
    });

    it('si Redis no contesta, se rinde al tiempo acotado', async () => {
      const { service, queue } = build();
      queue.getWaitingCount.mockReturnValue(new Promise(() => undefined));

      const snapshot = await service.getQueueSnapshot(20);

      expect(snapshot).toEqual({ available: false, reason: 'Redis no respondió a tiempo' });
    });
  });

  describe('retryFailedJobs', () => {
    function failedJob(id: string, data: Record<string, unknown>) {
      return { id, data, retry: jest.fn(async () => undefined) };
    }

    it('sin organización reintenta todos los fallidos', async () => {
      const { service, queue } = build();
      const jobs = [failedJob('1', { orderId: 'oA' }), failedJob('2', { eventId: 'eB' })];
      queue.getFailed.mockResolvedValue(jobs);

      await expect(service.retryFailedJobs()).resolves.toEqual({ retried: 2 });
    });

    it('con organización solo reintenta los de su orden, su evento o su liquidación', async () => {
      const { service, queue, prisma } = build();
      const mine = [
        failedJob('1', { orderId: 'oMia' }),
        failedJob('2', { eventId: 'eMio' }),
        failedJob('3', { organizationId: 'org1', type: 'payout.ready' }),
      ];
      const others = [
        failedJob('4', { orderId: 'oAjena' }),
        failedJob('5', { eventId: 'eAjeno' }),
        failedJob('6', { organizationId: 'org2' }),
        failedJob('7', { to: 'a@b.com', template: 'x' }),
      ];
      queue.getFailed.mockResolvedValue([...mine, ...others]);
      prisma.order.findMany.mockResolvedValue([{ id: 'oMia' }]);
      prisma.event.findMany.mockResolvedValue([{ id: 'eMio' }]);

      const result = await service.retryFailedJobs({ organizationId: 'org1' });

      expect(result).toEqual({ retried: 3 });
      mine.forEach((j) => expect(j.retry).toHaveBeenCalled());
      others.forEach((j) => expect(j.retry).not.toHaveBeenCalled());
      // La pertenencia se consulta ACOTADA a la organización: no se confía en el payload.
      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org1' }) })
      );
    });

    it('un job que no se deja reintentar no frena a los demás', async () => {
      const { service, queue } = build();
      const bad = failedJob('1', {});
      bad.retry.mockRejectedValue(new Error('ya no existe'));
      const good = failedJob('2', {});
      queue.getFailed.mockResolvedValue([bad, good]);

      await expect(service.retryFailedJobs()).resolves.toEqual({ retried: 1 });
    });
  });

  describe('correo de una acción ya hecha', () => {
    const correo = { to: 'a@b.test', subject: 'x', template: 'ticket-transfer', data: {} };

    it('con la cola caída queda en el buzón y no lanza', async () => {
      const { service, outbox } = build({ queueFails: true });
      await expect(service.enqueueDurableEmail(correo, { organizationId: 'org1' })).resolves.toBe(
        'outbox'
      );
      expect(outbox.rows[0]).toMatchObject({ kind: 'generic.email', organizationId: 'org1' });
    });

    it('con la cola sana no usa el buzón', async () => {
      const { service, outbox } = build();
      await expect(service.enqueueDurableEmail(correo)).resolves.toBe('queued');
      expect(outbox.rows).toHaveLength(0);
    });
  });
});
