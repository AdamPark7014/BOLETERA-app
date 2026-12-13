import { BadRequestException } from '@nestjs/common';
import { validateRegistration } from './auth.service';

/** Alta del comprador desde la app: cuenta obligatoria para comprar. */
describe('validateRegistration', () => {
  const ok = {
    email: '  adam@correo.mx ',
    password: 'secreto123',
    firstName: ' Adam ',
    lastName: 'Pozos',
  };

  it('normaliza correo, nombre y celular mexicano', () => {
    const r = validateRegistration({ ...ok, phone: '222 123 4567', acceptTerms: true });
    expect(r).toEqual({
      email: 'adam@correo.mx',
      firstName: 'Adam',
      lastName: 'Pozos',
      password: 'secreto123',
      phone: '+522221234567',
    });
  });

  it('acepta el celular con lada de país y sin celular', () => {
    expect(validateRegistration({ ...ok, phone: '+52 (222) 123-4567' }).phone).toBe(
      '+522221234567'
    );
    expect(validateRegistration(ok).phone).toBeNull();
  });

  it.each([
    [{ email: 'sin-arroba' }, 'correo'],
    [{ password: 'corta1' }, 'contraseña'],
    [{ firstName: '  ' }, 'nombre'],
    [{ phone: '12345' }, 'celular'],
    [{ acceptTerms: false }, 'términos'],
  ])('rechaza %o', (patch, palabra) => {
    expect(() => validateRegistration({ ...ok, ...patch })).toThrow(BadRequestException);
    expect(() => validateRegistration({ ...ok, ...patch })).toThrow(new RegExp(palabra, 'i'));
  });
});
