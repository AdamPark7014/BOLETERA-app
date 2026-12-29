import { AllExceptionsFilter } from '../../common/http-exception.filter';
import { RegistroDeErrores, lugarDe, registroDeErrores } from './registro-de-errores';
import { avisoDeConciliacion, avisoDeErrores, type ChequeoResumido } from './reglas-de-aviso';
import { VigiaService } from './vigia.service';

const ok: ChequeoResumido = {
  id: 'orphan_tickets',
  label: 'Boletos sin orden',
  status: 'ok',
  count: 0,
};
const grave: ChequeoResumido = {
  id: 'closed_order_with_money',
  label: 'Orden cerrada con dinero',
  status: 'error',
  count: 2,
};

function servicio(opts: { lock?: 'ACQUIRED' | 'TAKEN' | 'UNAVAILABLE'; correo?: boolean } = {}) {
  const redis = { acquireLock: jest.fn().mockResolvedValue(opts.lock ?? 'ACQUIRED') };
  const mail = {
    isConfigured: jest.fn().mockReturnValue(opts.correo ?? true),
    send: jest.fn().mockResolvedValue(undefined),
  };
  const vigia = new VigiaService(redis as never, mail as never);
  const registro = new RegistroDeErrores();
  vigia.usarRegistro(registro);
  return { vigia, redis, mail, registro };
}

describe('RegistroDeErrores', () => {
  it('agrupa el mismo error por tipo, lugar y ruta, y no guarda el mensaje', () => {
    const registro = new RegistroDeErrores();
    const error = new TypeError('correo secreto@ejemplo.test no válido');
    registro.anotar(error, { metodo: 'POST', ruta: '/api/v1/orders/:id/pay' }, 1_000);
    registro.anotar(error, { metodo: 'POST', ruta: '/api/v1/orders/:id/pay' }, 2_000);

    const lista = registro.lista();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({
      nombre: 'TypeError',
      ruta: 'POST /api/v1/orders/:id/pay',
      veces: 2,
    });
    expect(JSON.stringify(lista)).not.toContain('secreto');
  });

  it('cuenta solo los errores dentro de la ventana', () => {
    const registro = new RegistroDeErrores();
    registro.anotar(new Error('a'), {}, 0);
    registro.anotar(new Error('b'), {}, 9 * 60_000);
    expect(registro.recientes(10 * 60_000, 10 * 60_000)).toBe(2);
    expect(registro.recientes(10 * 60_000, 11 * 60_000)).toBe(1);
  });

  it('no crece sin tope: olvida la huella más vieja', () => {
    const registro = new RegistroDeErrores();
    for (let i = 0; i < 250; i += 1) registro.anotar(new Error('x'), { ruta: `/r/${i}` }, i);
    const lista = registro.lista(1_000);
    expect(lista).toHaveLength(200);
    expect(lista.some((e) => e.ruta.endsWith('/r/0'))).toBe(false);
  });

  it('el lugar es un archivo propio, sin la carpeta de la máquina', () => {
    const lugar = lugarDe(new Error('x'));
    expect(lugar).toMatch(/^src\/modules\/vigia\/vigia\.spec\.ts/);
  });

  it('aguanta algo que no es un Error', () => {
    const registro = new RegistroDeErrores();
    registro.anotar('texto suelto');
    expect(registro.lista()[0]).toMatchObject({ nombre: 'string', lugar: 'sin pila' });
  });
});

describe('reglas de aviso', () => {
  it('sin chequeos en error no hay aviso', () => {
    expect(avisoDeConciliacion([ok, { ...grave, status: 'warn' }])).toBeNull();
    expect(avisoDeConciliacion([{ ...grave, count: 0 }])).toBeNull();
  });

  it('el aviso de conciliación dice qué falló y cuántas veces, y su clave cambia con el conteo', () => {
    const aviso = avisoDeConciliacion([ok, grave]);
    expect(aviso?.lineas[0]).toBe('Orden cerrada con dinero: 2');
    expect(aviso?.clave).toBe('conciliacion:closed_order_with_money=2');
    expect(avisoDeConciliacion([{ ...grave, count: 3 }])?.clave).not.toBe(aviso?.clave);
  });

  it('los errores avisan solo desde el umbral', () => {
    expect(avisoDeErrores(4, [])).toBeNull();
    expect(avisoDeErrores(5, [])?.titulo).toContain('5 errores');
  });
});

describe('VigiaService', () => {
  const antes = { ...process.env };
  afterEach(() => {
    process.env = { ...antes };
  });

  it('apagado por omisión: detecta el aviso pero no manda correo', async () => {
    delete process.env.OPS_ALERTS_ENABLED;
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail } = servicio();
    expect(await vigia.revisar([grave])).toEqual({ avisos: 1, repetidos: 0, enviados: 0 });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('encendido sin destinatario tampoco manda', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    delete process.env.OPS_ALERT_EMAIL;
    const { vigia, mail } = servicio();
    await vigia.revisar([grave]);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('encendido manda un correo sin HTML ajeno', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail } = servicio();
    const resultado = await vigia.revisar([{ ...grave, label: '<b>Orden</b>' }]);
    expect(resultado.enviados).toBe(1);
    const enviado = mail.send.mock.calls[0][0];
    expect(enviado.to).toBe('operacion@ejemplo.test');
    expect(enviado.html).toContain('&lt;b&gt;Orden&lt;/b&gt;');
  });

  it('el mismo aviso no se repite mientras dura su silencio', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail } = servicio({ lock: 'TAKEN' });
    expect(await vigia.revisar([grave])).toEqual({ avisos: 1, repetidos: 1, enviados: 0 });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('sin Redis calla con su propia memoria', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail } = servicio({ lock: 'UNAVAILABLE' });
    await vigia.revisar([grave], 0);
    await vigia.revisar([grave], 60_000);
    expect(mail.send).toHaveBeenCalledTimes(1);
    await vigia.revisar([grave], 7 * 60 * 60 * 1000);
    expect(mail.send).toHaveBeenCalledTimes(2);
  });

  it('avisa de errores seguidos del servidor', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail, registro } = servicio();
    for (let i = 0; i < 5; i += 1) registro.anotar(new Error('x'), { ruta: '/r' }, 1_000);
    await vigia.revisar([ok], 2_000);
    expect(mail.send.mock.calls[0][0].subject).toContain('5 errores');
  });

  it('si el correo falla no lanza', async () => {
    process.env.OPS_ALERTS_ENABLED = 'true';
    process.env.OPS_ALERT_EMAIL = 'operacion@ejemplo.test';
    const { vigia, mail } = servicio();
    mail.send.mockRejectedValue(new Error('sin red'));
    await expect(vigia.revisar([grave])).resolves.toMatchObject({ enviados: 0 });
  });
});

describe('filtro global', () => {
  function host(request?: unknown) {
    const res = { status: () => res, setHeader: () => res, json: () => res };
    return {
      switchToHttp: () => ({ getResponse: () => res, getRequest: () => request }),
    } as never;
  }

  beforeEach(() => registroDeErrores.vaciar());

  it('anota el 500 con el patrón de la ruta y no la URL', () => {
    new AllExceptionsFilter().catch(
      new Error('boom'),
      host({
        method: 'GET',
        url: '/api/v1/orders/abc?token=xyz',
        route: { path: '/api/v1/orders/:id' },
      })
    );
    const [visto] = registroDeErrores.lista();
    expect(visto?.ruta).toBe('GET /api/v1/orders/:id');
    expect(JSON.stringify(visto)).not.toContain('xyz');
  });

  it('un error esperado (HttpException) no se anota', () => {
    const { ConflictException } = jest.requireActual('@nestjs/common');
    new AllExceptionsFilter().catch(new ConflictException('ya'), host({ method: 'POST' }));
    expect(registroDeErrores.lista()).toHaveLength(0);
  });
});
