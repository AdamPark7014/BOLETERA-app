import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REINTENTO_FIJO_MS,
  aplicarEnvio,
  bloqueoDeCierre,
  boletosDePayload,
  clienteDePayload,
  detalleDeVenta,
  efectivoSinRegistrar,
  esDeOtroCajero,
  motivoEnPalabras,
  pendientesDeCierre,
  enProcesoDeCuerpo,
  esperaTrasReintentos,
  estadoDeVenta,
  hora24,
  montoDeVenta,
  payloadConTotalConfirmado,
  puedeCerrarConSupervisor,
  puedeReintentarAhora,
  revisionDeCuerpo,
  snapshotDePayload,
  tenderDePayload,
  textoNoCerrarPorEnviar,
  textoNoCerrarPorRevisar,
  textosDeBloqueo,
  tocaReenviar,
  type VentaEnCola,
} from './queue-review.ts';

const T0 = Date.parse('2026-12-21T20:00:00.000Z');
const iso = (offsetMs: number) => new Date(T0 + offsetMs).toISOString();

function venta(
  extra: Partial<VentaEnCola> = {},
  checkoutData: Record<string, unknown> = {}
): VentaEnCola {
  return {
    id: 'v1',
    createdAt: iso(0),
    payload: {
      type: 'pos',
      clientSaleId: 'v1',
      checkoutData: { paymentMethod: 'CASH', quantity: 2, expectedTotal: 500, ...checkoutData },
    },
    ...extra,
  };
}

test('el calendario de reintentos: 15 s, 30 s, 1 min, 2 min y luego cada 5 min', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 20].map(esperaTrasReintentos), [
    15_000,
    30_000,
    60_000,
    120_000,
    REINTENTO_FIJO_MS,
    REINTENTO_FIJO_MS,
    REINTENTO_FIJO_MS,
  ]);
  assert.equal(REINTENTO_FIJO_MS, 5 * 60_000);
});

test('estados: en camino, en proceso o por revisar', () => {
  assert.equal(estadoDeVenta(venta()), 'EN_CAMINO');
  assert.equal(estadoDeVenta(venta({ pending: { since: iso(0), retries: 0 } })), 'EN_PROCESO');
  assert.equal(
    estadoDeVenta(venta({ revision: { message: 'x', markedAt: iso(0) } })),
    'POR_REVISAR'
  );
});

test('una venta en proceso solo se reenvía en su calendario, aunque vuelva la red', () => {
  const v = venta({ pending: { since: iso(0), retries: 0 }, attempts: 1, lastAttemptAt: iso(0) });
  assert.equal(tocaReenviar(v, T0 + 14_000, false), false);
  assert.equal(tocaReenviar(v, T0 + 14_000, true), false);
  assert.equal(tocaReenviar(v, T0 + 15_000, false), true);
  const segunda = { ...v, pending: { since: iso(0), retries: 1 }, lastAttemptAt: iso(15_000) };
  assert.equal(tocaReenviar(segunda, T0 + 44_000, false), false);
  assert.equal(tocaReenviar(segunda, T0 + 45_000, false), true);
  const lejana = { ...v, pending: { since: iso(0), retries: 9 }, lastAttemptAt: iso(0) };
  assert.equal(tocaReenviar(lejana, T0 + 299_000, false), false);
  assert.equal(tocaReenviar(lejana, T0 + 300_000, false), true);
});

test('una venta por revisar nunca se reenvía sola', () => {
  const v = venta({
    revision: { message: 'x', markedAt: iso(0) },
    attempts: 1,
    lastAttemptAt: iso(0),
  });
  assert.equal(tocaReenviar(v, T0 + 3_600_000, true), false);
});

test('una venta en camino sale de inmediato la primera vez y con la red de vuelta; si no, por calendario', () => {
  assert.equal(tocaReenviar(venta(), T0, false), true);
  const fallida = venta({ attempts: 1, lastAttemptAt: iso(0), sendError: 'Sin red' });
  assert.equal(tocaReenviar(fallida, T0 + 1_000, true), true);
  assert.equal(tocaReenviar(fallida, T0 + 1_000, false), false);
  assert.equal(tocaReenviar(fallida, T0 + 15_000, false), true);
});

test('«Reintentar ahora» espera 5 s desde el último envío de esa venta', () => {
  assert.equal(puedeReintentarAhora({ lastAttemptAt: undefined }, T0), true);
  assert.equal(puedeReintentarAhora({ lastAttemptAt: iso(0) }, T0 + 4_999), false);
  assert.equal(puedeReintentarAhora({ lastAttemptAt: iso(0) }, T0 + 5_000), true);
});

test('en proceso: «en proceso» cuenta el primer aviso y cada reenvío; la red caída también cuenta', () => {
  const uno = aplicarEnvio(
    venta(),
    { kind: 'EN_PROCESO', body: { publicId: 'BT-5', expiresAt: '2026-12-21T21:00:00.000Z' } },
    iso(0)
  );
  assert.equal(uno?.pending?.retries, 0);
  assert.equal(uno?.pending?.since, iso(0));
  assert.equal(uno?.pending?.publicId, 'BT-5');
  assert.equal(uno?.attempts, 1);
  assert.equal(uno?.revision, undefined);

  const dos = aplicarEnvio(uno!, { kind: 'EN_PROCESO', body: {} }, iso(15_000));
  assert.equal(dos?.pending?.retries, 1);
  assert.equal(dos?.pending?.since, iso(0));
  assert.equal(dos?.pending?.publicId, 'BT-5');

  const red = aplicarEnvio(dos!, { kind: 'SIN_RESPUESTA', message: 'Sin red' }, iso(45_000));
  assert.equal(red?.pending?.retries, 2);
  assert.equal(red?.sendError, 'Sin red');
  assert.equal(red?.attempts, 3);
  assert.equal(estadoDeVenta(red!), 'EN_PROCESO');
});

test('un rechazo marca «por revisar» con el motivo estructurado y quita lo de en proceso', () => {
  const enProceso = aplicarEnvio(venta(), { kind: 'EN_PROCESO', body: {} }, iso(0))!;
  const r = aplicarEnvio(
    enProceso,
    {
      kind: 'RECHAZADA',
      message: 'El total cambió',
      body: {
        code: 'ORDER_TOTAL_CHANGED',
        message: 'El total cambió de $500.00 a $575.00',
        expectedTotal: 500,
        total: '575',
        currency: 'MXN',
        extra: 'no se guarda',
      },
    },
    iso(20_000)
  )!;
  assert.equal(estadoDeVenta(r), 'POR_REVISAR');
  assert.equal(r.pending, undefined);
  assert.deepEqual(r.revision, {
    message: 'El total cambió de $500.00 a $575.00',
    markedAt: iso(20_000),
    code: 'ORDER_TOTAL_CHANGED',
    expectedTotal: 500,
    total: 575,
    currency: 'MXN',
  });
});

test('subió: la fila se borra; sin respuesta no cambia de estado ni pierde el motivo', () => {
  assert.equal(aplicarEnvio(venta(), { kind: 'SUBIDA' }, iso(0)), null);
  const marcada = venta({ revision: { message: 'x', code: 'ORDER_FAILED', markedAt: iso(0) } });
  const r = aplicarEnvio(marcada, { kind: 'SIN_RESPUESTA', message: 'Sin red' }, iso(1_000))!;
  assert.equal(r.revision?.code, 'ORDER_FAILED');
  assert.equal(r.sendError, 'Sin red');
  // Un envío posterior que sí contesta limpia el aviso de red.
  const ok = aplicarEnvio(
    r,
    { kind: 'RECHAZADA', message: 'otra', body: { code: 'ORDER_FAILED' } },
    iso(2_000)
  )!;
  assert.equal(ok.sendError, undefined);
});

test('revisionDeCuerpo y enProcesoDeCuerpo solo guardan campos conocidos y válidos', () => {
  const rev = revisionDeCuerpo(
    { refundAmount: 'abc', publicId: ' BT-1 ', foo: 1 },
    'texto',
    iso(0)
  );
  assert.deepEqual(rev, { message: 'texto', markedAt: iso(0), publicId: 'BT-1' });
  const proceso = enProcesoDeCuerpo(undefined, {}, iso(0));
  assert.deepEqual(proceso, { since: iso(0), retries: 0 });
});

test('cerrar con supervisor: más de 15 min en proceso y al menos 3 reintentos', () => {
  const p = (minutos: number, retries: number) => ({ since: iso(-minutos * 60_000), retries });
  assert.equal(puedeCerrarConSupervisor(p(16, 3), T0), true);
  assert.equal(puedeCerrarConSupervisor(p(16, 2), T0), false);
  assert.equal(puedeCerrarConSupervisor(p(15, 5), T0), false);
  assert.equal(puedeCerrarConSupervisor(p(14, 5), T0), false);
  assert.equal(puedeCerrarConSupervisor(p(60, 9), T0), true);
  assert.equal(puedeCerrarConSupervisor(undefined, T0), false);
});

test('el corte: libre, bloqueado o con supervisor', () => {
  assert.equal(bloqueoDeCierre([], T0).kind, 'LIBRE');

  const enCamino = venta({ id: 'a' });
  const porRevisar = venta({ id: 'b', revision: { message: 'x', markedAt: iso(0) } });
  const reciente = venta({ id: 'c', pending: { since: iso(-60_000), retries: 4 } });
  const atascada = venta({ id: 'd', pending: { since: iso(-20 * 60_000), retries: 5 } });

  const solo = (v: VentaEnCola) => bloqueoDeCierre([v], T0);
  assert.equal(solo(enCamino).kind, 'BLOQUEADO');
  assert.equal(solo(enCamino).porEnviar, 1);
  assert.equal(solo(porRevisar).kind, 'BLOQUEADO');
  assert.equal(solo(porRevisar).porRevisar, 1);
  assert.equal(solo(reciente).kind, 'BLOQUEADO');
  assert.equal(solo(reciente).enProceso, 1);

  const sup = solo(atascada);
  assert.equal(sup.kind, 'SUPERVISOR');
  assert.deepEqual(sup.idsAtascadas, ['d']);

  // Con cualquier otra venta que bloquea, un supervisor no basta.
  assert.equal(bloqueoDeCierre([atascada, enCamino], T0).kind, 'BLOQUEADO');
  assert.equal(bloqueoDeCierre([atascada, porRevisar], T0).kind, 'BLOQUEADO');
  assert.equal(bloqueoDeCierre([atascada, reciente], T0).kind, 'BLOQUEADO');
});

test('una venta que un supervisor ya dejó así no vuelve a bloquear el siguiente corte', () => {
  const cerrada = venta({
    pending: { since: iso(-90 * 60_000), retries: 8 },
    supervisorClosedAt: iso(-60 * 60_000),
  });
  assert.equal(bloqueoDeCierre([cerrada], T0).kind, 'LIBRE');
});

test('los textos del bloqueo son los de Android y dicen cuántas', () => {
  assert.equal(
    textoNoCerrarPorRevisar(1),
    'Hay 1 venta por revisar. Resuélvela aquí antes de cerrar el turno.'
  );
  assert.equal(
    textoNoCerrarPorRevisar(3),
    'Hay 3 ventas por revisar. Resuélvelas aquí antes de cerrar el turno.'
  );
  assert.equal(
    textoNoCerrarPorEnviar(1),
    'Hay 1 venta sin enviar. Espera a que se envíe antes de cerrar el turno.'
  );
  assert.equal(
    textoNoCerrarPorEnviar(2),
    'Hay 2 ventas sin enviar. Espera a que se envíen antes de cerrar el turno.'
  );
  const lineas = textosDeBloqueo(
    bloqueoDeCierre(
      [
        venta({ id: 'a' }),
        venta({ id: 'b', revision: { message: 'x', markedAt: iso(0) } }),
        venta({ id: 'c', pending: { since: iso(-1_000), retries: 0 } }),
      ],
      T0
    )
  );
  assert.equal(lineas.length, 3);
  assert.deepEqual(textosDeBloqueo(bloqueoDeCierre([], T0)), []);
});

test('lo que se lee de la venta: forma de pago, cliente, boletos y monto', () => {
  assert.equal(tenderDePayload(venta().payload), 'CASH');
  assert.equal(tenderDePayload(venta({}, { paymentMethod: 'CARD' }).payload), 'CARD');
  assert.equal(
    tenderDePayload(
      venta(
        {},
        {
          paymentParts: [
            { method: 'CASH', amount: 100 },
            { method: 'CARD', amount: 400 },
          ],
        }
      ).payload
    ),
    'MIXED'
  );
  assert.equal(clienteDePayload(venta({}, { buyerName: 'Ana López' }).payload), 'Ana López');
  assert.equal(clienteDePayload(venta({}, { buyerEmail: 'ana@x.mx' }).payload), 'ana@x.mx');
  assert.equal(clienteDePayload(venta().payload), 'Sin nombre');
  assert.equal(boletosDePayload(venta().payload), 2);
  assert.equal(boletosDePayload(venta({}, { seatIds: ['a1', 'a2', 'a3'] }).payload), 3);
  assert.equal(montoDeVenta(venta()), 500);
  // Una venta vieja sin `expectedTotal` usa la cifra que dijo el servidor, y si no, nada.
  const vieja = venta({ revision: { message: 'x', total: 575, markedAt: iso(0) } });
  (vieja.payload as { checkoutData: Record<string, unknown> }).checkoutData.expectedTotal =
    undefined;
  assert.equal(montoDeVenta(vieja), 575);
  assert.equal(montoDeVenta({ payload: {}, revision: undefined }), null);
});

test('la hora es de 24 horas en la hora de Ciudad de México', () => {
  assert.equal(hora24('2026-12-21T20:05:00.000Z'), '14:05');
  assert.equal(hora24('2026-12-21T06:30:00.000Z'), '00:30');
  assert.equal(hora24('no es una fecha'), '');
});

test('snapshot de la venta guardada: tarjeta y mixto llevan lo cobrado con tarjeta', () => {
  assert.deepEqual(snapshotDePayload(venta({}, { paymentMethod: 'CARD' }).payload), {
    tender: 'CARD',
    expectedTotal: 500,
    cardAmount: 500,
  });
  assert.deepEqual(
    snapshotDePayload(
      venta(
        {},
        {
          paymentParts: [
            { method: 'CASH', amount: 100 },
            { method: 'CARD', amount: 400 },
          ],
          cashReceived: 200,
          changeGiven: 100,
        }
      ).payload
    ),
    { tender: 'MIXED', expectedTotal: 500, cardAmount: 400, cashReceived: 200 }
  );
});

test('confirmar el total nuevo: misma clave, expectedTotal nuevo y mixto con el efectivo al día', () => {
  const mixta = venta(
    {},
    {
      expectedTotal: 500,
      paymentParts: [
        { method: 'CASH', amount: 100 },
        { method: 'CARD', amount: 400 },
      ],
      cashReceived: 200,
      changeGiven: 100,
    }
  ).payload as { clientSaleId: string; checkoutData: Record<string, unknown> };
  const nueva = payloadConTotalConfirmado(mixta, {
    expectedTotal: 575,
    cashDue: 175,
    cashReceived: 200,
    cardAmount: 400,
  });
  assert.equal(nueva.clientSaleId, 'v1');
  assert.equal(nueva.checkoutData.expectedTotal, 575);
  assert.deepEqual(nueva.checkoutData.paymentParts, [
    { method: 'CASH', amount: 175 },
    { method: 'CARD', amount: 400 },
  ]);
  assert.equal(nueva.checkoutData.cashReceived, 200);
  assert.equal(nueva.checkoutData.changeGiven, 25);
  // No toca la venta de origen.
  assert.equal(mixta.checkoutData.expectedTotal, 500);
});

test('confirmar el total nuevo en efectivo sin efectivo guardado no inventa lo recibido', () => {
  const efectivo = venta().payload as { checkoutData: Record<string, unknown> };
  const nueva = payloadConTotalConfirmado(efectivo, {
    expectedTotal: 575,
    cashDue: 575,
    cashReceived: 575,
    cardAmount: null,
  });
  assert.equal(nueva.checkoutData.expectedTotal, 575);
  assert.equal('cashReceived' in nueva.checkoutData, false);
  assert.equal('changeGiven' in nueva.checkoutData, false);
  assert.equal('paymentParts' in nueva.checkoutData, false);
});

const sinRed = (
  extra: Record<string, unknown> = {},
  fuera: Partial<VentaEnCola> = {}
): VentaEnCola => ({
  id: 'cs-1',
  createdAt: iso(0),
  payload: {
    type: 'pos',
    detalle: { evento: 'Noche de gala', zona: 'VIP', lugares: ['Fila A 12', 'Fila A 13'] },
    checkoutData: {
      seatIds: ['s1', 's2'],
      cashierId: 'caja-1',
      buyerName: 'Ana Pérez',
      expectedTotal: 250,
      paymentMethod: 'CASH',
    },
    ...extra,
  },
  ...fuera,
});

test('el detalle de la venta dice cuántos boletos, zona, lugares y evento', () => {
  assert.equal(
    detalleDeVenta(sinRed().payload),
    '2 boletos · VIP · Fila A 12, Fila A 13 · Noche de gala'
  );
  assert.equal(detalleDeVenta({ checkoutData: { quantity: 1 } }), '1 boleto');
});

test('una venta de otra persona en la misma caja se reconoce; sin cajero guardado, no', () => {
  assert.equal(esDeOtroCajero(sinRed().payload, 'caja-2'), true);
  assert.equal(esDeOtroCajero(sinRed().payload, 'caja-1'), false);
  assert.equal(esDeOtroCajero({ checkoutData: {} }, 'caja-2'), false);
  assert.equal(esDeOtroCajero(sinRed().payload, null), false);
});

test('el motivo se dice en palabras de ventanilla, sin ids ni inglés', () => {
  const con = (message: string, code?: string) =>
    motivoEnPalabras({ revision: { message, markedAt: iso(0), ...(code ? { code } : {}) } });
  assert.equal(
    con('Seat cmy36ltho000abfcokxf6fpqw not available'),
    'El lugar ya no está disponible: otro lo apartó o lo compró.'
  );
  assert.equal(
    con('Only 0 of 1 tickets available for this offer'),
    'Ya no quedan boletos suficientes en esa zona.'
  );
  assert.equal(con('x', 'ORDER_TOTAL_CHANGED'), 'El precio cambió desde que se cobró.');
  assert.equal(con('x', 'SETTLEMENT_REFUND_REQUIRED'), 'No se pudieron emitir los boletos.');
  assert.equal(con('Ese turno es de otro cajero.'), 'Ese turno es de otro cajero.');
  assert.equal(con('Internal server error'), 'El servidor no aceptó la venta.');
  assert.equal(motivoEnPalabras({}), 'Espera a que vuelva la red.');
});

test('al cerrar con gerente se reporta cada venta que bloquea, con monto, detalle y motivo', () => {
  const ventas = [
    sinRed({}, { revision: { message: 'Seat x not available', markedAt: iso(1) } }),
    sinRed({}, { id: 'cs-2', supervisorClosedAt: iso(2) }),
  ];
  assert.deepEqual(pendientesDeCierre(ventas), [
    {
      vendedorId: 'caja-1',
      clientSaleId: 'cs-1',
      total: 250,
      forma: 'CASH',
      creada: iso(0),
      cliente: 'Ana Pérez',
      detalle: '2 boletos · VIP · Fila A 12, Fila A 13 · Noche de gala',
      razon: 'El lugar ya no está disponible: otro lo apartó o lo compró.',
    },
  ]);
});

test('el efectivo cobrado y sin registrar: efectivo completo, la parte en efectivo del mixto y nada de tarjeta', () => {
  const filas = [
    venta({ id: 'a' }),
    venta({ id: 'b' }, { paymentMethod: 'CARD' }),
    venta(
      { id: 'c' },
      {
        expectedTotal: 900,
        paymentParts: [
          { method: 'CASH', amount: 300 },
          { method: 'CARD', amount: 600 },
        ],
      }
    ),
    venta({ id: 'd', supervisorClosedAt: iso(1000) }),
  ];
  // La ya reportada en un corte se apartó entonces: no es dinero de este turno.
  assert.equal(efectivoSinRegistrar(filas), 800);
  assert.equal(efectivoSinRegistrar([]), 0);
});

test('lo que vendió otra persona: detiene el corte y se reporta una vez; su efectivo no es de este turno', () => {
  const ajena = sinRed();
  assert.equal(bloqueoDeCierre([ajena], T0, 'caja-2').kind, 'BLOQUEADO');
  assert.equal(pendientesDeCierre([ajena], 'caja-2')[0]!.vendedorId, 'caja-1');
  assert.equal(efectivoSinRegistrar([ajena], 'caja-2'), 0);
  assert.equal(efectivoSinRegistrar([ajena], 'caja-1'), 250);

  // Ya la reportó la otra persona: no la detiene más, pero el corte de quien la vendió todavía la pide.
  const avisada = sinRed({}, { avisadaEn: ['caja-2'] });
  assert.equal(bloqueoDeCierre([avisada], T0, 'caja-2').kind, 'LIBRE');
  assert.deepEqual(pendientesDeCierre([avisada], 'caja-2'), []);
  assert.equal(bloqueoDeCierre([avisada], T0, 'caja-1').kind, 'BLOQUEADO');
  assert.equal(pendientesDeCierre([avisada], 'caja-1').length, 1);
});

test('la que el servidor dice que ya se resolvió no bloquea el corte ni cuenta como efectivo', () => {
  const lista = sinRed(
    {},
    { revision: { code: 'SALE_ALREADY_RESOLVED', message: 'Ya se resolvió', markedAt: iso(1) } }
  );
  assert.equal(bloqueoDeCierre([lista], T0, 'caja-1').kind, 'LIBRE');
  assert.deepEqual(pendientesDeCierre([lista], 'caja-1'), []);
  assert.equal(efectivoSinRegistrar([lista], 'caja-1'), 0);
});
