import { suggestTemplateFromPrompt } from '@boletera/venue-engine';
import { sanitizeBrief, shrinkPlanImage, VenueAiInterpreter } from './venue-ai';

describe('sanitizeBrief', () => {
  it('acota aforo y zonas y limpia nombres', () => {
    expect(
      sanitizeBrief({
        template: 'theater',
        capacity: 999999,
        sectionCount: 80,
        sectionNames: ['  VIP ', '', 5, 'Balcón'],
      })
    ).toEqual({
      template: 'theater',
      capacity: 60000,
      sectionCount: 24,
      sectionNames: ['VIP', 'Balcón'],
    });
  });

  it('rechaza un tipo de recinto inventado', () => {
    expect(sanitizeBrief({ template: 'castillo', capacity: 300 })).toBeNull();
    expect(sanitizeBrief('texto')).toBeNull();
  });
});

describe('intérprete local de «Describe la sala»', () => {
  it('lee aforo con separador de miles y número de zonas', () => {
    expect(suggestTemplateFromPrompt('Arena de 18,000 asientos con 12 secciones')).toEqual({
      template: 'arena',
      capacity: 18000,
      sectionCount: 12,
    });
  });

  it('reconoce teatro y aforo escrito como capacidad', () => {
    const r = suggestTemplateFromPrompt('Teatro con capacidad de 850');
    expect(r.template).toBe('theater');
    expect(r.capacity).toBe(850);
  });
});

describe('VenueAiInterpreter', () => {
  it('sin llave de la puerta no llama a nadie y deja el intérprete local', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    await expect(new VenueAiInterpreter().interpret('Arena 400 asientos')).resolves.toBeNull();
    if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev;
  });
});

describe('shrinkPlanImage', () => {
  it('reduce un plano enorme a 1,568 px de lado largo y deja pasar un PDF', async () => {
    const sharp = (await import('sharp')).default;
    const big = await sharp({
      create: { width: 4000, height: 2500, channels: 3, background: { r: 240, g: 240, b: 240 } },
    })
      .png()
      .toBuffer();
    const out = await shrinkPlanImage({ mediaType: 'image/png', data: big.toString('base64') });
    const meta = await sharp(Buffer.from(out.data, 'base64')).metadata();
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1568);
    expect(out.mediaType).toBe('image/png');
    const pdf = { mediaType: 'application/pdf' as const, data: 'JVBERi0x' };
    expect(await shrinkPlanImage(pdf)).toBe(pdf);
  });
});
