import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obrasDe } from './creditos-manifiesto.ts';

test('cada obra con autor, licencia y enlaces; lo incompleto o raro no sale', () => {
  const buena = {
    nombre: 'Valentina',
    titulo: 'Smoke',
    autor: 'Ana',
    autorUrl: 'http://ejemplo.com/ana',
    licencia: 'CC BY-SA 4.0',
    licenciaUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    url: 'https://commons.wikimedia.org/wiki/File:Smoke.jpg',
    cambios: 'recortada, rótulos difuminados',
  };
  const r = obrasDe({
    ev001: buena,
    ev002: { ...buena, url: 'javascript:alert(1)' },
    ev003: { ...buena, autor: '' },
    ev004: { ...buena, autorUrl: 'no es un enlace', cambios: undefined, titulo: '' },
  });
  assert.deepEqual(
    r.map((o) => o.clave),
    ['ev001', 'ev004']
  );
  assert.equal(r[0]!.cambios, 'recortada, rótulos difuminados');
  assert.equal(r[1]!.autorUrl, null);
  assert.equal(r[1]!.cambios, 'recortada');
  assert.equal(r[1]!.titulo, 'Foto original');
  assert.deepEqual(obrasDe(undefined), []);
});
