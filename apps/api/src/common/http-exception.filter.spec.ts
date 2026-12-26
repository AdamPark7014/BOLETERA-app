import { ConflictException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AllExceptionsFilter } from './http-exception.filter';

function host() {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return {
    res,
    host: { switchToHttp: () => ({ getResponse: () => res }) } as never,
  };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  it('límite de peticiones → 429 en español con código, sin el texto del paquete', () => {
    const { res, host: h } = host();
    filter.catch(new ThrottlerException(), h);
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
      message: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
    });
  });

  it.each(['P2024', 'P2028', 'P2034'])(
    'saturación de la base (%s) → 503 con Retry-After',
    (code) => {
      const { res, host: h } = host();
      filter.catch(Object.assign(new Error('Transaction API error'), { code }), h);
      expect(res.statusCode).toBe(503);
      expect(res.headers['Retry-After']).toBe('2');
    }
  );

  it.each(['IdempotencyStoreUnavailableError', 'MaxRetriesPerRequestError'])(
    'Redis caído (%s) → 503 reintentable y en español',
    (name) => {
      const { res, host: h } = host();
      filter.catch(Object.assign(new Error('lock unavailable'), { name }), h);
      expect(res.statusCode).toBe(503);
      expect(res.headers['Retry-After']).toBe('2');
    }
  );

  it('otros errores siguen siendo 500 genérico', () => {
    const { res, host: h } = host();
    filter.catch(Object.assign(new Error('boom'), { code: 'P2002' }), h);
    expect(res.statusCode).toBe(500);
  });

  it('las HttpException conservan su estado', () => {
    const { res, host: h } = host();
    filter.catch(new ConflictException('ocupado'), h);
    expect(res.statusCode).toBe(409);
  });
});
