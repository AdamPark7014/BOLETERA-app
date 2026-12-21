import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HOLDS_IN_ANOTHER_ORDER,
  ORDER_ACCESS_BUSY,
  ORDER_TOTAL_CHANGED,
  destinoAccesoOcupado,
  destinoDeCompra,
  interpretarConflictoOrden,
} from './conflicto-orden.ts';

const ruta = (
  id: string,
  token?: string,
  sufijo = '',
  extra?: Record<string, string | undefined>
) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(extra ?? {})) if (v) p.set(k, v);
  if (token) p.set('t', token);
  const q = p.toString();
  return `/orders/${id}${sufijo}${q ? `?${q}` : ''}`;
};

test('lugares en otra orden SIN prueba: no lleva nada de la orden ajena', () => {
  const r = interpretarConflictoOrden({
    statusCode: 409,
    code: HOLDS_IN_ANOTHER_ORDER,
    message: 'Esos lugares ya están en otra compra en curso.',
  });
  assert.deepEqual(r, { codigo: HOLDS_IN_ANOTHER_ORDER, retomar: null });
});

test('lugares en otra orden CON prueba: trae cómo retomar la orden propia', () => {
  const r = interpretarConflictoOrden({
    code: HOLDS_IN_ANOTHER_ORDER,
    resume: {
      publicId: 'BT-9',
      status: 'PENDING',
      accessToken: 'tok',
      deviceToken: 'dev',
      expiresAt: '2026-12-21T20:00:00Z',
      paymentAction: {
        gateway: 'SPEI',
        reference: 'R1',
        metadata: { clabe: '0123', concept: 'BT-9' },
      },
    },
  });
  assert.equal(r?.codigo, HOLDS_IN_ANOTHER_ORDER);
  assert.equal(r && 'retomar' in r ? r.retomar?.publicId : null, 'BT-9');
  assert.equal(r && 'retomar' in r ? r.retomar?.accessToken : null, 'tok');
  assert.equal(r && 'retomar' in r ? r.retomar?.paymentAction?.metadata?.clabe : null, '0123');
});

test('un `resume` sin publicId se trata como sin prueba', () => {
  assert.deepEqual(
    interpretarConflictoOrden({ code: HOLDS_IN_ANOTHER_ORDER, resume: { accessToken: 'x' } }),
    { codigo: HOLDS_IN_ANOTHER_ORDER, retomar: null }
  );
  assert.deepEqual(interpretarConflictoOrden({ code: HOLDS_IN_ANOTHER_ORDER, resume: 'raro' }), {
    codigo: HOLDS_IN_ANOTHER_ORDER,
    retomar: null,
  });
});

test('el total cambió trae lo esperado y lo real, aunque lleguen como texto', () => {
  assert.deepEqual(
    interpretarConflictoOrden({
      code: ORDER_TOTAL_CHANGED,
      expectedTotal: 558,
      total: '589.90',
      currency: 'MXN',
    }),
    { codigo: ORDER_TOTAL_CHANGED, esperado: 558, total: 589.9, moneda: 'MXN' }
  );
});

test('el total cambió sin los dos importes no inventa nada', () => {
  assert.equal(interpretarConflictoOrden({ code: ORDER_TOTAL_CHANGED, total: 600 }), null);
  assert.equal(
    interpretarConflictoOrden({ code: ORDER_TOTAL_CHANGED, expectedTotal: '', total: 1 }),
    null
  );
  assert.equal(
    interpretarConflictoOrden({ code: ORDER_TOTAL_CHANGED, expectedTotal: 'x', total: 1 }),
    null
  );
});

test('otros cuerpos, textos o códigos no son estos casos: se decide por `code`, no por el texto', () => {
  assert.equal(interpretarConflictoOrden(null), null);
  assert.equal(interpretarConflictoOrden('lugares en otra orden'), null);
  assert.equal(
    interpretarConflictoOrden({ message: 'Esos lugares ya están en otra compra en curso.' }),
    null
  );
  assert.equal(interpretarConflictoOrden({ code: 'OTRA_COSA', total: 1, expectedTotal: 2 }), null);
});

test('Continuar mi compra: pago incrustado, referencia, pasarela externa o página de la orden', () => {
  const sí = () => true;
  const no = () => false;
  assert.deepEqual(
    destinoDeCompra(
      {
        publicId: 'BT-1',
        accessToken: 't',
        paymentAction: { gateway: 'CENTUMPAY', redirectUrl: 'https://x.centum.mx/p' },
      },
      'CARD',
      sí,
      ruta
    ),
    { href: '/orders/BT-1/pago?method=CARD&t=t', externo: false }
  );
  assert.deepEqual(
    destinoDeCompra(
      {
        publicId: 'BT-2',
        accessToken: 't',
        paymentAction: { gateway: 'BANORTE', redirectUrl: 'https://banco.example/pago' },
      },
      'CARD',
      no,
      ruta
    ),
    { href: 'https://banco.example/pago', externo: true }
  );
  assert.deepEqual(
    destinoDeCompra(
      {
        publicId: 'BT-3',
        accessToken: 't',
        paymentAction: {
          gateway: 'SPEI',
          reference: 'R9',
          metadata: { clabe: '012', concept: 'C' },
        },
      },
      'SPEI',
      no,
      ruta
    ),
    { href: '/orders/BT-3/pago?method=SPEI&ref=R9&clabe=012&concept=C&t=t', externo: false }
  );
  assert.deepEqual(destinoDeCompra({ publicId: 'BT-4', accessToken: 't' }, 'CARD', no, ruta), {
    href: '/orders/BT-4?t=t',
    externo: false,
  });
});

test('una dirección que no es http(s) nunca se usa como enlace', () => {
  const r = destinoDeCompra(
    { publicId: 'BT-5', paymentAction: { gateway: 'X', redirectUrl: 'javascript:alert(1)' } },
    'CARD',
    () => false,
    ruta
  );
  assert.equal(r.externo, false);
  assert.ok(r.href.startsWith('/orders/BT-5'));
});

test('acceso de la orden ocupado: se reconoce por su código y no es un lugar perdido', () => {
  assert.deepEqual(
    interpretarConflictoOrden({ statusCode: 409, code: ORDER_ACCESS_BUSY, message: 'ocupada' }),
    { codigo: ORDER_ACCESS_BUSY, retomar: null }
  );
});

test('acceso ocupado SIN resume: el aviso lleva a Mis boletos, no al pago', () => {
  const r = interpretarConflictoOrden({ statusCode: 409, code: ORDER_ACCESS_BUSY });
  assert.ok(r && r.codigo === ORDER_ACCESS_BUSY);
  assert.deepEqual(destinoAccesoOcupado(r.retomar, ruta), {
    href: '/cuenta',
    etiqueta: 'Ir a Mis boletos',
  });
});

test('acceso ocupado CON resume: el aviso lleva a la orden (con su token) y nunca a /pago', () => {
  const r = interpretarConflictoOrden({
    statusCode: 409,
    code: ORDER_ACCESS_BUSY,
    resume: { publicId: 'BT-77', accessToken: 'tok' },
  });
  assert.ok(r && r.codigo === ORDER_ACCESS_BUSY && r.retomar);
  const destino = destinoAccesoOcupado(r.retomar, ruta);
  assert.deepEqual(destino, { href: '/orders/BT-77?t=tok', etiqueta: 'Ver mi compra' });
  assert.ok(!destino.href.includes('/pago'));
});
