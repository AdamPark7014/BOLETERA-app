import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { aspectoValido } from './aspecto.ts';

// El plano se lee del paquete ya compilado, que es el que consumen la web y las apps.
const { migrateToV3 } = createRequire(import.meta.url)('../../dist/index.js');

describe('aspecto del recinto', () => {
  it('se queda solo con los colores bien escritos', () => {
    assert.deepEqual(
      aspectoValido({ seat: '#4A4D55', wall: 'blanco', curtain: 'url(x)', techo: '#ffffff' }),
      { seat: '#4a4d55' }
    );
  });

  it('sin ningún color bueno no hay aspecto', () => {
    assert.equal(aspectoValido({ wall: '#fff' }), undefined);
    assert.equal(aspectoValido(null), undefined);
  });

  it('el plano lo conserva', () => {
    const m = migrateToV3({
      version: 3,
      venue: { look: { wall: '#e8e6e1' }, openAir: true },
      sections: [],
    });
    assert.deepEqual(m.venue?.look, { wall: '#e8e6e1' });
    assert.equal(m.venue?.openAir, true);
  });
});
