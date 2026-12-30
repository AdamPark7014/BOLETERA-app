const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  archivoDe,
  lugarDeLaPila,
  fallaDe,
  enviarFalla,
  vigilarFallas,
} = require('../dist/registro-fallas.js');

function ventanaFalsa(pathname) {
  const oyentes = new Map();
  return {
    location: { pathname },
    addEventListener: (tipo, fn) => oyentes.set(tipo, fn),
    removeEventListener: (tipo) => oyentes.delete(tipo),
    lanzar: (tipo, evento) => oyentes.get(tipo)?.(evento),
    oyentes,
  };
}

describe('registro-fallas: lo que sale de la pantalla', () => {
  it('del archivo solo queda el nombre, sin dominio ni parámetros', () => {
    assert.equal(
      archivoDe('https://tienda.test/_next/static/chunks/abc.js?token=secreto#x'),
      'abc.js'
    );
    assert.equal(archivoDe(''), undefined);
    assert.equal(archivoDe(42), undefined);
  });

  it('saca archivo y línea de la pila', () => {
    const pila = 'TypeError: x\n    at pagar (https://tienda.test/_next/chunks/pago.js:120:7)';
    assert.deepEqual(lugarDeLaPila(pila), { archivo: 'pago.js', linea: 120 });
    assert.deepEqual(lugarDeLaPila(undefined), {});
  });

  it('la falla nunca lleva el mensaje del error', () => {
    const error = new TypeError('la tarjeta de persona@ejemplo.test fue rechazada');
    const falla = fallaDe('tienda', 'pantalla', error, { ruta: '/checkout' });
    assert.equal(falla.nombre, 'TypeError');
    assert.equal(falla.ruta, '/checkout');
    assert.ok(!JSON.stringify(falla).includes('persona@ejemplo.test'));
  });

  it('una causa que no es un error no rompe', () => {
    assert.deepEqual(fallaDe('panel', 'promesa', 'texto con persona@ejemplo.test'), {
      origen: 'panel',
      tipo: 'promesa',
      nombre: undefined,
      archivo: undefined,
      linea: undefined,
      ruta: undefined,
      version: undefined,
    });
  });

  it('manda al API sin sesión y aguanta que el envío falle', () => {
    const llamadas = [];
    enviarFalla('https://api.test/api/v1/', { origen: 'taquilla', tipo: 'error' }, (url, init) => {
      llamadas.push([url, init]);
      return Promise.reject(new Error('sin red'));
    });
    assert.equal(llamadas[0][0], 'https://api.test/api/v1/vigia/fallas');
    assert.equal(llamadas[0][1].credentials, 'omit');
    assert.doesNotThrow(() =>
      enviarFalla('https://api.test', { origen: 'taquilla', tipo: 'error' }, () => {
        throw new Error('sin fetch');
      })
    );
  });

  it('escucha errores y promesas, con tope de 5 por página, y deja de escuchar', () => {
    const ventana = ventanaFalsa('/eventos');
    const enviadas = [];
    const dejar = vigilarFallas({
      api: 'https://api.test',
      origen: 'tienda',
      ventana,
      enviar: (_url, init) => {
        enviadas.push(JSON.parse(init.body));
        return Promise.resolve();
      },
    });
    ventana.lanzar('error', {
      error: new RangeError('x'),
      filename: 'https://tienda.test/a/mapa.js?v=1',
      lineno: 9,
    });
    for (let i = 0; i < 10; i += 1)
      ventana.lanzar('unhandledrejection', { reason: new Error('y') });
    assert.equal(enviadas.length, 5);
    assert.deepEqual(
      { ...enviadas[0] },
      {
        origen: 'tienda',
        tipo: 'error',
        nombre: 'RangeError',
        archivo: 'mapa.js',
        linea: 9,
        ruta: '/eventos',
      }
    );
    assert.equal(enviadas[1].tipo, 'promesa');
    dejar();
    assert.equal(ventana.oyentes.size, 0);
  });
});
