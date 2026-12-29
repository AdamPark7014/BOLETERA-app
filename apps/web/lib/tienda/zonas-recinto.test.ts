import assert from 'node:assert/strict';
import test from 'node:test';
import { zonasDeRecinto } from './zonas-recinto.ts';

test('los lados y el centro de una misma zona son un solo botón', () => {
  const nombres = [
    'Preferente Derecho',
    'VIP',
    'Preferente Izquierdo',
    'Luneta Derecha',
    'Luneta Central',
    'Balcón Inferior Derecho',
    'Balcón Central',
    'Balcón Superior Central',
    'Balcón Superior Izquierdo',
  ];
  const zona = zonasDeRecinto(nombres);
  assert.deepEqual(
    [...new Set(nombres.map(zona))],
    ['Preferente', 'VIP', 'Luneta', 'Balcón Inferior', 'Balcón Central', 'Balcón Superior']
  );
});

test('las secciones numeradas de un nivel son una zona', () => {
  const zona = zonasDeRecinto(['Nivel 300 · 301', 'Platea 103', 'Pista General']);
  assert.equal(zona('Nivel 300 · 301'), 'Nivel 300');
  assert.equal(zona('Platea 103'), 'Platea');
  assert.equal(zona('Pista General'), 'Pista General');
});
