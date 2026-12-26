import { ValidationPipe } from '@nestjs/common';
import { DevolverVentaDto } from './venta-de-caja.dto';

/** El cuerpo de `devolver` tal como lo valida el servidor (misma configuración que `main.ts`). */
const validar = (cuerpo: Record<string, unknown>) =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  }).transform(cuerpo, { type: 'body', metatype: DevolverVentaDto });

describe('el cuerpo de devolver', () => {
  it('acepta devolucionId y delCajon', async () => {
    await expect(
      validar({ terminalId: 't', devolucionId: 'd1', delCajon: false, monto: 10 })
    ).resolves.toMatchObject({ devolucionId: 'd1', delCajon: false, monto: 10 });
  });

  it('acepta el reparto de una mixta y rechaza lo que no es número', async () => {
    await expect(
      validar({ terminalId: 't', cobroEfectivo: 100.5, cobroTarjeta: 200 })
    ).resolves.toMatchObject({ cobroEfectivo: 100.5, cobroTarjeta: 200 });
    await expect(validar({ terminalId: 't', cobroEfectivo: 'cien' })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('delCajon no se convierte: «false» escrito se rechaza', async () => {
    await expect(validar({ terminalId: 't', delCajon: 'false' })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('acepta lo de una devolución anotada sin conexión, sin convertir textos', async () => {
    await expect(
      validar({ terminalId: 't', anotadaSinRed: true, devueltaEnTurno: 's1' })
    ).resolves.toMatchObject({ anotadaSinRed: true, devueltaEnTurno: 's1' });
    await expect(validar({ terminalId: 't', anotadaSinRed: 'false' })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('un campo de más se rechaza', async () => {
    await expect(validar({ terminalId: 't', otro: 1 })).rejects.toMatchObject({ status: 400 });
  });
});
