import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conConfirmacionDeCupo } from './confirma-cupo.ts';

const retiro = { code: 'CUPO_SACA_DE_LA_VENTA', message: '20 lugares salen de la venta.' };
const conVentana = (acepta: boolean) => {
  Object.assign(globalThis, { window: { confirm: () => acepta } });
};

/** Falla la primera vez, como el API sin confirmación; apunta con qué se le llamó. */
function api(error: unknown) {
  const llamadas: boolean[] = [];
  const pide = async (confirmaRetiro: boolean) => {
    llamadas.push(confirmaRetiro);
    if (!confirmaRetiro) throw error;
    return 'guardado';
  };
  return { llamadas, pide };
}

test('con el sí se repite confirmando; el cuerpo llega en body o en details', async () => {
  conVentana(true);
  for (const error of [{ body: retiro }, { details: retiro }]) {
    const { llamadas, pide } = api(error);
    assert.equal(await conConfirmacionDeCupo(pide), 'guardado');
    assert.deepEqual(llamadas, [false, true]);
  }
});

test('con el no, o con otro error, no se repite', async () => {
  conVentana(false);
  const rechazado = api({ body: retiro });
  await assert.rejects(conConfirmacionDeCupo(rechazado.pide));
  assert.deepEqual(rechazado.llamadas, [false]);

  conVentana(true);
  const otro = api({ body: { code: 'SEATS_IN_USE' } });
  await assert.rejects(conConfirmacionDeCupo(otro.pide));
  assert.deepEqual(otro.llamadas, [false]);
});
