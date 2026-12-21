import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accionesDelPlano, type EntradaAcciones } from './plano-acciones.ts';

const base: EntradaAcciones = {
  sucio: false,
  guardando: false,
  soloLectura: false,
  puedeEditar: true,
  fechas: 1,
  sinErrores: true,
  fechaElegida: 'ev1',
  publicando: false,
};
const con = (cambios: Partial<EntradaAcciones>) => accionesDelPlano({ ...base, ...cambios });

test('plano limpio y válido: se puede publicar y no hay nada que guardar', () => {
  const r = con({});
  assert.equal(r.guardarDeshabilitado, true);
  assert.equal(r.publicarVisible, true);
  assert.equal(r.publicarDeshabilitado, false);
  assert.equal(r.motivoPublicar, null);
});

test('con cambios sin guardar se guarda y todavía no se publica', () => {
  const r = con({ sucio: true });
  assert.equal(r.guardarDeshabilitado, false);
  assert.equal(r.publicarDeshabilitado, true);
  assert.match(r.motivoPublicar ?? '', /Guarda los cambios/);
});

test('guardar en curso, plano archivado o sin permiso: guardar queda apagado', () => {
  assert.equal(con({ sucio: true, guardando: true }).guardarDeshabilitado, true);
  assert.equal(con({ sucio: true, soloLectura: true }).guardarDeshabilitado, true);
  assert.equal(con({ sucio: true, puedeEditar: false }).guardarDeshabilitado, true);
});

test('un plano con errores no se publica', () => {
  const r = con({ sinErrores: false });
  assert.equal(r.publicarDeshabilitado, true);
  assert.match(r.motivoPublicar ?? '', /errores/);
});

test('sin fechas a las que publicar, el botón no se muestra', () => {
  const r = con({ fechas: 0, fechaElegida: '' });
  assert.equal(r.publicarVisible, false);
  assert.equal(r.publicarDeshabilitado, false);
  assert.equal(r.motivoPublicar, null);
});

test('sin fecha elegida, sin permiso o publicando: no se publica', () => {
  assert.equal(con({ fechaElegida: '' }).publicarDeshabilitado, true);
  assert.equal(con({ puedeEditar: false }).publicarDeshabilitado, true);
  assert.equal(con({ publicando: true }).publicarDeshabilitado, true);
});
