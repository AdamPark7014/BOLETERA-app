import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accionDePrecios, resultadoDePrecios } from './accion-precio.ts';

const pide = { requiresApproval: true };
const libre = { requiresApproval: false };

test('el botón dice lo que hace: nunca «Pedir aprobación» si publica el precio', () => {
  assert.deepEqual(accionDePrecios([libre, libre]), { enviar: 'Aplicar precios', firmar: null });
  assert.deepEqual(accionDePrecios([pide]), {
    enviar: 'Pedir aprobación',
    firmar: 'Aprobar y aplicar ahora',
  });
  assert.equal(accionDePrecios([pide, libre]).enviar, 'Aplicar y pedir aprobación');
});

test('el resultado se lee en palabras', () => {
  const r = (a: number, p: number, s: number) =>
    resultadoDePrecios({
      applied: Array(a).fill(0),
      pendingCreated: Array(p).fill(0),
      skipped: Array(s).fill(0),
    });
  assert.equal(r(2, 1, 0), '2 precios aplicados · 1 espera aprobación');
  assert.equal(r(1, 3, 1), '1 precio aplicado · 3 esperan aprobación · 1 sin cambio');
  assert.equal(r(0, 0, 0), 'Sin cambios.');
});
