import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchoLineaEm, anchoTituloEm, partirTitulo } from './titulo.ts';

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

test('el ancho en em coincide con lo medido en el navegador (SINFÓNICA = 6.35 em)', () => {
  assert.ok(Math.abs(anchoLineaEm('Sinfónica') - 6.35) < 0.03);
  // Las letras anchas pesan más que las angostas: GENERAL no cabe donde cabe un nombre con íes.
  assert.ok(anchoLineaEm('General') > anchoLineaEm('Illinois') + 0.5);
});

test('un nombre largo de varias palabras se mide en dos renglones', () => {
  const uno = anchoLineaEm('Ángeles Azules');
  const dos = anchoTituloEm('Ángeles Azules');
  assert.ok(dos < uno);
  assert.ok(dos >= anchoLineaEm('Ángeles'));
  // Corto o de una palabra: tal cual.
  assert.equal(anchoTituloEm('Jazz'), anchoLineaEm('Jazz'));
});

test('el «·» viaja con la palabra anterior: ni el título partido ni la portada empiezan renglón con él', () => {
  const corto = partirTitulo('Daniel · Jazz');
  assert.equal(corto.primero, 'Daniel\u00A0·');
  assert.equal(corto.grande, 'Jazz');
  const largo = partirTitulo('Daniel Boaventura · En Casa Tour (función de prueba)');
  assert.equal(largo.grande, 'Daniel Boaventura\u00A0· En Casa Tour (función de prueba)');
  // El espacio que no se corta mide lo mismo que uno normal.
  assert.equal(anchoLineaEm('a\u00A0b'), anchoLineaEm('a b'));
});
