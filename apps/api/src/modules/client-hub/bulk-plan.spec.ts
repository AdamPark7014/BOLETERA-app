import { normalizePlan, planByRules, slug } from './bulk-plan';
import { routeByKeywords, stepsFor, titleFrom } from './protocols';

describe('bulk-plan · planByRules', () => {
  it('«12 sucursales … cada una con taquilla y dos de puerta» da 48 cuentas', () => {
    const plan = planByRules(
      '12 sucursales de Farmacias Sol en Puebla, cada una con taquilla y dos de puerta',
      'Cliente'
    );
    expect(plan).toHaveLength(12 * 4);
    expect(plan.filter((p) => p.type === 'SUCURSAL')).toHaveLength(12);
    expect(plan.filter((p) => p.type === 'TAQUILLA')).toHaveLength(12);
    expect(plan.filter((p) => p.type === 'PUERTA')).toHaveLength(24);
    expect(plan[0]).toMatchObject({
      label: 'Farmacias Sol Puebla 01',
      branch: 'Farmacias Sol Puebla 01',
      kind: 'PUNTO',
      role: 'TAQUILLA_SUPERVISOR',
      username: 'farmacias-sol-puebla-01',
    });
    expect(plan[2]).toMatchObject({ label: 'Farmacias Sol Puebla 01 · Puerta 1', role: 'SCANNER' });
    expect(new Set(plan.map((p) => p.username)).size).toBe(plan.length);
  });

  it('números en palabra y sin marca usa el nombre del cliente', () => {
    const plan = planByRules('tres taquillas', 'Arena Norte');
    expect(plan.map((p) => p.label)).toEqual([
      'Arena Norte 01',
      'Arena Norte 02',
      'Arena Norte 03',
    ]);
    expect(plan.every((p) => p.type === 'TAQUILLA' && p.role === 'TAQUILLA')).toBe(true);
  });

  it('una lista por renglones, con staff de correo propio como persona', () => {
    const plan = planByRules(
      '- Centro - taquilla\n- Coordinador de staff coordinacion@sol.mx staff\n- Sucursal Norte\n- Andén 2: punto de venta',
      'X'
    );
    expect(plan).toHaveLength(4);
    expect(plan[0]).toMatchObject({ type: 'TAQUILLA', kind: 'PUNTO' });
    expect(plan[1]).toMatchObject({ type: 'STAFF', kind: 'PERSONA', email: 'coordinacion@sol.mx' });
    expect(plan[2]).toMatchObject({ type: 'SUCURSAL', branch: 'Sucursal Norte' });
    expect(plan[3]).toMatchObject({ type: 'PUNTO_DE_VENTA', role: 'TAQUILLA' });
  });

  it('nunca pasa del máximo', () => {
    expect(planByRules('500 sucursales cada una con taquilla', 'X').length).toBeLessThanOrEqual(
      200
    );
  });

  it('texto vacío', () => {
    expect(planByRules('   ', 'X')).toEqual([]);
  });
});

describe('bulk-plan · normalizePlan', () => {
  it('corrige tipo, rol y clase, descarta basura y repite usuarios únicos', () => {
    const plan = normalizePlan([
      { label: 'Centro', type: 'PUERTA', role: 'SUPER_ADMIN', kind: 'PERSONA' },
      { label: 'Centro', type: 'NADA' },
      { label: 'x' },
      null,
      { label: 'Admin Sol', type: 'ADMIN_CLIENTE', email: 'Admin@Sol.mx' },
      { label: 'Correo malo', type: 'STAFF', email: 'no es correo' },
    ]);
    expect(plan).toHaveLength(4);
    expect(plan[0]).toMatchObject({ role: 'SCANNER', kind: 'PUNTO', username: 'centro' });
    expect(plan[1]).toMatchObject({ type: 'SUCURSAL', username: 'centro-2' });
    expect(plan[2]).toMatchObject({ kind: 'PERSONA', role: 'PROMOTER', email: 'admin@sol.mx' });
    expect(plan[3]).toMatchObject({ kind: 'PUNTO', email: null });
  });

  it('nunca da un rol de personal de Black Ticket', () => {
    const plan = normalizePlan(
      ['SUPER_ADMIN', 'ADMIN', 'SUCURSAL'].map((type) => ({
        label: `Cuenta ${type}`,
        type,
        role: 'ADMIN',
      }))
    );
    for (const p of plan)
      expect(['TAQUILLA', 'TAQUILLA_SUPERVISOR', 'SCANNER', 'PROMOTER']).toContain(p.role);
  });

  it('slug', () => {
    expect(slug('Ñuñoa · Taquilla 1')).toBe('nunoa-taquilla-1');
  });
});

describe('protocols · routeByKeywords', () => {
  it('boleto que no pasa en puerta: urgente con su protocolo', () => {
    const r = routeByKeywords('El QR de un boleto no pasa en la puerta 3, dice ya usado');
    expect(r).toMatchObject({
      topic: 'INCIDENCIA',
      priority: 'URGENTE',
      protocolKey: 'boleto-no-pasa',
    });
  });

  it('corte que no cuadra', () => {
    expect(routeByKeywords('El corte de caja no cuadra, faltan 200 de efectivo').protocolKey).toBe(
      'corte-no-cuadra'
    );
  });

  it('liquidación, con acentos', () => {
    expect(routeByKeywords('¿Cuándo sale la liquidación del evento?')).toMatchObject({
      topic: 'PAGOS',
      protocolKey: 'liquidacion',
    });
  });

  it('contraseña olvidada', () => {
    expect(routeByKeywords('Olvidé la contraseña de la sucursal centro').protocolKey).toBe(
      'acceso-bloqueado'
    );
  });

  it('sin coincidencia: pregunta normal; avance: baja', () => {
    expect(routeByKeywords('Hola, una duda sobre el evento')).toMatchObject({
      topic: 'PREGUNTA',
      priority: 'NORMAL',
      protocolKey: null,
    });
    expect(routeByKeywords('Avance: ya quedó instalada la señalización')).toMatchObject({
      topic: 'AVANCE',
      priority: 'BAJA',
    });
  });

  it('título corto desde la primera frase', () => {
    expect(titleFrom('No abre la taquilla. Llevamos 20 minutos.')).toBe('No abre la taquilla.');
    expect(titleFrom('a'.repeat(200))).toHaveLength(78);
  });

  it('pasos de un protocolo empiezan sin marcar', () => {
    expect(stepsFor('reembolso').every((s) => !s.done)).toBe(true);
    expect(stepsFor('nada')).toEqual([]);
  });
});
