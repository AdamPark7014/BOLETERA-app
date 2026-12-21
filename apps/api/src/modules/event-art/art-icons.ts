/**
 * Íconos de categoría del arte: trazos simples sobre una cuadrícula de 24, del mismo estilo de línea que el
 * resto de la plataforma. Sirven de respaldo cuando un evento no tiene imagen en ninguna parte y para que las
 * apps pinten el mismo ícono que el análisis eligió (`artwork.analysis.icon`).
 */
import type { ArtIcon } from './art-types';

const PATHS: Record<ArtIcon, string> = {
  mic: '<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21.5M8.5 21.5h7"/>',
  music:
    '<path d="M9 18.2V5.3l11-2v12.9"/><circle cx="6" cy="18.2" r="3"/><circle cx="17" cy="16.2" r="3"/>',
  guitar:
    '<path d="M20.5 3.5l-7 7"/><path d="M17.6 2.6l3.8 3.8"/><path d="M11.2 9.2c-1.6-.6-3.4-.1-4.4 1.3-.6.9-1.4 1.4-2.4 1.6-1.9.5-2.7 2.7-1.7 4.4.9 1.5 2.2 3 3.7 3.9 1.7 1 3.9.2 4.4-1.7.2-1 .7-1.8 1.6-2.4 1.4-1 1.9-2.8 1.3-4.4"/><circle cx="8.6" cy="15.4" r="1.2"/>',
  theater:
    '<path d="M3 4.5h10.5v6.2a5.25 5.25 0 0 1-10.5 0z"/><path d="M5.6 8.2h.01M10.4 8.2h.01M5.8 11.6c1.4 1.1 3.4 1.1 4.8 0"/><path d="M14 9.5h7v5.2a4.6 4.6 0 0 1-7 3.9"/><path d="M17.2 12.6h.01M18.9 14.6c-.7.6-1.6.7-2.4.3"/>',
  laugh:
    '<circle cx="12" cy="12" r="9.5"/><path d="M7.5 13.5c.8 3.4 8.2 3.4 9 0z"/><path d="M8.8 9h.01M15.2 9h.01"/>',
  ball: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.2l4 2.9-1.5 4.7h-5L8 10.1z"/><path d="M12 7.2V2.6M16 10.1l4.6-1.5M14.5 14.8l2.8 3.9M9.5 14.8l-2.8 3.9M8 10.1L3.4 8.6"/>',
  trophy:
    '<path d="M8 21h8M12 16.5V21M7 3.5h10V9a5 5 0 0 1-10 0z"/><path d="M17 5h3.2v1.8A3.2 3.2 0 0 1 17 10M7 5H3.8v1.8A3.2 3.2 0 0 0 7 10"/>',
  star: '<path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"/>',
  family:
    '<circle cx="8" cy="7.5" r="3"/><circle cx="17" cy="9.5" r="2.3"/><path d="M2.5 21v-2.5a5.5 5.5 0 0 1 11 0V21M14.5 21v-1.6a3.6 3.6 0 0 1 7 0V21"/>',
  talk: '<path d="M21 11.5a8.5 8.5 0 0 1-12.2 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5z"/><path d="M8.5 10.5h7M8.5 14h4.5"/>',
  ticket:
    '<path d="M3 7.5h18v3.1a1.9 1.9 0 0 0 0 3.8v3.1H3v-3.1a1.9 1.9 0 0 0 0-3.8z"/><path d="M14.5 7.5v9" stroke-dasharray="1.6 1.8"/>',
};

export function isArtIcon(name: string): name is ArtIcon {
  return name in PATHS;
}

/** Marcado interno del ícono (sin la etiqueta <svg>), en una cuadrícula de 24. */
export function iconMarkup(icon: ArtIcon): string {
  return PATHS[icon] ?? PATHS.ticket;
}

export function iconSvg(
  icon: ArtIcon,
  options: { size?: number; color?: string; stroke?: number } = {}
): string {
  const { size = 24, color = '#ffffff', stroke = 1.6 } = options;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${iconMarkup(icon)}</svg>`;
}

/** Ícono por defecto según la categoría del evento. */
export function iconForCategory(category: string | null | undefined): ArtIcon {
  switch (category) {
    case 'MUSIC':
    case 'FESTIVAL':
      return 'music';
    case 'SPORTS':
      return 'ball';
    case 'THEATER':
      return 'theater';
    case 'COMEDY':
    case 'STANDUP':
      return 'laugh';
    case 'FAMILY':
      return 'family';
    case 'CONFERENCE':
    case 'WORKSHOP':
      return 'talk';
    default:
      return 'ticket';
  }
}
