import { accessMetadata, gateSlug, planGates } from './access.gates';

const ZONES = [
  { zone: 'vip', name: 'VIP' },
  { zone: 'general', name: 'General' },
];
const plan = (gates: unknown, extra: object = {}) => planGates({ gates, ...extra }, ZONES);

describe('Puertas de una función: lo que se puede guardar', () => {
  it('guarda la zona como la vende el evento, sin repetidas', () => {
    expect(
      plan([
        { name: '  Puerta   Norte ', allowedZones: ['VIP', 'vip'] },
        { id: 'z2', name: 'Sur', allowedZones: [] },
      ])
    ).toEqual({
      reentryAllowed: false,
      maxReentries: 0,
      gates: [
        { id: null, name: 'Puerta Norte', allowedZones: ['vip'] },
        { id: 'z2', name: 'Sur', allowedZones: [] },
      ],
    });
  });

  it('no deja una zona vendida sin puerta, y dice cuál', () => {
    expect(() => plan([{ name: 'Norte', allowedZones: ['vip'] }])).toThrow(
      'Ninguna puerta recibe a «General»'
    );
    // Sin puertas no hay reglas: todos entran por cualquier lado.
    expect(plan([]).gates).toEqual([]);
  });

  it('rechaza nombres vacíos, repetidos o larguísimos y zonas que no se venden', () => {
    expect(() => plan([{ name: ' ' }])).toThrow('necesita un nombre');
    expect(() => plan([{ name: 'Norte' }, { name: 'NORTE' }])).toThrow('dos puertas');
    expect(() => plan([{ name: 'x'.repeat(41) }])).toThrow('muy largo');
    expect(() => plan([{ name: 'Norte', allowedZones: ['palcos'] }])).toThrow('no vende');
    expect(() => plan([{ name: 'Norte', allowedZones: [{ startsWith: '' }] }])).toThrow('no vende');
    expect(() => plan('x')).toThrow('Falta la lista');
  });

  it('el reingreso pide de 1 a 20 veces', () => {
    expect(plan([], { reentryAllowed: true })).toMatchObject({ maxReentries: 1 });
    expect(plan([], { reentryAllowed: true, maxReentries: 3 })).toMatchObject({ maxReentries: 3 });
    expect(plan([], { reentryAllowed: false, maxReentries: 3 })).toMatchObject({ maxReentries: 0 });
    for (const maxReentries of [0, 21, 'muchas']) {
      expect(() => plan([], { reentryAllowed: true, maxReentries })).toThrow('de 1 a 20');
    }
  });

  it('conserva las reglas por tipo y sección que el panel no edita', () => {
    const meta = accessMetadata(
      {
        reentryAllowed: false,
        maxReentries: 0,
        gates: [{ id: 'z1', name: 'Norte', allowedZones: [] }],
      },
      {
        reentryAllowed: false,
        maxReentries: 0,
        gates: { z1: { label: 'Vieja', allowedSections: ['A'] }, z9: { label: 'Quitada' } },
      }
    );
    expect(meta.gates).toEqual({
      z1: { label: 'Norte', allowedZones: [], allowedSections: ['A'] },
    });
  });

  it('la clave sale del nombre sin acentos', () => {
    expect(gateSlug('Puerta Ñandú 3')).toBe('puerta-nandu-3');
    expect(gateSlug('¡!')).toBe('puerta');
  });
});
