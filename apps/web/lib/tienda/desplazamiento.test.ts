import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinoAlAbrir } from './desplazamiento.ts';

test('al navegar dentro de la app la ficha abre arriba', () => {
  assert.deepEqual(destinoAlAbrir({ navegando: true, porHistorial: false, hash: '' }), {
    tipo: 'arriba',
  });
  assert.deepEqual(destinoAlAbrir({ navegando: true, porHistorial: false, hash: '#top' }), {
    tipo: 'arriba',
  });
});

test('con ancla va a la ancla', () => {
  assert.deepEqual(destinoAlAbrir({ navegando: true, porHistorial: false, hash: '#zonas-title' }), {
    tipo: 'ancla',
    id: 'zonas-title',
  });
});

test('en carga completa o con «atrás» no se toca la posición', () => {
  assert.deepEqual(destinoAlAbrir({ navegando: false, porHistorial: false, hash: '' }), {
    tipo: 'quieta',
  });
  assert.deepEqual(destinoAlAbrir({ navegando: true, porHistorial: true, hash: '' }), {
    tipo: 'quieta',
  });
});
