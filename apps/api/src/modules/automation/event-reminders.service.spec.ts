import { OUTBOX_LEASE_MS } from '../notification/notification-outbox.service';
import {
  EventRemindersService,
  REMINDER_WINDOW_FROM_MS,
  REMINDER_WINDOW_TO_MS,
} from './event-reminders.service';

const NOW = new Date('2026-12-16T12:00:00.000Z');

type OrderRow = { id: string; userId: string; buyerEmail: string };

function build(
  orders: OrderRow[],
  events = [{ id: 'e1', title: 'Concierto', organizationId: 'org1' }]
) {
  const prisma = {
    event: { findMany: jest.fn(async () => events) },
    order: { findMany: jest.fn(async () => orders) },
  };
  // Buzón con llaves únicas, como la tabla real.
  const keys = new Set<string>();
  const saved: any[] = [];
  const outbox = {
    save: jest.fn(async (input: any) => {
      if (input.dedupeKey && keys.has(input.dedupeKey)) return { id: null, created: false };
      if (input.dedupeKey) keys.add(input.dedupeKey);
      saved.push(input);
      return { id: `n${saved.length}`, created: true };
    }),
    markSent: jest.fn(async () => undefined),
  };
  const notifications = { dispatchStored: jest.fn(async () => undefined) };
  const service = new EventRemindersService(
    prisma as never,
    outbox as never,
    notifications as never
  );
  return { service, prisma, outbox, notifications, saved };
}

describe('EventRemindersService', () => {
  it('busca eventos vigentes que empiezan entre 23 y 25 horas', async () => {
    const { service, prisma } = build([]);

    await service.run(NOW);

    expect(prisma.event.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          // La muestra no manda correos.
          esMuestra: false,
          status: { in: ['SCHEDULED', 'RESCHEDULED'] },
          startsAt: {
            gte: new Date(NOW.getTime() + REMINDER_WINDOW_FROM_MS),
            lte: new Date(NOW.getTime() + REMINDER_WINDOW_TO_MS),
          },
        },
      })
    );
    expect(REMINDER_WINDOW_FROM_MS).toBe(23 * 3600_000);
    expect(REMINDER_WINDOW_TO_MS).toBe(25 * 3600_000);
  });

  it('solo mira órdenes COMPLETED del evento', async () => {
    const { service, prisma } = build([]);

    await service.run(NOW);

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { eventId: 'e1', status: 'COMPLETED' } })
    );
  });

  it('encola un recordatorio por comprador con llave reminder:<orderId> y lo marca enviado', async () => {
    const { service, outbox, notifications } = build([
      { id: 'o1', userId: 'u1', buyerEmail: 'ana@ejemplo.com' },
      { id: 'o2', userId: 'u2', buyerEmail: 'luis@ejemplo.com' },
    ]);

    const result = await service.run(NOW);

    expect(result).toEqual({ events: 1, orders: 2, queued: 2, pending: 0 });
    expect(outbox.save).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'event.reminder',
        dedupeKey: 'reminder:o1',
        orderId: 'o1',
        organizationId: 'org1',
        payload: {
          type: 'event.reminder',
          eventId: 'e1',
          userId: 'u1',
          email: 'ana@ejemplo.com',
          eventTitle: 'Concierto',
        },
      })
    );
    expect(notifications.dispatchStored).toHaveBeenCalledTimes(2);
    expect(outbox.markSent).toHaveBeenCalledTimes(2);
  });

  it('la fila nace con un arriendo: el reenvío del buzón no la toma mientras se encola', async () => {
    const { service, saved } = build([{ id: 'o1', userId: 'u1', buyerEmail: 'ana@ejemplo.com' }]);

    await service.run(NOW);

    expect(saved[0].nextAttemptAt.getTime()).toBe(NOW.getTime() + OUTBOX_LEASE_MS);
  });

  it('es idempotente: una segunda pasada (o una réplica) no vuelve a avisar', async () => {
    const { service, notifications } = build([
      { id: 'o1', userId: 'u1', buyerEmail: 'ana@ejemplo.com' },
    ]);

    const first = await service.run(NOW);
    const second = await service.run(new Date(NOW.getTime() + 10 * 60_000));

    expect(first.queued).toBe(1);
    expect(second.queued).toBe(0);
    expect(notifications.dispatchStored).toHaveBeenCalledTimes(1);
  });

  it('un comprador con varias órdenes en el mismo evento recibe UN recordatorio (el de su más antigua)', async () => {
    const { service, saved, notifications } = build([
      { id: 'o1', userId: 'u1', buyerEmail: 'Ana@Ejemplo.com' },
      { id: 'o2', userId: 'u1', buyerEmail: 'ana@ejemplo.com ' },
      { id: 'o3', userId: 'u1', buyerEmail: 'ana@ejemplo.com' },
    ]);

    const result = await service.run(NOW);

    expect(result).toMatchObject({ orders: 3, queued: 1 });
    expect(saved.map((s) => s.dedupeKey)).toEqual(['reminder:o1']);
    expect(notifications.dispatchStored).toHaveBeenCalledTimes(1);
  });

  it('si la cola falla, el recordatorio queda en el buzón (no se pierde ni se marca enviado)', async () => {
    const { service, outbox, notifications } = build([
      { id: 'o1', userId: 'u1', buyerEmail: 'ana@ejemplo.com' },
    ]);
    notifications.dispatchStored.mockRejectedValue(new Error('Connection is closed.'));

    const result = await service.run(NOW);

    expect(result).toMatchObject({ queued: 0, pending: 1 });
    expect(outbox.markSent).not.toHaveBeenCalled();
  });

  it('un comprador sin correo se omite', async () => {
    const { service, saved } = build([{ id: 'o1', userId: 'u1', buyerEmail: '  ' }]);

    const result = await service.run(NOW);

    expect(result.queued).toBe(0);
    expect(saved).toHaveLength(0);
  });

  it('un fallo preparando a un comprador no frena a los demás', async () => {
    const { service, outbox } = build([
      { id: 'o1', userId: 'u1', buyerEmail: 'ana@ejemplo.com' },
      { id: 'o2', userId: 'u2', buyerEmail: 'luis@ejemplo.com' },
    ]);
    outbox.save.mockRejectedValueOnce(new Error('base ocupada'));

    const result = await service.run(NOW);

    expect(result.queued).toBe(1);
  });

  it('sin eventos en la ventana no hace nada', async () => {
    const { service, prisma } = build([], []);

    const result = await service.run(NOW);

    expect(result).toEqual({ events: 0, orders: 0, queued: 0, pending: 0 });
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });
});
