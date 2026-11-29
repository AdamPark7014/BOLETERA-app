const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWhatsapp, parseSiteContent } = require('../dist/site-content.js');
const { agePolicySummary } = require('../dist/event-policies.js');

describe('agePolicySummary', () => {
  it('la edad mínima manda', () => {
    assert.equal(agePolicySummary({ minAge: 18, ticketFromAge: 3 }), 'Solo mayores de 18 años.');
  });

  it('desde qué edad se paga boleto', () => {
    assert.equal(
      agePolicySummary({ minAge: null, ticketFromAge: 3 }),
      'Todas las edades; desde los 3 años pagan boleto.'
    );
    assert.equal(
      agePolicySummary({ ticketFromAge: 1 }),
      'Todas las edades; desde 1 año pagan boleto.'
    );
    assert.equal(
      agePolicySummary({ minAge: 0, ticketFromAge: 0 }),
      'Todas las edades; todos pagan boleto.'
    );
  });

  it('sin datos no dice nada', () => {
    assert.equal(agePolicySummary({}), null);
    assert.equal(agePolicySummary({ minAge: 0, ticketFromAge: null }), null);
  });
});

describe('normalizeWhatsapp', () => {
  it('un número de 10 dígitos se toma como mexicano', () => {
    assert.equal(normalizeWhatsapp('222 123 4567'), '522221234567');
  });

  it('quita signos, espacios y el 1 de celular que ya no se usa', () => {
    assert.equal(normalizeWhatsapp('+52 1 (222) 123-4567'), '522221234567');
    assert.equal(normalizeWhatsapp('+52 222 123 4567'), '522221234567');
  });

  it('respeta otros países', () => {
    assert.equal(normalizeWhatsapp('+1 415 555 0100'), '14155550100');
  });

  it('rechaza lo que no parece teléfono', () => {
    assert.equal(normalizeWhatsapp(''), undefined);
    assert.equal(normalizeWhatsapp('12345'), undefined);
    assert.equal(normalizeWhatsapp(5222212345), undefined);
    assert.equal(normalizeWhatsapp(null), undefined);
  });
});

describe('parseSiteContent con WhatsApp', () => {
  const slide = { url: '/hero.jpg', label: 'Hero', alt: 'Escenario' };

  it('guarda el número normalizado', () => {
    const parsed = parseSiteContent({ heroSlides: [slide], supportWhatsapp: '222 123 4567' });
    assert.equal(parsed.supportWhatsapp, '522221234567');
  });

  it('sin número válido no agrega la llave', () => {
    const parsed = parseSiteContent({ heroSlides: [slide], supportWhatsapp: 'abc' });
    assert.equal('supportWhatsapp' in parsed, false);
  });
});
