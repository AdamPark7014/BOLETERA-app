import { buildEventPublishValidation, hasCapacityExplanation } from './event-publish-validation';

function baseInput(over: Partial<Parameters<typeof buildEventPublishValidation>[0]> = {}) {
  return {
    eventId: 'ev1',
    venue: { id: 'v1', name: 'Foro' },
    map: {
      sectionCount: 2,
      seatCount: 100,
      geometryErrors: 0,
      geometryWarnings: 0,
      layoutPublishStatus: 'PUBLISHED',
    },
    pricing: { minPrice: 100, offerCount: 1, pricedOfferCount: 1, unpricedOfferCount: 0 },
    payment: { ready: true, demo: false, missing: [], warnings: [] },
    refund: { refundable: true, hasDocumentedTerms: true },
    images: { hasImage: true, hasBanner: false },
    channels: { configured: true, allocationTotal: 100, enabledCount: 2 },
    inventory: {
      published: false,
      ticketCount: 0,
      layoutSeatCount: 100,
      totalCapacity: 100,
    },
    salesWindow: { hasStart: true, hasEnd: true, valid: true },
    capacityMatch: {
      declared: 100,
      mapSeats: 100,
      matches: true,
      hasExplanation: false,
    },
    ...over,
  };
}

describe('buildEventPublishValidation (micro A)', () => {
  it('marca listo cuando cupo = mapa e imagen y ventana están', () => {
    const result = buildEventPublishValidation(baseInput());
    expect(result.ready).toBe(true);
    expect(result.checks.find((c) => c.id === 'capacity')?.status).toBe('ok');
    expect(result.checks.find((c) => c.id === 'images')?.status).toBe('ok');
    expect(result.checks.find((c) => c.id === 'sales_window')?.status).toBe('ok');
  });

  it('bloquea cupo ≠ mapa con acción sync_capacity', () => {
    const result = buildEventPublishValidation(
      baseInput({
        capacityMatch: {
          declared: 80,
          mapSeats: 100,
          matches: false,
          hasExplanation: false,
        },
        inventory: {
          published: false,
          ticketCount: 0,
          layoutSeatCount: 100,
          totalCapacity: 80,
        },
      })
    );
    expect(result.ready).toBe(false);
    const capacity = result.checks.find((c) => c.id === 'capacity');
    expect(capacity?.status).toBe('blocker');
    expect(capacity?.action?.id).toBe('sync_capacity');
    expect(capacity?.message).toMatch(/80/);
    expect(capacity?.message).toMatch(/100/);
  });

  it('cuenta los lugares de pie: ni el cupo ni el mapa los piden como butacas', () => {
    const mapa = { ...baseInput().map, seatCount: 154, dePie: 40 };
    const listo = buildEventPublishValidation(baseInput({ map: mapa }));
    expect(listo.checks.find((c) => c.id === 'map')?.message).toBe(
      '2 secciones · 154 asientos y 40 lugares de pie.'
    );
    const desfase = buildEventPublishValidation(
      baseInput({
        map: mapa,
        capacityMatch: {
          declared: 154,
          mapSeats: 194,
          dePie: 40,
          matches: false,
          hasExplanation: false,
        },
      })
    ).checks.find((c) => c.id === 'capacity');
    expect(desfase?.message).toContain('los lugares del mapa (194)');
    expect(desfase?.action?.label).toBe('Igualar cupo al mapa (194 lugares)');
  });

  it('un recinto solo de pie se puede publicar; una zona de pie sin cupo no', () => {
    const map = { ...baseInput().map, seatCount: 0, dePie: 300 };
    expect(buildEventPublishValidation(baseInput({ map })).ready).toBe(true);
    const sinCupo = buildEventPublishValidation(baseInput({ map: { ...map, sinCupo: ['Pista'] } }));
    expect(sinCupo.ready).toBe(false);
    expect(sinCupo.checks.find((c) => c.id === 'map')?.message).toBe('Falta el cupo de «Pista».');
  });

  it('con explicación el desfase es aviso, no bloqueo', () => {
    const result = buildEventPublishValidation(
      baseInput({
        capacityMatch: {
          declared: 80,
          mapSeats: 100,
          matches: false,
          hasExplanation: true,
        },
      })
    );
    expect(result.checks.find((c) => c.id === 'capacity')?.status).toBe('warning');
    expect(result.ready).toBe(true);
  });

  it('sin imagen bloquea con acción edit_image', () => {
    const result = buildEventPublishValidation(
      baseInput({ images: { hasImage: false, hasBanner: false } })
    );
    const images = result.checks.find((c) => c.id === 'images');
    expect(images?.status).toBe('blocker');
    expect(images?.action?.id).toBe('edit_image');
    expect(result.ready).toBe(false);
  });

  it('sin ventana de venta bloquea', () => {
    const result = buildEventPublishValidation(
      baseInput({ salesWindow: { hasStart: false, hasEnd: false, valid: true } })
    );
    expect(result.checks.find((c) => c.id === 'sales_window')?.status).toBe('blocker');
  });

  it('los textos para el administrador no traen nombres de campos ni jerga de programador', () => {
    const uno = buildEventPublishValidation(
      baseInput({
        map: {
          sectionCount: 2,
          seatCount: 100,
          geometryErrors: 1,
          geometryWarnings: 0,
          layoutPublishStatus: 'PUBLISHED',
        },
        capacityMatch: { declared: 80, mapSeats: 100, matches: false, hasExplanation: false },
      })
    );
    const mapa = uno.checks.find((c) => c.id === 'map');
    expect(mapa?.status).toBe('blocker');
    expect(mapa?.message).toBe('El mapa tiene 1 problema por corregir.');
    const varios = buildEventPublishValidation(
      baseInput({
        map: {
          sectionCount: 2,
          seatCount: 100,
          geometryErrors: 3,
          geometryWarnings: 0,
          layoutPublishStatus: 'PUBLISHED',
        },
      })
    );
    expect(varios.checks.find((c) => c.id === 'map')?.message).toBe(
      'El mapa tiene 3 problemas por corregir.'
    );
    const avisos = buildEventPublishValidation(
      baseInput({
        map: {
          sectionCount: 2,
          seatCount: 100,
          geometryErrors: 0,
          geometryWarnings: 1,
          layoutPublishStatus: 'PUBLISHED',
        },
      })
    );
    expect(avisos.checks.find((c) => c.id === 'map')?.message).toBe(
      '100 asientos · 1 aviso en el mapa.'
    );

    const textos = [...uno.checks, ...varios.checks, ...avisos.checks].flatMap((c) => [
      c.message,
      c.detail,
      c.action?.label,
      c.action?.detail,
    ]);
    const jerga = /capacityExplanation|totalCapacity|PATCH|error\(es\)|aviso\(s\)|geometr/i;
    for (const texto of textos) {
      if (texto) expect(texto).not.toMatch(jerga);
    }
  });

  it('ningún aviso enseña palabras de programación ni plurales con paréntesis', () => {
    const base = baseInput();
    const pricing = (offerCount: number, unpricedOfferCount: number, minPrice = 350) => ({
      minPrice,
      offerCount,
      pricedOfferCount: offerCount - unpricedOfferCount,
      unpricedOfferCount,
    });
    const casos = [
      base,
      baseInput({ venue: null, map: null }),
      baseInput({ map: { ...base.map!, layoutPublishStatus: 'DRAFT' } }),
      baseInput({ map: { ...base.map!, layoutPublishStatus: 'DRAFT', geometryWarnings: 2 } }),
      baseInput({ pricing: pricing(0, 0, 0) }),
      baseInput({ pricing: pricing(0, 0) }),
      baseInput({ pricing: pricing(2, 1) }),
      baseInput({ pricing: pricing(4, 3) }),
      baseInput({ pricing: pricing(1, 0) }),
      ...[true, false].flatMap((demo) => [
        baseInput({
          payment: { ready: false, demo, missing: ['BANORTE_MERCHANT_ID'], warnings: [] },
        }),
        baseInput({ payment: { ready: true, demo, missing: [], warnings: [] } }),
      ]),
      ...[true, false].flatMap((refundable) =>
        [true, false].map((hasDocumentedTerms) =>
          baseInput({ refund: { refundable, hasDocumentedTerms } })
        )
      ),
      baseInput({ channels: { configured: false, allocationTotal: null, enabledCount: 0 } }),
      baseInput({ channels: { configured: true, allocationTotal: 80, enabledCount: 1 } }),
      baseInput({ inventory: { ...base.inventory, published: true, ticketCount: 0 } }),
      baseInput({ inventory: { ...base.inventory, published: false, layoutSeatCount: 0 } }),
    ].map((i) => buildEventPublishValidation(i).checks);
    const jerga =
      /\((s|es)\)|metadata|MXN|BANORTE_|minPrice|basePrice|layout|venue|gateway|DRAFT|\bAPI\b|oferta/i;
    for (const c of casos.flat())
      for (const texto of [c.message, c.detail, c.action?.label, c.action?.detail])
        if (texto) expect(texto).not.toMatch(jerga);

    const precios = (i: number) => casos[i].find((c) => c.id === 'offers')?.message;
    expect(precios(6)).toBe('Falta el precio de 1 tipo de boleto.');
    expect(precios(7)).toBe('Falta el precio de 3 tipos de boleto.');
    expect(precios(8)).toBe('1 tipo de boleto con precio, desde $350.');
  });

  it('hasCapacityExplanation exige 20 caracteres', () => {
    expect(hasCapacityExplanation(null)).toBe(false);
    expect(hasCapacityExplanation({ capacityExplanation: 'corto' })).toBe(false);
    expect(
      hasCapacityExplanation({
        capacityExplanation: 'Vendemos solo platea; el mapa incluye gradas cerradas.',
      })
    ).toBe(true);
  });
});
