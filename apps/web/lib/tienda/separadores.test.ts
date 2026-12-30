import assert from 'node:assert/strict';
import { test } from 'node:test';
import { puntoPegado, sinPartir, unirConPunto } from './separadores.ts';

test('el punto queda pegado a la palabra anterior', () => {
  assert.equal(
    puntoPegado('Daniel Boaventura · En Casa Tour'),
    'Daniel Boaventura\u00A0· En Casa Tour'
  );
  assert.equal(puntoPegado('a  ·  b\n· c'), 'a\u00A0·  b\u00A0· c');
  // Aplicarlo dos veces no cambia nada.
  assert.equal(puntoPegado(puntoPegado('a · b')), 'a\u00A0· b');
  assert.equal(puntoPegado('Sin separadores'), 'Sin separadores');
});

test('une solo las partes que hay, sin punto colgando', () => {
  assert.equal(
    unirConPunto(['Sábado', null, '', undefined, false, 'Puebla']),
    'Sábado\u00A0· Puebla'
  );
  assert.equal(unirConPunto(['Sola']), 'Sola');
  assert.equal(unirConPunto([]), '');
  // También los puntos que ya venían dentro de una parte.
  assert.equal(
    unirConPunto(['21:00 · hora de Cancún', 'Recinto']),
    '21:00\u00A0· hora de Cancún\u00A0· Recinto'
  );
});

test('el número o la letra final de una zona no se queda solo', () => {
  assert.equal(sinPartir('Preferente 108'), 'Preferente\u00A0108');
  assert.equal(sinPartir('Grada Norte B'), 'Grada Norte\u00A0B');
  assert.equal(sinPartir('Balcón superior'), 'Balcón superior');
});
