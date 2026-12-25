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

  it('una orden cerrada no emite: sus lugares se pueden soltar', () => {
    for (const status of ['CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']) {
      expect(puedeSoltarse({ status: status as never }, [intento('PENDING')])).toBe(true);
    }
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
