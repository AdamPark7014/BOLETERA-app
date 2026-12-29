import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cambiosDeRol,
  leerPersonas,
  motivoSinCambio,
  ordenarPersonas,
  permisosTexto,
  puedeModificar,
  resumenCambios,
  rolesQueSePuedenDar,
  textoConteo,
  type Persona,
} from './equipo.ts';

const p = (id: string, rol: string, extra: Partial<Persona> = {}): Persona => ({
  id,
  email: `${id}@ejemplo.mx`,
  nombre: 'Ana',
  apellido: 'Paz',
  rol,
  activa: true,
  entro: null,
  ...extra,
});

test('las personas salen sin compradores y una cuenta sin «active» cuenta como activa', () => {
  const lista = leerPersonas([
    { id: '1', email: 'a@x.mx', firstName: 'Ana', lastName: 'Paz', role: 'TAQUILLA' },
    { id: '2', email: 'b@x.mx', firstName: 'Beto', lastName: 'Cruz', role: 'CUSTOMER' },
    {
      id: '3',
      email: 'c@x.mx',
      firstName: 'Cleo',
      lastName: 'Ríos',
      role: 'SCANNER',
      active: false,
    },
    { id: '4', email: null, firstName: 'X', lastName: 'Y', role: 'ADMIN' },
  ]);
  assert.deepEqual(
    lista.map((x) => [x.id, x.activa]),
    [
      ['1', true],
      ['3', false],
    ]
  );
  assert.deepEqual(leerPersonas('nada'), []);
});

test('nadie concede un rol por encima del suyo y solo SUPER_ADMIN concede SUPER_ADMIN', () => {
  const admin = rolesQueSePuedenDar('ADMIN').map((r) => r.value);
  assert.ok(admin.includes('ADMIN'));
  assert.ok(admin.includes('TAQUILLA'));
  assert.ok(!admin.includes('SUPER_ADMIN'));
  assert.ok(admin.includes('FINANCE'));
  assert.ok(!rolesQueSePuedenDar('PROMOTER').some((r) => r.value === 'FINANCE'));
  assert.ok(rolesQueSePuedenDar('SUPER_ADMIN').some((r) => r.value === 'SUPER_ADMIN'));
  assert.ok(!rolesQueSePuedenDar('TAQUILLA').some((r) => r.value === 'ADMIN'));
});

test('quién puede tocar a quién', () => {
  assert.equal(puedeModificar('ADMIN', 'yo', p('yo', 'ADMIN')), false);
  assert.equal(puedeModificar('ADMIN', 'yo', p('otro', 'ADMIN')), false);
  assert.equal(puedeModificar('ADMIN', 'yo', p('otro', 'TAQUILLA')), true);
  assert.equal(puedeModificar('ADMIN', 'yo', p('otro', 'SUPER_ADMIN')), false);
  assert.equal(puedeModificar('SUPER_ADMIN', 'yo', p('otro', 'ADMIN')), true);
  assert.equal(puedeModificar('SUPER_ADMIN', 'yo', p('yo', 'SUPER_ADMIN')), false);
});

test('el candado explica por qué no se cambia el rol', () => {
  assert.match(motivoSinCambio('ADMIN', 'yo', p('yo', 'ADMIN')), /propio rol/);
  assert.match(motivoSinCambio('ADMIN', 'yo', p('otro', 'ADMIN')), /no alcanza/);
  assert.match(
    motivoSinCambio('ADMIN', 'yo', p('otro', 'TAQUILLA', { activa: false })),
    /Reactívala/
  );
});

test('el borrador solo cuenta roles que existen y que cambiaron', () => {
  const gente = [p('1', 'TAQUILLA'), p('2', 'SCANNER'), p('3', 'ADMIN')];
  const cambios = cambiosDeRol(gente, { '1': 'SCANNER', '2': 'SCANNER', '3': 'INVENTADO' });
  assert.deepEqual(
    cambios.map((x) => x.id),
    ['1']
  );
  assert.equal(resumenCambios(cambios, { '1': 'SCANNER' }), 'Ana Paz: Escáner');
});

test('los textos de conteo y de permisos', () => {
  assert.equal(textoConteo(1), '1 persona con acceso al panel');
  assert.equal(textoConteo(6), '6 personas con acceso al panel');
  assert.equal(permisosTexto(0), 'No entra al panel');
  assert.equal(permisosTexto(1), '1 permiso');
  assert.equal(permisosTexto(23), '23 permisos');
});

test('ordena por área y luego por nombre, sin tocar la lista original', () => {
  const lista = [
    p('1', 'SCANNER'),
    p('2', 'TAQUILLA', { nombre: 'Zoe' }),
    p('3', 'ADMIN', { nombre: 'Luz' }),
    p('4', 'TAQUILLA', { nombre: 'Bea' }),
  ];
  assert.deepEqual(
    ordenarPersonas(lista).map((x) => x.id),
    ['3', '4', '2', '1']
  );
  assert.equal(lista[0]?.id, '1');
});
