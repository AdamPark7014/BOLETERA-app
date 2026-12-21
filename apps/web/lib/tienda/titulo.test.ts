import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partirTitulo } from './titulo.ts';

test('dos palabras: la primera chica, la segunda grande', () => {
  assert.deepEqual(partirTitulo('Daniel Boaventura'), {
    primero: 'Daniel',
    grande: 'Boaventura',
    largo: 'normal',
  });
});

test('tres palabras: la última grande', () => {
  const t = partirTitulo('Noche de Jazz');
  assert.equal(t.primero, 'Noche de');
  assert.equal(t.grande, 'Jazz');
});

test('una palabra, o título numérico al final sin par corto: no se parte mal', () => {
  assert.deepEqual(partirTitulo('Coldplay'), { primero: '', grande: 'Coldplay', largo: 'normal' });
  const t = partirTitulo('Gala 2027');
  assert.equal(t.grande, 'Gala 2027');
  assert.equal(t.primero, '');
});

test('título larguísimo no se parte y usa letra menor', () => {
  const largo =
    'Capataz demo con cifras largas y un nombre que no cabe en ninguna portada normal de evento';
  const t = partirTitulo(largo);
  assert.equal(t.primero, '');
  assert.equal(t.grande, largo);
  assert.equal(t.largo, 'enorme');
});

test('espacios de más se limpian', () => {
  assert.equal(partirTitulo('  Daniel   Boaventura ').grande, 'Boaventura');
});
