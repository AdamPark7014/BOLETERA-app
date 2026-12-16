import { withTimeout } from './with-timeout';

describe('withTimeout', () => {
  afterEach(() => jest.useRealTimers());

  it('devuelve el valor si llega a tiempo', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
  });

  it('propaga el error original si falla antes del plazo', async () => {
    await expect(withTimeout(Promise.reject(new Error('Redis caído')), 1000)).rejects.toThrow(
      'Redis caído'
    );
  });

  it('rechaza con el mensaje indicado al vencer el plazo', async () => {
    jest.useFakeTimers();
    const pending = withTimeout(new Promise(() => undefined), 500, 'sin respuesta');
    const assertion = expect(pending).rejects.toThrow('sin respuesta');
    await jest.advanceTimersByTimeAsync(500);
    await assertion;
  });

  it('no deja temporizadores vivos cuando la promesa resuelve primero', async () => {
    jest.useFakeTimers();
    await withTimeout(Promise.resolve(1), 10_000);
    expect(jest.getTimerCount()).toBe(0);
  });
});
