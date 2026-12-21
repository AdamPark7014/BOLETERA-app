import { Prisma } from '@prisma/client';
import { isRetryableDbConflict, withDbRetry } from './db-retry';

const deadlock = () =>
  new Prisma.PrismaClientKnownRequestError(
    'Transaction failed due to a write conflict or a deadlock',
    {
      code: 'P2034',
      clientVersion: 'test',
    }
  );
const rawDeadlock = () =>
  new Prisma.PrismaClientKnownRequestError('Raw query failed', {
    code: 'P2010',
    clientVersion: 'test',
    meta: { code: '40P01', message: 'deadlock detected' },
  });

describe('withDbRetry · reintento acotado de la transacción de la base', () => {
  it('reconoce interbloqueo y serialización, y nada más', () => {
    expect(isRetryableDbConflict(deadlock())).toBe(true);
    expect(isRetryableDbConflict(rawDeadlock())).toBe(true);
    expect(
      isRetryableDbConflict(new Error('ERROR: could not serialize access due to read/write'))
    ).toBe(true);
    expect(isRetryableDbConflict(new Error('ERROR: deadlock detected'))).toBe(true);
    // Un error de negocio o una llave repetida NO se repiten.
    expect(isRetryableDbConflict(new Error('No queda inventario'))).toBe(false);
    expect(
      isRetryableDbConflict(
        new Prisma.PrismaClientKnownRequestError('Unique', { code: 'P2002', clientVersion: 'test' })
      )
    ).toBe(false);
  });

  it('la transacción que Prisma cierra por tiempo (P2028) o sin conexión libre del pool (P2024) también se repite', () => {
    for (const code of ['P2028', 'P2024']) {
      expect(
        isRetryableDbConflict(
          new Prisma.PrismaClientKnownRequestError('Timeout', { code, clientVersion: 'test' })
        )
      ).toBe(true);
    }
  });

  it('un interbloqueo se repite y la segunda vez sale', async () => {
    const fn = jest.fn().mockRejectedValueOnce(deadlock()).mockResolvedValueOnce('ok');
    const onRetry = jest.fn();
    await expect(withDbRetry(fn, { baseDelayMs: 0, onRetry })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('está ACOTADO: tras 3 intentos relanza el mismo error (no insiste sin fin)', async () => {
    const error = rawDeadlock();
    const fn = jest.fn().mockRejectedValue(error);
    await expect(withDbRetry(fn, { baseDelayMs: 0 })).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('un error de negocio no se repite: una sola llamada', async () => {
    const error = new Error('El asiento ya no está disponible');
    const fn = jest.fn().mockRejectedValue(error);
    await expect(withDbRetry(fn, { baseDelayMs: 0 })).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
