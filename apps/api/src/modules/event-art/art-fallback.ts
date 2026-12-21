/**
 * Arte de respaldo para lo que no existe en internet (un evento de barrio, una obra sin fotos): fondo oscuro
 * con el color de la categoría, aros finos y el ícono de la categoría en dorado champaña. Sale ya "nítido"
 * (se dibuja a 2400 px) y pasa por el mismo recorte que cualquier foto.
 */
import { iconForCategory, iconMarkup } from './art-icons';
import type { ArtAnalysis, ArtFocal, ArtIcon } from './art-types';
import { BRAND_CHAMPAGNE, normalizeSource, type SourceImage } from './image-io';

const HUE: Record<string, [string, string]> = {
  MUSIC: ['#1b1440', '#0a0a18'],
  FESTIVAL: ['#2a1238', '#0d0914'],
  SPORTS: ['#0f2e2a', '#06100f'],
  THEATER: ['#35121c', '#10070a'],
  COMEDY: ['#33220f', '#120c06'],
  STANDUP: ['#33220f', '#120c06'],
  FAMILY: ['#12304a', '#070f18'],
  CONFERENCE: ['#142238', '#070b12'],
  WORKSHOP: ['#142238', '#070b12'],
  CINEMA: ['#241b3a', '#0a0812'],
};

export async function fallbackArt(
  category: string | null | undefined,
  hint?: ArtIcon
): Promise<{ source: SourceImage; analysis: ArtAnalysis; focal: ArtFocal }> {
  const sharp = (await import('sharp')).default;
  const [light, dark] = HUE[category ?? ''] ?? ['#17171f', '#08080b'];
  const icon = hint ?? iconForCategory(category);
  const S = 2400;
  const cx = S / 2;
  const cy = Math.round(S * 0.42);
  const rings = [0.2, 0.3, 0.41, 0.54]
    .map(
      (r, i) =>
        `<circle cx="${cx}" cy="${cy}" r="${Math.round(S * r)}" fill="none" stroke="${BRAND_CHAMPAGNE}" stroke-opacity="${(0.22 - i * 0.045).toFixed(3)}" stroke-width="3"/>`
    )
    .join('');
  const scale = (S * 0.2) / 24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
    <defs>
      <radialGradient id="g" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
      <radialGradient id="h" cx="50%" cy="42%" r="32%"><stop offset="0" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0.2"/><stop offset="1" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${S}" height="${S}" fill="url(#g)"/><rect width="${S}" height="${S}" fill="url(#h)"/>
    ${rings}
    <g transform="translate(${cx - 12 * scale} ${cy - 12 * scale}) scale(${scale})" fill="none" stroke="${BRAND_CHAMPAGNE}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round">${iconMarkup(icon)}</g>
  </svg>`;
  const jpeg = await sharp(Buffer.from(svg))
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const source = await normalizeSource(jpeg, { minSide: 300 });
  const box = { x: 0.3, y: 0.22, w: 0.4, h: 0.4 };
  return {
    source,
    analysis: {
      subject: 'otro',
      people: 0,
      hasText: false,
      textBox: null,
      freeZone: 'bottom',
      icon,
      eventKind: 'sin imagen',
      usable: true,
      by: 'reglas',
    },
    // Sin cara: el punto focal es el ícono, y la caja del sujeto lo abarca para que ningún recorte lo corte.
    focal: { x: 0.5, y: 0.42, face: null, subject: box, by: 'atencion' },
  };
}
