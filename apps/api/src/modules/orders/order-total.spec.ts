import { ValidationPipe } from '@nestjs/common';
import { CreateOrderDto } from './orders.dto';
import { ORDER_TOTAL_CHANGED, orderTotalChanged, totalExceedsExpected } from './order-total';

/** El total que aprobó el comprador y lo que cobra la orden (21-12-2026). */
describe('order-total', () => {
  it.each([
    [117.4, 117.4, false],
    [117.4, 117.39999999, false], // ruido de coma flotante: no cuenta
    [117.4, 117.39, true], // un centavo de más ya es cobrar más de lo aprobado
    [117.4, 100, true],
    [117.4, 117.3, true],
    [100, 117.4, false], // paga menos de lo aprobado: no pide confirmación
    [117.4, undefined, false], // cliente viejo, sin el campo: todo igual que antes
    [117.4, null, false],
  ])('orden %p con aprobado %p -> excede %p', (total, expected, exceeds) => {
    expect(totalExceedsExpected(total as number, expected as number | undefined)).toBe(exceeds);
  });

  it('409 con código estable, el total que vio y el nuevo', () => {
    const e = orderTotalChanged(500, 540, 'MXN');
    expect(e.getStatus()).toBe(409);
    expect(e.getResponse()).toEqual({
      statusCode: 409,
      code: ORDER_TOTAL_CHANGED,
      message: expect.stringMatching(/^El total cambió de \$500\.00 a \$540\.00\./),
      expectedTotal: 500,
      total: 540,
      currency: 'MXN',
    });
  });
});

/** Con `forbidNonWhitelisted` un campo que el DTO no declara da 400: el cliente solo puede mandarlo si el DTO lo acepta. */
describe('CreateOrderDto · expectedTotal', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const base = {
    eventId: 'e1',
    holdIds: ['h1'],
    buyerName: 'Ana Pérez',
    buyerEmail: 'ana@x.mx',
  };
  const run = (extra: Record<string, unknown>) =>
    pipe.transform({ ...base, ...extra }, { type: 'body', metatype: CreateOrderDto });

  it('lo acepta como número o como texto numérico', async () => {
    await expect(run({ expectedTotal: 234.8 })).resolves.toMatchObject({ expectedTotal: 234.8 });
    await expect(run({ expectedTotal: '234.80' })).resolves.toMatchObject({
      expectedTotal: 234.8,
    });
  });

  it('es opcional', async () => {
    await expect(run({})).resolves.not.toHaveProperty('expectedTotal', expect.anything());
  });

  it.each([[-1], ['abc']])('rechaza %p', async (bad) => {
    await expect(run({ expectedTotal: bad })).rejects.toMatchObject({ status: 400 });
  });
});
