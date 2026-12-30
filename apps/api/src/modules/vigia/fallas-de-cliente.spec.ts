import { anotarFalla, limpiarFalla, rutaComoPatron } from './fallas-de-cliente';
import { RegistroDeErrores } from './registro-de-errores';
import { avisoDeFallasDePantalla } from './reglas-de-aviso';
import { VigiaController } from './vigia.controller';
import { VigiaService } from './vigia.service';

describe('fallas que avisan las pantallas', () => {
  it('la ruta queda como patrón: sin parámetros, ids ni claves de evento', () => {
    expect(rutaComoPatron('/events/prueba-interna-674359c76c?ref=abc#pago')).toBe('/events/:id');
    expect(rutaComoPatron('/cuenta/ordenes/clx9f0a1b0000abcd/boletos')).toBe(
      '/cuenta/ordenes/:id/boletos'
    );
    expect(rutaComoPatron('/checkout')).toBe('/checkout');
    expect(rutaComoPatron('/')).toBe('/');
    expect(rutaComoPatron('https://otro.test/x')).toBe('ruta desconocida');
    expect(rutaComoPatron(undefined)).toBe('ruta desconocida');
  });

  it('descarta lo que no viene de un origen conocido', () => {
    expect(limpiarFalla({ origen: 'otro', tipo: 'error' })).toBeNull();
    expect(limpiarFalla(null)).toBeNull();
    expect(limpiarFalla('texto')).toBeNull();
    expect(limpiarFalla([{ origen: 'tienda' }])).toBeNull();
  });

  it('cada campo se recorta a una forma conocida; lo demás se tira', () => {
    const falla = limpiarFalla({
      origen: 'tienda',
      tipo: 'inventado',
      nombre: 'correo persona@ejemplo.test',
      archivo: 'https://tienda.test/_next/chunks/pago.js?token=secreto',
      linea: '120',
      ruta: '/checkout?correo=persona@ejemplo.test',
      version: '<script>',
      mensaje: 'la tarjeta de prueba fue rechazada',
      usuario: 'persona@ejemplo.test',
    });
    expect(falla).toEqual({
      origen: 'tienda',
      tipo: 'error',
      nombre: 'Error',
      lugar: 'pago.js:120',
      ruta: '/checkout',
      version: null,
    });
  });

  it('un archivo con signos raros o una línea imposible no pasan', () => {
    const falla = limpiarFalla({
      origen: 'app-ios',
      tipo: 'cierre',
      nombre: 'Swift.DecodingError',
      archivo: 'a b<c>.swift',
      linea: -4,
      ruta: '/boletos',
      version: '1.4.2+31',
    });
    expect(falla).toMatchObject({
      tipo: 'cierre',
      nombre: 'Swift.DecodingError',
      lugar: 'sin archivo',
      version: '1.4.2+31',
    });
  });

  it('se agrupan por origen, lugar y ruta, sin rastro de datos de la persona', () => {
    const registro = new RegistroDeErrores();
    const cuerpo = {
      origen: 'taquilla',
      tipo: 'pantalla',
      nombre: 'TypeError',
      archivo: 'venta.js',
      linea: 7,
      ruta: '/venta/clx9f0a1b0000abcd',
      mensaje: 'persona@ejemplo.test',
    };
    expect(anotarFalla(registro, cuerpo, 1_000)).toBe(true);
    expect(anotarFalla(registro, cuerpo, 2_000)).toBe(true);
    expect(anotarFalla(registro, { origen: 'nadie' }, 3_000)).toBe(false);

    const lista = registro.lista();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({
      nombre: 'TypeError (pantalla)',
      lugar: 'venta.js:7',
      ruta: 'taquilla /venta/:id',
      veces: 2,
    });
    expect(JSON.stringify(lista)).not.toContain('persona@ejemplo.test');
    expect(registro.recientes(10_000, 3_000)).toBe(2);
  });

  it('la puerta contesta sin contenido también con basura', () => {
    const puerta = new VigiaController();
    expect(puerta.falla({ origen: 'nadie' })).toBeUndefined();
    expect(puerta.falla(undefined as never)).toBeUndefined();
  });

  it('avisa solo desde 20 fallas en la ventana', () => {
    expect(avisoDeFallasDePantalla(19, [])).toBeNull();
    const aviso = avisoDeFallasDePantalla(20, []);
    expect(aviso?.titulo).toContain('20 fallas en las pantallas');
    expect(aviso?.clave).toBe('fallas-de-pantalla');
  });

  it('el vigía cuenta las pantallas aparte de los errores del servidor', async () => {
    const redis = { acquireLock: jest.fn().mockResolvedValue('ACQUIRED') };
    const mail = { isConfigured: jest.fn().mockReturnValue(true), send: jest.fn() };
    const vigia = new VigiaService(redis as never, mail as never);
    const servidor = new RegistroDeErrores();
    const pantallas = new RegistroDeErrores();
    vigia.usarRegistro(servidor, pantallas);

    for (let i = 0; i < 19; i += 1) anotarFalla(pantallas, { origen: 'tienda', ruta: '/' }, 1_000);
    expect(await vigia.revisar([], 2_000)).toMatchObject({ avisos: 0 });

    anotarFalla(pantallas, { origen: 'panel', ruta: '/eventos' }, 1_500);
    expect(await vigia.revisar([], 2_000)).toMatchObject({ avisos: 1 });
    expect(redis.acquireLock).toHaveBeenCalledWith('vigia:aviso:fallas-de-pantalla', '1', 3600);
    expect(servidor.lista()).toHaveLength(0);
  });
});
