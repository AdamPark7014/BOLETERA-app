import * as bcrypt from 'bcrypt';
import { AccountProfileService, normalizeProfilePatch } from '../auth/account-profile.service';
import {
  TRANSFER_BULK_MAX,
  TicketTransferService,
} from '../ticket-transfer/ticket-transfer.service';

/** Ola 1 de la app premium (Adam, 20-12-2026): cuenta editable, titular y reparto. */

describe('Editar cuenta', () => {
  it('parte el nombre completo y normaliza el celular', () => {
    expect(
      normalizeProfilePatch({ fullName: '  Ana  María López ', phone: '222 123 4567' })
    ).toEqual({ firstName: 'Ana', lastName: 'María López', phone: '+522221234567' });
    expect(normalizeProfilePatch({ phone: '+52 222 123 4567' }).phone).toBe('+522221234567');
    expect(normalizeProfilePatch({ phone: '' }).phone).toBeNull();
  });
  it('rechaza celular corto, nombre vacío y cuerpo vacío', () => {
    expect(() => normalizeProfilePatch({ phone: '12345' })).toThrow('10 dígitos');
    expect(() => normalizeProfilePatch({ fullName: '  ' })).toThrow();
    expect(() => normalizeProfilePatch({})).toThrow('nada que cambiar');
  });
  it('guardar el perfil no cierra las otras sesiones', async () => {
    const updatedAt = new Date('2026-01-01');
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', active: true, updatedAt }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const auth = { me: jest.fn().mockResolvedValue({ id: 'u1' }) };
    const svc = new AccountProfileService(prisma as never, auth as never, {} as never);
    await svc.update('u1', { firstName: 'Ana' });
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ firstName: 'Ana', updatedAt });
  });
});

describe('Cambiar contraseña', () => {
  function build(user: Record<string, unknown>, consumed = 'u1') {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(user),
        update: jest.fn().mockImplementation(({ data }) => ({ ...user, ...data })),
      },
      // Crear la contraseña con el código prueba el correo (`markEmailVerified`).
      session: { deleteMany: jest.fn() },
      pushDevice: { deleteMany: jest.fn() },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      userIdentity: { deleteMany: jest.fn() },
      seasonPassPurchase: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops)),
    };
    const auth = { issueSession: jest.fn().mockResolvedValue({ accessToken: 'nuevo' }) };
    const code = { consumeCode: jest.fn().mockResolvedValue(consumed) };
    return {
      svc: new AccountProfileService(prisma as never, auth as never, code as never),
      prisma,
      code,
    };
  }
  it('pide la actual y no acepta una equivocada', async () => {
    const hash = await bcrypt.hash('vieja-segura', 4);
    const { svc } = build({ id: 'u1', active: true, email: 'a@b.mx', password: hash });
    await expect(
      svc.changePassword('u1', { currentPassword: 'otra', newPassword: 'nueva-segura' })
    ).rejects.toThrow('actual no coincide');
    await expect(svc.changePassword('u1', { newPassword: 'nueva-segura' })).rejects.toThrow();
  });
  it('con la actual correcta guarda, y devuelve sesión nueva', async () => {
    const hash = await bcrypt.hash('vieja-segura', 4);
    const { svc, prisma } = build({ id: 'u1', active: true, email: 'a@b.mx', password: hash });
    const r = await svc.changePassword('u1', {
      currentPassword: 'vieja-segura',
      newPassword: 'nueva-segura',
    });
    expect(r).toEqual({ accessToken: 'nuevo' });
    // Sin `updatedAt` fijo: Prisma lo mueve y las sesiones viejas quedan fuera.
    expect(prisma.user.update.mock.calls[0][0].data.updatedAt).toBeUndefined();
  });
  it('cuenta sin contraseña la crea solo con el código del correo', async () => {
    const { svc, code } = build({ id: 'u1', active: true, email: 'a@b.mx', password: null });
    await expect(svc.changePassword('u1', { newPassword: 'nueva-segura' })).rejects.toThrow(
      'Pide un código'
    );
    await svc.changePassword('u1', { code: '123456', newPassword: 'nueva-segura' });
    expect(code.consumeCode).toHaveBeenCalledWith('a@b.mx', '123456');
  });
  it('contraseña corta no pasa', async () => {
    const { svc } = build({ id: 'u1', active: true, email: 'a@b.mx', password: null });
    await expect(svc.changePassword('u1', { newPassword: 'corta' })).rejects.toThrow('8');
  });
});

describe('Titular y reparto de boletos', () => {
  const future = new Date(Date.now() + 86_400_000);
  function build(ticket: Record<string, unknown> | null, lastTransfer: unknown = null) {
    const prisma = {
      ticket: {
        findUnique: jest.fn().mockResolvedValue(ticket),
        update: jest.fn().mockResolvedValue({}),
      },
      ticketTransfer: { findFirst: jest.fn().mockResolvedValue(lastTransfer) },
    };
    const audit = { log: jest.fn() };
    return { svc: new TicketTransferService(prisma as never, audit as never, {} as never), prisma };
  }
  const ticket = (over: Record<string, unknown> = {}) => ({
    id: 't1',
    status: 'SOLD',
    buyerName: 'Ana',
    event: { startsAt: future, transferAllowed: true, nonTransferable: false, organizationId: 'o' },
    orderItem: { order: { userId: 'u1' } },
    ...over,
  });

  it('el dueño pone el nombre de quien entra', async () => {
    const { svc, prisma } = build(ticket());
    await expect(svc.setHolderName('t1', 'u1', '  Luis   Pérez ')).resolves.toMatchObject({
      holderName: 'Luis Pérez',
    });
    expect(prisma.ticket.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { buyerName: 'Luis Pérez' },
    });
  });
  it('quien ya lo regaló, otra persona o un evento nominativo no lo cambian', async () => {
    await expect(
      build(ticket(), { toUserId: 'u2' }).svc.setHolderName('t1', 'u1', 'Luis')
    ).rejects.toThrow('dueño');
    await expect(build(ticket()).svc.setHolderName('t1', 'u9', 'Luis')).rejects.toThrow('dueño');
    await expect(
      build(ticket({ event: { ...ticket().event, nonTransferable: true } })).svc.setHolderName(
        't1',
        'u1',
        'Luis'
      )
    ).rejects.toThrow('nominativo');
    await expect(
      build(ticket({ status: 'USED' })).svc.setHolderName('t1', 'u1', 'Luis')
    ).rejects.toThrow('activo');
  });

  it('reparte varios: cada boleto con su resultado y sin repetidos', async () => {
    const { svc } = build(null);
    const initiate = jest
      .spyOn(svc, 'initiate')
      .mockResolvedValueOnce({ id: 'tr1' } as never)
      .mockRejectedValueOnce(new Error('Este evento no permite transferencias'));
    const r = await svc.initiateMany('u1', [
      { ticketId: 'a', toEmail: 'x@y.mx' },
      { ticketId: 'b', toEmail: 'z@y.mx' },
      { ticketId: 'a', toEmail: 'w@y.mx' },
    ]);
    expect(r.sent).toBe(1);
    expect(r.failed).toBe(2);
    expect(r.results[1].error).toContain('no permite');
    expect(r.results[2].error).toContain('repetido');
    expect(initiate).toHaveBeenCalledTimes(2);
  });
  it('lista vacía o más del tope no pasa', async () => {
    const { svc } = build(null);
    await expect(svc.initiateMany('u1', [])).rejects.toThrow();
    await expect(
      svc.initiateMany(
        'u1',
        Array.from({ length: TRANSFER_BULK_MAX + 1 }, (_, i) => ({ ticketId: `${i}` }))
      )
    ).rejects.toThrow('Máximo');
  });
});
