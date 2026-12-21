import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ENVIOS_ACCESO_OCUPADO,
  ESPERA_ACCESO_OCUPADO_MS,
  ORDER_ACCESS_BUSY,
  enviarOrden,
  esAccesoOcupado,
} from './reintento-orden.ts';

const ocupada = () =>
  new Response(JSON.stringify({ statusCode: 409, code: ORDER_ACCESS_BUSY, message: 'ocupada' }), {
    status: 409,
  });
const creada = () => new Response(JSON.stringify({ publicId: 'BT-1' }), { status: 201 });

/** Una cola de respuestas: cada envío saca la siguiente y cuenta cuántas veces se envió y cuánto se esperó. */
function simulacro(respuestas: Array<() => Response>) {
  const estado = { envios: 0, esperas: [] as number[] };
  return {
    estado,
    enviar: async () => {
      const hacer = respuestas[Math.min(estado.envios, respuestas.length - 1)]!;
      estado.envios += 1;
      return hacer();
    },
    esperar: async (ms: number) => {
      estado.esperas.push(ms);
    },
  };
}

test('solo el 409 con ese código cuenta como «acceso ocupado»', async () => {
  assert.equal(await esAccesoOcupado(ocupada()), true);
  assert.equal(await esAccesoOcupado(creada()), false);
  assert.equal(
    await esAccesoOcupado(
      new Response(JSON.stringify({ code: 'HOLDS_IN_ANOTHER_ORDER' }), { status: 409 })
    ),
    false
  );
  // El mismo código con otro estado, o un cuerpo que no es JSON, no se toma por «ocupado».
  assert.equal(
    await esAccesoOcupado(
      new Response(JSON.stringify({ code: ORDER_ACCESS_BUSY }), { status: 500 })
    ),
    false
  );
  assert.equal(await esAccesoOcupado(new Response('no es json', { status: 409 })), false);
});

test('revisar si está ocupada no gasta el cuerpo de la respuesta', async () => {
  const res = ocupada();
  assert.equal(await esAccesoOcupado(res), true);
  assert.equal((await res.json()).code, ORDER_ACCESS_BUSY);
});

test('una orden normal se envía una sola vez y sin esperar', async () => {
  const s = simulacro([creada]);
  const res = await enviarOrden(s.enviar, { esperar: s.esperar });
  assert.equal(res.status, 201);
  assert.equal(s.estado.envios, 1);
  assert.deepEqual(s.estado.esperas, []);
});

test('ocupada una vez: espera ~1 s, repite la misma petición y devuelve la buena', async () => {
  const s = simulacro([ocupada, creada]);
  const res = await enviarOrden(s.enviar, { esperar: s.esperar });
  assert.equal(res.status, 201);
  assert.equal(s.estado.envios, 2);
  assert.deepEqual(s.estado.esperas, [ESPERA_ACCESO_OCUPADO_MS]);
  assert.equal(ESPERA_ACCESO_OCUPADO_MS, 1000);
});

test('siempre ocupada: se detiene en el tope y devuelve la última respuesta para decirlo en pantalla', async () => {
  const s = simulacro([ocupada]);
  const res = await enviarOrden(s.enviar, { esperar: s.esperar });
  assert.equal(res.status, 409);
  assert.equal(await esAccesoOcupado(res), true);
  assert.equal(s.estado.envios, ENVIOS_ACCESO_OCUPADO);
  assert.equal(s.estado.esperas.length, ENVIOS_ACCESO_OCUPADO - 1);
});

test('otros 409 y otros errores no se repiten', async () => {
  const otro = () => new Response(JSON.stringify({ code: 'ORDER_TOTAL_CHANGED' }), { status: 409 });
  const s = simulacro([otro]);
  const res = await enviarOrden(s.enviar, { esperar: s.esperar });
  assert.equal(res.status, 409);
  assert.equal(s.estado.envios, 1);
  const caida = simulacro([() => new Response('', { status: 503 })]);
  assert.equal((await enviarOrden(caida.enviar, { esperar: caida.esperar })).status, 503);
  assert.equal(caida.estado.envios, 1);
});

test('un solo envío permitido: nunca repite', async () => {
  const s = simulacro([ocupada, creada]);
  const res = await enviarOrden(s.enviar, { esperar: s.esperar, envios: 1 });
  assert.equal(res.status, 409);
  assert.equal(s.estado.envios, 1);
});
