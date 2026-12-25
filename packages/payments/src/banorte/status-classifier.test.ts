import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseBanorteStatusText, parseBanorteSettlement, parseBanorteResponse } from './webhook.ts';

/**
 * El caso que motiva este archivo: la implementación anterior clasificaba por
 * subcadena, así que `"transacción no aprobada".includes("aprobada")` era `true`
 * y un cobro RECHAZADO se conciliaba como completado. Como el reconciliador
 * llama a `completeOrder` cuando ve `completed`, eso emitía boletos sin haber
 * cobrado, de forma recurrente y silenciosa.
 */
describe('parseBanorteStatusText', () => {
  it('no confunde una negación con una aprobación', () => {
    assert.notEqual(parseBanorteStatusText('Transacción no aprobada'), 'completed');
    assert.notEqual(parseBanorteStatusText('TRANSACCION NO APROBADA'), 'completed');
    assert.notEqual(parseBanorteStatusText('operación sin éxito'), 'completed');
  });

  it('reconoce una aprobación real', () => {
    assert.equal(parseBanorteStatusText('Transacción aprobada'), 'completed');
    assert.equal(parseBanorteStatusText('Payment approved'), 'completed');
    assert.equal(parseBanorteStatusText('Cobro exitoso'), 'completed');
  });

  it('el rechazo gana aunque el texto mencione después algo positivo', () => {
    // Una página de error puede traer un pie con "pagos aprobados" o similar.
    assert.equal(parseBanorteStatusText('Rechazada. Consulte sus pagos aprobados.'), 'declined');
  });

  it('prioriza el código de respuesta explícito sobre el texto', () => {
    assert.equal(parseBanorteStatusText('CODIGO_RESPUESTA=00 aprobada'), 'completed');
    assert.equal(parseBanorteStatusText('CODIGO_RESPUESTA=51 aprobada'), 'declined');
  });

  it('ante cualquier duda devuelve pending, nunca completed', () => {
    assert.equal(parseBanorteStatusText('<html><body>502 Bad Gateway</body></html>'), 'pending');
    assert.equal(parseBanorteStatusText(''), 'pending');
    assert.equal(parseBanorteStatusText('mantenimiento programado'), 'pending');
    // "00" suelto dentro de otro campo ya no basta para dar por cobrado.
    assert.equal(parseBanorteStatusText('{"amount":"00","status":"unknown"}'), 'pending');
  });

  it('distingue expirada y cancelada', () => {
    assert.equal(parseBanorteStatusText('Referencia expirada'), 'expired');
    assert.equal(parseBanorteStatusText('Operación cancelada por el usuario'), 'cancelled');
  });
});

describe('parseBanorteSettlement', () => {
  it('extrae el importe realmente liquidado', () => {
    assert.equal(parseBanorteSettlement({ IMPORTE: '1234.50' }).amount, 1234.5);
    assert.equal(parseBanorteSettlement({ amount: 99 }).amount, 99);
  });

  it('traduce el código de moneda ISO numérico', () => {
    assert.equal(parseBanorteSettlement({ MONEDA: '484' }).currency, 'MXN');
    assert.equal(parseBanorteSettlement({ MONEDA: '840' }).currency, 'USD');
  });

  it('devuelve undefined si no hay importe, en vez de asumir cero', () => {
    // Un 0 implícito se compararía contra el total de la orden y marcaría
    // descuadre en toda venta: hay que distinguir "no vino el dato".
    assert.equal(parseBanorteSettlement({}).amount, undefined);
    assert.equal(parseBanorteSettlement({ IMPORTE: 'n/a' }).amount, undefined);
  });
});

describe('parseBanorteResponse: el veredicto sale de un campo, nunca del texto suelto', () => {
  it('un rechazo explícito (código o estado) es declined', () => {
    assert.equal(parseBanorteResponse({ CODIGO_RESPUESTA: '51' }).status, 'declined');
    assert.equal(parseBanorteResponse({ ESTATUS: 'Rechazada' }).status, 'declined');
    assert.equal(parseBanorteResponse({ status: 'declined' }).status, 'declined');
  });

  it('una página o un mensaje que diga «failed» no es un rechazo: pendiente y desconocido', () => {
    const page = Object.fromEntries(
      new URLSearchParams('<html>Authentication failed. Acceso denegado</html>')
    );
    assert.deepEqual(parseBanorteResponse(page), { status: 'pending', unrecognized: true });
    const suelto = parseBanorteResponse({ mensaje: 'request failed' });
    assert.equal(suelto.status, 'pending');
    assert.equal(suelto.unrecognized, true);
  });

  it('tampoco es un cobro que diga «consulta exitosa» fuera del campo de estado', () => {
    assert.equal(parseBanorteResponse({ mensaje: 'Consulta exitosa' }).status, 'pending');
  });

  it('un estado que no conocemos queda pendiente y marcado, con lo que llegó', () => {
    assert.deepEqual(parseBanorteResponse({ ESTATUS: 'EN_REVISION_X' }), {
      status: 'pending',
      rawCode: 'EN_REVISION_X',
      unrecognized: true,
    });
  });

  it('«pendiente» es un estado conocido', () => {
    assert.equal(parseBanorteResponse({ status: 'pendiente' }).unrecognized, undefined);
  });

  it('un código 00 con estado de rechazo se contradice: no cobra ni rechaza', () => {
    assert.deepEqual(parseBanorteResponse({ CODIGO_RESPUESTA: '00', ESTATUS: 'rechazada' }), {
      status: 'pending',
      rawCode: '00',
      unrecognized: true,
    });
  });
});

describe('parseBanorteResponse: sin el manual, solo es rechazo lo que no admite duda', () => {
  it('un código que no es claramente de rechazo (en proceso, no localizada, falla) queda desconocido', () => {
    for (const code of ['09', '25', '68', '96', '99']) {
      const r = parseBanorteResponse({ CODIGO_RESPUESTA: code });
      assert.equal(r.status, 'pending', code);
      assert.equal(r.unrecognized, true, code);
    }
  });

  it('«failed» a secas habla de la petición, no del cobro', () => {
    const r = parseBanorteResponse({ status: 'failed', message: 'Firma invalida' });
    assert.equal(r.status, 'pending');
    assert.equal(r.unrecognized, true);
  });

  it('código y estado que se contradicen, en cualquier sentido, no son veredicto', () => {
    for (const body of [
      { CODIGO_RESPUESTA: '51', ESTATUS: 'aprobada' },
      { CODIGO_RESPUESTA: '51', status: 'pendiente' },
    ]) {
      const r = parseBanorteResponse(body);
      assert.equal(r.status, 'pending');
      assert.equal(r.unrecognized, true);
    }
  });

  it('reconoce el campo escrito de otra forma, y «declinada»', () => {
    assert.equal(parseBanorteResponse({ STATUS: 'APROBADA' }).status, 'completed');
    assert.equal(parseBanorteResponse({ RESPONSE_CODE: '00' }).status, 'completed');
    assert.equal(parseBanorteResponse({ COD_RESP: '00' }).status, 'completed');
    assert.equal(parseBanorteResponse({ Estatus: 'DECLINADA' }).status, 'declined');
  });

  it('sin campo de estado dice qué campos llegaron, sin sus valores', () => {
    assert.equal(
      parseBanorteResponse({ RESULTADO_PAYW: 'x', TEXTO: 'y' }).rawCode,
      'campos: RESULTADO_PAYW, TEXTO'
    );
  });
});

describe('parseBanorteResponse: todo lo que llegó tiene que decir lo mismo', () => {
  const sinVeredicto = (body: Record<string, unknown>) => {
    const r = parseBanorteResponse(body);
    assert.equal(r.status, 'pending', JSON.stringify(body));
    assert.equal(r.unrecognized, true, JSON.stringify(body));
  };

  it('un estado que no conocemos junto a un código conocido: no hay veredicto', () => {
    sinVeredicto({ CODIGO_RESPUESTA: '00', ESTATUS: 'NO APROBADA' });
    sinVeredicto({ CODIGO_RESPUESTA: '00', ESTATUS: 'EN_REVISION_X' });
    sinVeredicto({ CODIGO_RESPUESTA: '00', ESTATUS: 'failed' });
    sinVeredicto({ CODIGO_RESPUESTA: '51', ESTATUS: 'EN_REVISION_X' });
  });

  it('dos campos de estado que no coinciden, «resultado» incluido', () => {
    sinVeredicto({ status: 'approved', ESTATUS: 'RECHAZADA' });
    sinVeredicto({ resultado: 'A', ESTATUS: 'CANCELADA' });
    sinVeredicto({ status: 'success', resultado: 'D' });
  });

  it('un código con letras no se ignora', () => {
    sinVeredicto({ CODIGO_RESPUESTA: 'N7', ESTATUS: 'aprobada' });
  });

  it('«responseCode» a secas no es un cobro', () => {
    sinVeredicto({ responseCode: '00' });
  });

  it('lo que sí coincide conserva su veredicto', () => {
    assert.equal(
      parseBanorteResponse({ CODIGO_RESPUESTA: '00', status: 'success' }).status,
      'completed'
    );
    assert.equal(
      parseBanorteResponse({ CODIGO_RESPUESTA: '51', status: 'failed' }).status,
      'declined'
    );
    assert.equal(parseBanorteResponse({ resultado: 'A' }, { aviso: true }).status, 'completed');
    assert.equal(parseBanorteResponse({ status: '00' }, { aviso: true }).status, 'completed');
  });

  it('en la consulta, «success», «0» o «A» no prueban un cobro: pueden decir «consulta atendida»', () => {
    sinVeredicto({ status: 'success' });
    sinVeredicto({ status: 'success', message: 'Referencia sin pagos' });
    sinVeredicto({ status: 0 });
    sinVeredicto({ responseCode: '00', status: 'success' });
    sinVeredicto({ status: 'success', data: { estatus: 'PENDIENTE' } });
    sinVeredicto({ resultado: 'A' });
  });

  it('un «resultado» distinto de «A» acompaña a un rechazo, pero solo no rechaza', () => {
    for (const body of [
      { CODIGO_RESPUESTA: '51', resultado: 'D' },
      { status: 'declined', resultado: 'D' },
      { ESTATUS: 'RECHAZADA', resultado: 'R' },
    ]) {
      assert.equal(parseBanorteResponse(body).status, 'declined', JSON.stringify(body));
    }
    sinVeredicto({ resultado: 'D' });
  });

  it('un código escrito de otra forma no prueba un cobro, pero sí lo contradice', () => {
    for (const body of [
      { status: 'approved', responseCode: '51' },
      { status: 'success', codigoRespuesta: '51' },
    ]) {
      assert.equal(
        parseBanorteResponse(body, { aviso: true }).status,
        'pending',
        JSON.stringify(body)
      );
    }
  });
});
