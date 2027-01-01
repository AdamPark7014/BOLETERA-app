import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSpeiReference } from './spei.ts';

describe('buildSpeiReference', () => {
  it('el concepto que ve el comprador lleva la marca Black Ticket, no el nombre interno', () => {
    const spei = buildSpeiReference('ORD-9VSZ-KMCJ-YANV', '072180000000000001');
    assert.equal(spei.reference, '9VSZKMCJYANV');
    assert.equal(spei.concept, 'BLACK TICKET 9VSZKMCJYANV');
    assert.equal(spei.clabe, '072180000000000001');
  });

  it('el concepto cabe en los 40 caracteres de SPEI y solo trae letras, números y espacios', () => {
    const spei = buildSpeiReference('ord_abcdefghijklmnopqrstuvwxyz0123456789', '072180000000000001');
    assert.equal(spei.reference.length, 12);
    assert.ok(spei.concept.length <= 40);
    assert.match(spei.concept, /^[A-Z0-9 ]+$/);
  });
});
