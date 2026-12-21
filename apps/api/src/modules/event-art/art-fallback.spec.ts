import sharp from 'sharp';
import { fallbackArt, genreOf, seeded } from './art-fallback';
import { computePalette } from './image-io';

/** Miniatura en gris de 48 px: sirve para comparar dos imágenes sin cargar los 2400 px. */
async function thumb(buffer: Buffer) {
  return sharp(buffer).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer();
}

function meanDiff(a: Buffer, b: Buffer) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

describe('arte de respaldo (evento sin foto)', () => {
  jest.setTimeout(120000);

  it('el género sale del título o de la categoría', () => {
    expect(genreOf('MUSIC', 'Noche de Salsa en el Patio')).toBe('latino');
    expect(genreOf('MUSIC', 'Rock en tu Idioma')).toBe('rock');
    expect(genreOf('MUSIC', 'Jazz en la Terraza')).toBe('jazz');
    expect(genreOf('MUSIC', 'DJ Night')).toBe('electronica');
    expect(genreOf('MUSIC', 'Gran baile con banda sinaloense')).toBe('regional');
    expect(genreOf('MUSIC', 'Concierto sin más datos')).toBe('musica');
    expect(genreOf('THEATER', 'Mamma Mia!')).toBe('teatro');
    expect(genreOf('STANDUP', 'Noche de risas')).toBe('comedia');
    expect(genreOf('SPORTS', 'Salsa Cup')).toBe('deporte');
    expect(genreOf(null, '')).toBe('otro');
  });

  it('la semilla es determinista', () => {
    const a = seeded('x');
    const b = seeded('x');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('dos eventos del mismo género salen distintos, y el mismo evento sale igual', async () => {
    const one = await fallbackArt('MUSIC', {
      text: 'Noche de Salsa en el Patio',
      seed: 'evento-1',
    });
    const again = await fallbackArt('MUSIC', {
      text: 'Noche de Salsa en el Patio',
      seed: 'evento-1',
    });
    const other = await fallbackArt('MUSIC', {
      text: 'Salsa Sabrosa en el Zócalo',
      seed: 'evento-2',
    });
    const [a, a2, b] = await Promise.all([
      thumb(one.source.buffer),
      thumb(again.source.buffer),
      thumb(other.source.buffer),
    ]);
    expect(meanDiff(a, a2)).toBe(0);
    expect(meanDiff(a, b)).toBeGreaterThan(6);
  });

  it('el color cambia con el género y la imagen no trae letras ni personas', async () => {
    const hueOf = async (category: string, text: string) => {
      const fb = await fallbackArt(category, { text, seed: 'h' });
      return { hue: (await computePalette(fb.source.buffer)).hue, fb };
    };
    const latino = await hueOf('MUSIC', 'Salsa');
    const deporte = await hueOf('SPORTS', 'Torneo');
    const gap = Math.abs(latino.hue - deporte.hue);
    expect(Math.min(gap, 360 - gap)).toBeGreaterThan(60);
    for (const { fb } of [latino, deporte]) {
      expect(fb.analysis.hasText).toBe(false);
      expect(fb.analysis.people).toBe(0);
      expect(fb.focal.face).toBeNull();
      expect(fb.source.width).toBe(2400);
      expect(fb.source.height).toBe(1800);
    }
  });
});
