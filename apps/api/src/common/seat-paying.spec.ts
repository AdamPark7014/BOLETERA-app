import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminController } from '../modules/admin/admin.controller';
import { RolesGuard } from '../modules/auth/roles.guard';
import { LayoutManagementController } from '../modules/layout-management/layout-management.controller';
import { LayoutManagementService } from '../modules/layout-management/layout-management.service';
import {
  esRechazoConfirmado,
  marcaSinRespuesta,
  puedeReclamarse,
  puedeSoltarEste,
  puedeSoltarse,
} from './seat-paying';

/** El criterio único de «está pagando». La carrera soltar contra pagar se prueba en `seat-paying.db.spec.ts`. */
const intento = (status: string, metadata?: unknown) => ({ status: status as never, metadata });

describe('seat-paying · soltar', () => {
  it('solo el rechazo definitivo del proveedor es rechazo confirmado', () => {
    expect(esRechazoConfirmado('DECLINED')).toBe(true);
    for (const code of [
      'AWAITING_CONFIRMATION',
      'CANCELLED',
      'EXPIRED',
      'PROVIDER_ERROR',
      '',
      null,
    ]) {
      expect(esRechazoConfirmado(code)).toBe(false);
    }
  });

  it('la captura sin confirmar queda marcada sin perder lo que el intento ya traía', () => {
    expect(marcaSinRespuesta({ holdIds: ['h1'] }, 'AWAITING_CONFIRMATION')).toEqual({
      metadata: { holdIds: ['h1'], captureUnconfirmed: 'AWAITING_CONFIRMATION' },
    });
    expect(marcaSinRespuesta(null, undefined)).toEqual({
      metadata: { captureUnconfirmed: 'UNKNOWN' },
    });
    expect(marcaSinRespuesta({ holdIds: ['h1'] }, 'DECLINED')).toEqual({});
  });

  it('PENDING siempre está pagando, aunque sus intentos digan otra cosa', () => {
    expect(puedeSoltarse({ status: 'PENDING' }, [intento('FAILED')])).toBe(false);
  });

  it('FAILED se suelta solo si TODOS sus intentos quedaron rechazados en firme', () => {
    const orden = { status: 'FAILED' as const };
    expect(puedeSoltarse(orden, [intento('FAILED'), intento('FAILED')])).toBe(true);
    for (const abierto of [
      intento('PENDING'),
      intento('CANCELLED'),
      intento('COMPLETED'),
      intento('FAILED', { captureUnconfirmed: 'AWAITING_CONFIRMATION' }),
    ]) {
      expect(puedeSoltarse(orden, [intento('FAILED'), abierto])).toBe(false);
    }
    expect(puedeSoltarse(orden, [])).toBe(false);
  });

  it('con el dinero ya recibido no queda nada por cobrar; cancelada, solo sin ventas abiertas', () => {
    for (const status of ['REFUNDED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']) {
      expect(puedeSoltarse({ status: status as never }, [intento('COMPLETED')])).toBe(true);
    }
    const cancelada = { status: 'CANCELLED' as const };
    expect(puedeSoltarse(cancelada, [])).toBe(true);
    // Cobrada sin boletos y ya devuelta: cancelada con su cobro asentado, no queda nada en camino.
    expect(puedeSoltarse({ ...cancelada, paymentId: 'p1' }, [intento('CANCELLED')])).toBe(true);
    expect(puedeSoltarse(cancelada, [intento('FAILED')])).toBe(true);
    // Reemplazada por otro método: su enlace de CentumPay sigue vivo 24 h.
    expect(puedeSoltarse(cancelada, [intento('PENDING')])).toBe(false);
    expect(puedeSoltarse({ status: 'COMPLETED' }, [intento('COMPLETED')])).toBe(false);
  });

  it('solo administración suelta lo ajeno; una caja, lo suyo', () => {
    const deOtra = { cashierId: 'caja-2' };
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER']) {
      expect(puedeSoltarEste({ role, userId: 'u' }, deOtra)).toBe(true);
    }
    for (const role of ['TAQUILLA', 'TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'PROMOTER']) {
      expect(puedeSoltarEste({ role, userId: 'caja-1' }, deOtra)).toBe(false);
      expect(puedeSoltarEste({ role, userId: 'caja-1' }, { cashierId: null })).toBe(false);
      expect(puedeSoltarEste({ role, userId: 'caja-2' }, deOtra)).toBe(true);
    }
    expect(puedeSoltarEste({ role: 'TAQUILLA' }, { cashierId: null })).toBe(false);
  });
});

describe('seat-paying · reclamar al comprar', () => {
  const ana = { userId: 'u-ana', buyerEmail: 'ana@x.mx', cashierId: null };
  const anterior = { ...ana, status: 'FAILED' as const };
  const otra = { userId: 'u-beto', buyerEmail: 'beto@x.mx', cashierId: null, tieneLaSesion: false };

  it('el mismo comprador retoma su orden rechazada: por cuenta, correo, sesión o caja', () => {
    const abiertas = [intento('PENDING')];
    expect(puedeReclamarse(anterior, abiertas, { ...otra, userId: 'u-ana' })).toBe(true);
    expect(puedeReclamarse(anterior, abiertas, { ...otra, buyerEmail: ' ANA@x.mx ' })).toBe(true);
    expect(puedeReclamarse(anterior, abiertas, { ...otra, tieneLaSesion: true })).toBe(true);
    expect(
      puedeReclamarse({ ...anterior, cashierId: 'c1' }, abiertas, { ...otra, cashierId: 'c1' })
    ).toBe(true);
    expect(puedeReclamarse(anterior, abiertas, otra)).toBe(false);
  });

  it('con la captura sin respuesta no se cede ni al mismo comprador', () => {
    const incierta = [intento('FAILED', { captureUnconfirmed: 'AWAITING_CONFIRMATION' })];
    expect(puedeReclamarse(anterior, incierta, { ...ana, tieneLaSesion: true })).toBe(false);
  });

  it('PENDING nunca se cede aquí; cancelada o vencida, a quien sea', () => {
    expect(
      puedeReclamarse({ ...anterior, status: 'PENDING' }, [], { ...ana, tieneLaSesion: true })
    ).toBe(false);
    expect(puedeReclamarse({ ...anterior, status: 'CANCELLED' }, [], otra)).toBe(true);
  });
});

describe('Apartados · puertas de la API', () => {
  const entra = (cls: { prototype: object }, ruta: string, role: string) => {
    const handler = (cls.prototype as Record<string, unknown>)[ruta];
    expect(typeof handler).toBe('function');
    return new RolesGuard(new Reflector()).canActivate({
      getHandler: () => handler,
      getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
    } as unknown as ExecutionContext);
  };

  it('el promotor no llega a cancelar órdenes ni a apartar, soltar, bloquear o desbloquear', () => {
    expect(entra(AdminController, 'cancelOrder', 'PROMOTER')).toBe(false);
    for (const ruta of ['holdSeats', 'releaseSeats', 'blockSeats', 'unblockSeats']) {
      expect(entra(LayoutManagementController, ruta, 'PROMOTER')).toBe(false);
      expect(entra(LayoutManagementController, ruta, 'TAQUILLA')).toBe(false);
      expect(entra(LayoutManagementController, ruta, 'ADMIN')).toBe(true);
    }
  });

  it('cortesía, prensa y producción no se apartan con vencimiento, se escriban como se escriban', async () => {
    const service = new LayoutManagementService({} as never, {} as never, {} as never, {} as never);
    for (const category of ['cortesia', 'Cortesía', ' prensa ', 'PRODUCCIÓN']) {
      await expect(
        service.holdSeats(
          'l',
          'ev',
          ['s'],
          { userId: 'u', organizationId: 'o', role: 'ADMIN' },
          { reason: 'motivo de prueba', category: category as never }
        )
      ).rejects.toMatchObject({ status: 400 });
    }
  });
});
