import { revisarPrimeraVenta } from './primera-venta';

const AHORA = new Date('2026-12-29T19:00:00Z');
const latido = (minutos: number, enabled = true) => ({
  enabled,
  intervalSeconds: 30,
  lastOkAt: new Date(AHORA.getTime() - minutos * 60_000),
  lastError: null,
});
const LISTO = {
  CENTUMPAY_API_KEY: 'k',
  CENTUMPAY_API_SECRET: 's',
  CENTUMPAY_API_TOTP: 't',
  CENTUMPAY_API_HASH: 'h',
  CENTUMPAY_LIVE: '1',
  WEB_URL: 'https://tienda.example.test',
  BREVO_API_KEY: 'b',
  NODE_ENV: 'production',
  OPS_ALERTS_ENABLED: 'true',
  OPS_ALERT_EMAIL: 'avisos@example.test',
} as NodeJS.ProcessEnv;

const estado = (r: ReturnType<typeof revisarPrimeraVenta>, id: string) =>
  r.puntos.find((p) => p.id === id)?.estado;

describe('revisarPrimeraVenta', () => {
  it('con todo en su lugar dice listo y la devolución queda como aviso', () => {
    const r = revisarPrimeraVenta(LISTO, latido(1), AHORA);
    expect(r.listo).toBe(true);
    expect(r.puntos.filter((p) => p.estado === 'falta')).toEqual([]);
    expect(estado(r, 'devoluciones')).toBe('aviso');
  });

  it('con el cobro real apagado no está listo', () => {
    const r = revisarPrimeraVenta({ ...LISTO, CENTUMPAY_LIVE: '0' }, latido(1), AHORA);
    expect(r.listo).toBe(false);
    expect(estado(r, 'pasarela-cobro-real')).toBe('falta');
  });

  it('el modo pruebas no cuenta como cobro real aunque LIVE esté en 1', () => {
    const r = revisarPrimeraVenta({ ...LISTO, CENTUMPAY_TEST_MODE: '1' }, latido(1), AHORA);
    expect(estado(r, 'pasarela-cobro-real')).toBe('falta');
  });

  it('cuenta las llaves que faltan sin enseñar ninguna', () => {
    const r = revisarPrimeraVenta(
      { ...LISTO, CENTUMPAY_API_TOTP: ' ', CENTUMPAY_API_HASH: undefined },
      latido(1),
      AHORA
    );
    const punto = r.puntos.find((p) => p.id === 'pasarela-llaves');
    expect(punto?.estado).toBe('falta');
    expect(punto?.detalle).toContain('2 de 4');
    expect(JSON.stringify(r)).not.toContain('"k"');
  });

  it('la conciliación atrasada, apagada o sin correr cuenta como falta', () => {
    expect(estado(revisarPrimeraVenta(LISTO, latido(11), AHORA), 'conciliacion')).toBe('falta');
    expect(estado(revisarPrimeraVenta(LISTO, latido(1, false), AHORA), 'conciliacion')).toBe(
      'falta'
    );
    expect(estado(revisarPrimeraVenta(LISTO, null, AHORA), 'conciliacion')).toBe('falta');
    expect(
      estado(revisarPrimeraVenta(LISTO, { ...latido(1), lastOkAt: null }, AHORA), 'conciliacion')
    ).toBe('falta');
  });

  it('una dirección local o sin https no sirve', () => {
    expect(
      estado(
        revisarPrimeraVenta({ ...LISTO, WEB_URL: 'http://localhost:3000' }, latido(1), AHORA),
        'direccion-publica'
      )
    ).toBe('falta');
  });

  it('sin correo falta; sin avisos de fallas solo avisa', () => {
    const r = revisarPrimeraVenta(
      { ...LISTO, BREVO_API_KEY: '', OPS_ALERTS_ENABLED: 'false' },
      latido(1),
      AHORA
    );
    expect(estado(r, 'correo')).toBe('falta');
    expect(estado(r, 'avisos-de-fallas')).toBe('aviso');
  });
});
