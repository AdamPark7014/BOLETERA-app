import { suggestTemplateFromPrompt } from '@boletera/venue-engine';
import { pdfAspect, sanitizeBrief, shrinkPlanImage, VenueAiInterpreter } from './venue-ai';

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
  it('reduce un plano enorme, lo centra en un cuadrado de 1,568 px y deja pasar un PDF', async () => {
    const sharp = (await import('sharp')).default;
    const big = await sharp({
      create: { width: 4000, height: 2500, channels: 3, background: { r: 240, g: 240, b: 240 } },
    })
      .png()
      .toBuffer();
    const out = await shrinkPlanImage({ mediaType: 'image/png', data: big.toString('base64') });
    const meta = await sharp(Buffer.from(out.data, 'base64')).metadata();
    expect([meta.width, meta.height]).toEqual([1568, 1568]);
    expect(out.mediaType).toBe('image/png');
    const pdf = { mediaType: 'application/pdf' as const, data: 'JVBERi0x' };
    expect(await shrinkPlanImage(pdf)).toBe(pdf);
  });

  it('saca la proporción de la hoja del PDF, también girada', () => {
    const pdf = (body: string) => ({
      mediaType: 'application/pdf' as const,
      data: Buffer.from(body).toString('base64'),
    });
    expect(pdfAspect(pdf('/MediaBox [0 0 600 300]'))).toBe(2);
    expect(pdfAspect(pdf('/MediaBox[ 0 0 600 300 ] /Rotate 90'))).toBe(0.5);
    expect(pdfAspect(pdf('sin hoja'))).toBe(1);
  });
});
