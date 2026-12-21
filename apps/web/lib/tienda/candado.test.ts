import test from 'node:test';
import assert from 'node:assert/strict';
import { conCandado, crearCandado } from './candado.ts';

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('el candado solo lo gana el primero y se puede soltar', () => {
  const c = crearCandado();
  assert.equal(c.tomar(), true);
  assert.equal(c.tomar(), false);
  assert.equal(c.tomado, true);
  c.soltar();
  assert.equal(c.tomar(), true);
});

test('doble toque en el mismo instante: el cobro corre una sola vez', async () => {
  const c = crearCandado();
  let cobros = 0;
  const cobrar = async () => {
    cobros += 1;
    await espera(20);
    return false;
  };
  const [a, b, d] = await Promise.all([
    conCandado(c, cobrar),
    conCandado(c, cobrar), // «Reintentar»
    conCandado(c, cobrar), // envío del formulario
  ]);
  assert.deepEqual([a, b, d], ['listo', 'ocupado', 'ocupado']);
  assert.equal(cobros, 1);
});

test('si el cobro falla (false) el candado se suelta y se puede reintentar', async () => {
  const c = crearCandado();
  assert.equal(await conCandado(c, async () => false), 'listo');
  assert.equal(c.tomado, false);
  assert.equal(await conCandado(c, async () => false), 'listo');
});

test('si el cobro lanza un error el candado también se suelta', async () => {
  const c = crearCandado();
  await assert.rejects(
    conCandado(c, async () => {
      throw new Error('red caída');
    }),
    /red caída/
  );
  assert.equal(c.tomado, false);
});

test('con el cobro en marcha y la página navegando el candado se queda puesto', async () => {
  const c = crearCandado();
  assert.equal(await conCandado(c, async () => true), 'navegando');
  assert.equal(c.tomado, true);
  // Un toque de más mientras navega no cobra.
  let cobros = 0;
  assert.equal(
    await conCandado(c, async () => {
      cobros += 1;
      return false;
    }),
    'ocupado'
  );
  assert.equal(cobros, 0);
});
