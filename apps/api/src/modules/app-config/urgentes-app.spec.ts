import { ROLES_KEY } from '../auth/roles.decorator';
import { AccountDeletionService } from '../auth/account-deletion.service';
import { TaquillaPosController, GATE_ROLES } from '../taquilla-pos/taquilla-pos.controller';
import { apiHostAlias } from '../tenant/tenant.service';

/** Arreglos urgentes que pidió la app (20-12-2026). */
describe('Urgentes de la app', () => {
  it('el host del API se resuelve como la tienda configurada', () => {
    const map = 'api.blackticketapp.com=boletos.blackticketapp.com, otra.mx=x.mx';
    expect(apiHostAlias('api.blackticketapp.com', map)).toBe('boletos.blackticketapp.com');
    expect(apiHostAlias('API.BlackTicketApp.com', map)).toBe('boletos.blackticketapp.com');
    expect(apiHostAlias('boletos.blackticketapp.com', map)).toBe('boletos.blackticketapp.com');
    expect(apiHostAlias('api.blackticketapp.com', undefined)).toBe('api.blackticketapp.com');
  });

  it('TAQUILLA_ADMIN entra a la taquilla', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, TaquillaPosController) as string[];
    expect(roles).toContain('TAQUILLA_ADMIN');
    expect(GATE_ROLES).toContain('TAQUILLA_ADMIN');
  });

  describe('borrar una cuenta creada solo con código', () => {
    const user = {
      id: 'u1',
      email: 'ana@correo.mx',
      role: 'CUSTOMER',
      organizationId: null,
      password: null,
      provider: 'email',
      providerId: null,
      active: true,
      identities: [],
    };
    const build = (codeLogin?: { consumeCode: jest.Mock }) => {
      const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
      return new AccountDeletionService(
        prisma as never,
        {} as never,
        {} as never,
        codeLogin as never
      );
    };

    it('sin código pide el método «code»', async () => {
      const svc = build({ consumeCode: jest.fn() });
      await expect(svc.deleteAccount('u1', {})).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'REAUTH_REQUIRED', methods: ['code'] }),
      });
    });

    it('un código equivocado no borra nada', async () => {
      const consumeCode = jest.fn().mockRejectedValue(new Error('El código no coincide.'));
      const svc = build({ consumeCode });
      await expect(svc.deleteAccount('u1', { code: '000000' })).rejects.toThrow('no coincide');
      expect(consumeCode).toHaveBeenCalledWith('ana@correo.mx', '000000');
    });
  });
});
