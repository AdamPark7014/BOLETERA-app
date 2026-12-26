import 'reflect-metadata';
import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateOrderDto } from '../orders/orders.dto';
import {
  ENSAYOS_POR_MINUTO,
  LimiteDelEnsayo,
  TaquillaEnsayoController,
} from './taquilla-ensayo.controller';
import { TaquillaPosController } from './taquilla-pos.controller';
import { TaquillaPosService } from './taquilla-pos.service';

describe('POST /taquilla/checkout/ensayo · quién y cuánto', () => {
  it('entran los mismos roles que cobran', () => {
    expect(Reflect.getMetadata(ROLES_KEY, TaquillaEnsayoController)).toEqual(
      Reflect.getMetadata(ROLES_KEY, TaquillaPosController)
    );
  });

  const ctx = (req: object) =>
    ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

  it('el límite es por persona ya verificada: cambiar el encabezado o la IP no lo salta', async () => {
    const contador = new ThrottlerStorageService();
    const limite = new LimiteDelEnsayo(contador);
    const caja = (sub: string, n: number) =>
      ctx({ user: { sub }, ip: `10.0.0.${n % 3}`, headers: { authorization: `bEaReR ${n}` } });
    for (let n = 0; n < ENSAYOS_POR_MINUTO; n++) {
      await expect(limite.canActivate(caja('caja-1', n))).resolves.toBe(true);
    }
    await expect(limite.canActivate(caja('caja-1', 999))).rejects.toMatchObject({ status: 429 });
    // Otra persona, desde la misma red, no paga por la primera.
    await expect(limite.canActivate(caja('caja-2', 0))).resolves.toBe(true);
    contador.onApplicationShutdown();
  });

  it('sin usuario, el límite cae a la IP', async () => {
    const contador = new ThrottlerStorageService();
    const limite = new LimiteDelEnsayo(contador);
    for (let n = 0; n < ENSAYOS_POR_MINUTO; n++) {
      await limite.canActivate(ctx({ ip: '10.0.0.9', headers: { authorization: `x${n}` } }));
    }
    await expect(limite.canActivate(ctx({ ip: '10.0.0.9' }))).rejects.toMatchObject({
      status: 429,
    });
    await expect(limite.canActivate(ctx({ ip: '10.0.0.8' }))).resolves.toBe(true);
    contador.onApplicationShutdown();
  });

  it('sin usuario cuenta la misma IP que el límite global: la del comprador que reenvía la tienda', async () => {
    const secreto = 'secreto-de-prueba-del-ssr';
    const antes = process.env.SSR_FORWARD_SECRET;
    process.env.SSR_FORWARD_SECRET = secreto;
    const contador = new ThrottlerStorageService();
    const limite = new LimiteDelEnsayo(contador);
    const desdeLaTienda = (comprador: string) =>
      ctx({ ip: '10.0.0.1', headers: { 'x-bt-ssr-key': secreto, 'x-bt-client-ip': comprador } });
    try {
      for (let n = 0; n < ENSAYOS_POR_MINUTO; n++) {
        await limite.canActivate(desdeLaTienda('201.0.0.1'));
      }
      await expect(limite.canActivate(desdeLaTienda('201.0.0.1'))).rejects.toMatchObject({
        status: 429,
      });
      await expect(limite.canActivate(desdeLaTienda('201.0.0.2'))).resolves.toBe(true);
    } finally {
      if (antes === undefined) delete process.env.SSR_FORWARD_SECRET;
      else process.env.SSR_FORWARD_SECRET = antes;
      contador.onApplicationShutdown();
    }
  });

  it('la ruta trae su límite por persona, y por IP queda más amplia para las cajas de un recinto', () => {
    const ruta = TaquillaEnsayoController.prototype.ensayo;
    expect(Reflect.getMetadata('__guards__', ruta)).toEqual([LimiteDelEnsayo]);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', ruta)).toBe(600);
    expect(Reflect.getMetadata('THROTTLER:LIMITburst', ruta)).toBe(60);
    expect(Reflect.getMetadata('THROTTLER:TRACKERdefault', ruta)).toBeUndefined();
  });

  it('armada como en el API, la ruta responde y corta al que se pasa', async () => {
    const modulo = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 1000 }])],
      controllers: [TaquillaEnsayoController],
      providers: [
        { provide: TaquillaPosService, useValue: { ensayarCobro: async () => ({ total: 1 }) } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          c.switchToHttp().getRequest().user = {
            sub: 'caja-1',
            role: 'ADMIN',
            organizationId: 'org',
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = modulo.createNestApplication();
    await app.init();
    const enviar = () =>
      request(app.getHttpServer())
        .post('/taquilla/checkout/ensayo')
        .send({
          terminalId: 't',
          sessionId: 's',
          checkoutData: { eventId: 'e', offerId: 'o', paymentMethod: 'CASH' },
        });
    for (let n = 0; n < ENSAYOS_POR_MINUTO; n++) expect((await enviar()).status).toBe(200);
    expect((await enviar()).status).toBe(429);
    await app.close();
  });

  it('un cuerpo mal formado es un 400, no un 500', async () => {
    const ensayarCobro = jest.fn(async () => ({ total: 1 }));
    const controlador = new TaquillaEnsayoController({ ensayarCobro } as never);
    const req = { user: { sub: 'caja-1', role: 'ADMIN', organizationId: 'org' } } as never;
    const venta = { eventId: 'ev', offerId: 'of', paymentMethod: 'CASH', holdIds: ['h'] };
    const bueno = { terminalId: 't', sessionId: 's', checkoutData: venta };
    for (const malo of [
      undefined,
      {},
      { ...bueno, terminalId: undefined },
      { ...bueno, checkoutData: 'x' },
      { ...bueno, checkoutData: [venta] },
      { ...bueno, checkoutData: { ...venta, paymentParts: {} } },
      { ...bueno, checkoutData: { ...venta, paymentParts: [null] } },
      { ...bueno, checkoutData: { ...venta, holdIds: 'h' } },
      { ...bueno, checkoutData: { ...venta, buyerName: 7 } },
      { ...bueno, checkoutData: { ...venta, buyerEmail: ['a@b.test'] } },
      { ...bueno, checkoutData: { ...venta, discountCode: { $ne: null } } },
      { ...bueno, checkoutData: { ...venta, paymentMethod: 'FOO' } },
      { ...bueno, checkoutData: { ...venta, paymentMethod: undefined } },
      { ...bueno, checkoutData: { ...venta, paymentParts: [{ method: 'FOO', amount: 1 }] } },
      { ...bueno, checkoutData: { ...venta, quantity: '2' } },
      { ...bueno, checkoutData: { ...venta, mixed: 'si' } },
      { ...bueno, checkoutData: { ...venta, buyerTypes: [{ buyerTypeId: 'x', quantity: '1' }] } },
    ]) {
      await expect(controlador.ensayo(req, malo as never)).rejects.toMatchObject({
        status: 400,
        response: { code: 'INVALID_BODY' },
      });
    }
    expect(ensayarCobro).not.toHaveBeenCalled();
    await controlador.ensayo(req, bueno as never);
    expect(ensayarCobro).toHaveBeenCalledTimes(1);
  });

  it('la tienda no puede mandar `totalEnsayado`: POST /orders lo rechaza con 400', async () => {
    // Las mismas opciones que main.ts.
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const body = { eventId: 'ev', buyerName: 'Ana', buyerEmail: 'ana@ensayo.test' };
    const validar = (v: object) => pipe.transform(v, { type: 'body', metatype: CreateOrderDto });
    await expect(validar(body)).resolves.toMatchObject(body);
    await expect(validar({ ...body, totalEnsayado: 1 })).rejects.toMatchObject({
      response: {
        statusCode: 400,
        message: expect.arrayContaining(['property totalEnsayado should not exist']),
      },
    });
  });
});
