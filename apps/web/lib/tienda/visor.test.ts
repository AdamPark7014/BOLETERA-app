import test from 'node:test';
import assert from 'node:assert/strict';
import { visorRealistaActivo } from './visor.ts';

const bueno = { tieneWebgl: true, memoriaGb: 8, nucleos: 8 };

test('con WebGL y equipo suficiente el dibujo realista se enciende', () => {
  assert.equal(visorRealistaActivo(bueno), true);
  assert.equal(visorRealistaActivo({ tieneWebgl: true }), true);
});

test('el interruptor «0» lo apaga siempre', () => {
  assert.equal(visorRealistaActivo({ ...bueno, interruptor: '0' }), false);
  assert.equal(visorRealistaActivo({ ...bueno, interruptor: '1' }), true);
});

test('sin WebGL, con poca memoria, pocos núcleos o ahorro de datos se queda el dibujo de siempre', () => {
  assert.equal(visorRealistaActivo({ ...bueno, tieneWebgl: false }), false);
  assert.equal(visorRealistaActivo({ ...bueno, memoriaGb: 2 }), false);
  assert.equal(visorRealistaActivo({ ...bueno, nucleos: 2 }), false);
  assert.equal(visorRealistaActivo({ ...bueno, ahorroDeDatos: true }), false);
});
