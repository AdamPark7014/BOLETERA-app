import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ageError,
  formularioTrasGuardar,
  parametroDeSeccion,
  seccionDeParametro,
  seccionesModificadas,
  validarSeccion,
  type FormState,
} from './editar-logica.ts';

const BASE: FormState = {
  title: 'Gira Estelar',
  description: 'Una noche',
  imageUrl: '',
  category: 'MUSIC',
  rating: '',
  venueId: 'v1',
  startDate: '2027-03-01T20:00',
  doorsAt: '',
  salesStartAt: '',
  salesEndAt: '',
  totalCapacity: '500',
  allowResale: true,
  transferAllowed: true,
  refundable: true,
  resaleMaxPercent: '',
  resaleDeadline: '',
  refundDeadline: '',
  transferDeadline: '',
  minAge: '',
  ticketFromAge: '',
  refundTerms: '',
  capacityExplanation: '',
};

/** Convertidor de prueba: «2027-03-01T20:00» → fecha, lo demás no es fecha. */
const aInstante = (campo: string) => {
  const fecha = new Date(`${campo}:00Z`);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
};

test('sin tocar nada no hay cambios sin guardar', () => {
  assert.deepEqual(seccionesModificadas({ ...BASE }, BASE), []);
});

test('cada campo marca solo la pestaña que lo guarda', () => {
  assert.deepEqual(seccionesModificadas({ ...BASE, title: 'Otro' }, BASE), ['basics']);
  assert.deepEqual(seccionesModificadas({ ...BASE, doorsAt: '2027-03-01T19:00' }, BASE), [
    'schedule',
  ]);
  assert.deepEqual(seccionesModificadas({ ...BASE, refundable: false }, BASE), ['policies']);
  assert.deepEqual(seccionesModificadas({ ...BASE, title: 'Otro', minAge: '18' }, BASE), [
    'basics',
    'policies',
  ]);
});

test('volver al valor original quita la marca', () => {
  const editado = { ...BASE, title: 'Otro' };
  assert.equal(seccionesModificadas(editado, BASE).length, 1);
  assert.equal(seccionesModificadas({ ...editado, title: BASE.title }, BASE).length, 0);
});

test('guardar una pestaña conserva lo tecleado y sin guardar en las otras', () => {
  const actual = { ...BASE, title: 'Título nuevo', minAge: '16' };
  // El servidor devuelve el evento ya con el título guardado.
  const servidor = { ...BASE, title: 'Título nuevo' };
  const resultado = formularioTrasGuardar(servidor, actual, BASE, 'basics');
  assert.equal(resultado.title, 'Título nuevo');
  assert.equal(resultado.minAge, '16', 'las políticas sin guardar no se pierden');
});

test('lo de la pestaña guardada toma lo que dice el servidor', () => {
  const actual = { ...BASE, title: '  Título nuevo  ' };
  const servidor = { ...BASE, title: 'Título nuevo' };
  assert.equal(formularioTrasGuardar(servidor, actual, BASE, 'basics').title, 'Título nuevo');
});

test('sin conservar, todo viene del servidor', () => {
  const actual = { ...BASE, minAge: '16' };
  assert.equal(formularioTrasGuardar({ ...BASE }, actual, BASE, 'basics', false).minAge, '');
});

test('datos: título corto, recinto, cupo, imagen y explicación del cupo', () => {
  const errores = validarSeccion(
    'basics',
    {
      ...BASE,
      title: 'ab',
      venueId: '',
      totalCapacity: '0',
      imageUrl: 'foto.png',
      capacityExplanation: 'corta',
    },
    aInstante
  );
  assert.deepEqual(Object.keys(errores).sort(), [
    'capacityExplanation',
    'imageUrl',
    'title',
    'totalCapacity',
    'venueId',
  ]);
  assert.deepEqual(validarSeccion('basics', BASE, aInstante), {});
  assert.deepEqual(validarSeccion('basics', { ...BASE, imageUrl: '/media/a.png' }, aInstante), {});
});

test('la explicación del cupo ya no bloquea guardar las políticas', () => {
  const errores = validarSeccion('policies', { ...BASE, capacityExplanation: 'corta' }, aInstante);
  assert.equal(errores.capacityExplanation, undefined);
});

test('horarios: inicio obligatorio y la venta cierra entre su apertura y el inicio', () => {
  assert.equal(
    validarSeccion('schedule', { ...BASE, startDate: '' }, aInstante).startDate,
    'Indica fecha y hora de inicio.'
  );
  const cierraAntes = validarSeccion(
    'schedule',
    { ...BASE, salesStartAt: '2027-02-01T10:00', salesEndAt: '2027-02-01T09:00' },
    aInstante
  );
  assert.equal(cierraAntes.salesEndAt, 'La venta no puede cerrar antes de abrir.');
  const cierraDespues = validarSeccion(
    'schedule',
    { ...BASE, salesEndAt: '2027-03-02T10:00' },
    aInstante
  );
  assert.equal(cierraDespues.salesEndAt, 'La venta no puede cerrar después del inicio.');
  assert.deepEqual(
    validarSeccion(
      'schedule',
      { ...BASE, salesStartAt: '2027-02-01T10:00', salesEndAt: '2027-02-28T10:00' },
      aInstante
    ),
    {}
  );
});

test('políticas: tope de reventa y edades', () => {
  const errores = validarSeccion(
    'policies',
    { ...BASE, resaleMaxPercent: '9', minAge: '120', ticketFromAge: '-1', refundTerms: 'no' },
    aInstante
  );
  assert.deepEqual(Object.keys(errores).sort(), [
    'minAge',
    'refundTerms',
    'resaleMaxPercent',
    'ticketFromAge',
  ]);
  assert.deepEqual(
    validarSeccion(
      'policies',
      { ...BASE, resaleMaxPercent: '1.2', minAge: '18', ticketFromAge: '0' },
      aInstante
    ),
    {}
  );
  assert.equal(ageError(''), undefined);
  assert.equal(ageError('99'), undefined);
  assert.notEqual(ageError('2.5'), undefined);
});

test('las direcciones ?seccion= abren su pestaña y se pueden volver a escribir', () => {
  assert.equal(seccionDeParametro('horarios'), 'schedule');
  assert.equal(seccionDeParametro('publicar'), 'publish');
  assert.equal(seccionDeParametro('nada'), 'basics');
  assert.equal(seccionDeParametro(null), 'basics');
  for (const seccion of [
    'basics',
    'schedule',
    'policies',
    'artists',
    'buyers',
    'publish',
  ] as const) {
    assert.equal(seccionDeParametro(parametroDeSeccion(seccion)), seccion);
  }
});
