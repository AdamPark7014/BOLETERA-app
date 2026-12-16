/**
 * Iconos de la taquilla (16-12-2026, Adam: «no tiene ni iconos de colores ni nada… muy formal, como Apple»).
 *
 * Un solo trazo de 1.75 px, esquinas redondas, 24×24. `IconTile` los pone sobre un cuadro con el color de su
 * significado (efectivo verde, terminal azul, cortesía dorado, puerta turquesa…), como los ajustes de iOS pero
 * en oscuro: tinte al 14 %, borde al 26 % y el trazo en el color pleno. El color siempre dice algo; nunca adorna.
 */
import type { CSSProperties } from 'react';
import styles from './Glyph.module.scss';

export type GlyphName =
  | 'cash'
  | 'card'
  | 'mixed'
  | 'gift'
  | 'ticket'
  | 'calendar'
  | 'pin'
  | 'search'
  | 'handoff'
  | 'door'
  | 'register'
  | 'settings'
  | 'scan'
  | 'check'
  | 'x'
  | 'clock'
  | 'cloud'
  | 'printer'
  | 'user'
  | 'seat'
  | 'chart'
  | 'arrowOut'
  | 'sparkle';

export type Tone = 'gold' | 'green' | 'blue' | 'violet' | 'amber' | 'red' | 'teal' | 'slate';

const PATHS: Record<GlyphName, string> = {
  cash: 'M3 7h18v10H3zM7 7v10M17 7v10M12 10a2 2 0 100 4 2 2 0 000-4z',
  card: 'M3 6h18a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V7a1 1 0 011-1zM2 10h20M6 15h4',
  mixed: 'M4 8h11M4 8l3-3M4 8l3 3M20 16H9M20 16l-3-3M20 16l-3 3',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zM12 7c1.5-3 5-3 5-1s-3 1-5 1z',
  ticket:
    'M4 7a1 1 0 011-1h14a1 1 0 011 1v3a2 2 0 000 4v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3a2 2 0 000-4zM14 6v12',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  pin: 'M12 21s-6-5.5-6-11a6 6 0 1112 0c0 5.5-6 11-6 11zM12 8a2 2 0 100 4 2 2 0 000-4z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  handoff: 'M4 12h10M10 8l4 4-4 4M14 5h4a2 2 0 012 2v10a2 2 0 01-2 2h-4',
  door: 'M6 3h10v18H6zM16 5l3 1v13l-3 1M12 12h.01',
  register: 'M5 10h14l1 10H4zM8 10V6h8v4M9 14h6M8 3h8',
  settings:
    'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 00-2.1-1.2L14 3h-4l-.5 2.6a7 7 0 00-2.1 1.2l-2.3-.9-2 3.4 2 1.5A7 7 0 005 12a7 7 0 00.1 1.2l-2 1.5 2 3.4 2.3-.9a7 7 0 002.1 1.2L10 21h4l.5-2.6a7 7 0 002.1-1.2l2.3.9 2-3.4-2-1.5A7 7 0 0019 12z',
  scan: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M7 12h10',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  cloud: 'M7 18h10a4 4 0 00.5-8A6 6 0 006 9.5 4.3 4.3 0 007 18zM12 11v5M9.5 13.5L12 11l2.5 2.5',
  printer: 'M7 8V3h10v5M6 17H4v-7h16v7h-2M7 14h10v7H7z',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21a8 8 0 0116 0',
  seat: 'M6 10V5a2 2 0 012-2h8a2 2 0 012 2v5M4 10h16v5H4zM6 15v5M18 15v5',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
  arrowOut: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
  sparkle:
    'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
};

export function Glyph({
  name,
  size = 22,
  className,
}: {
  name: GlyphName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={[styles.glyph, className].filter(Boolean).join(' ')}
      width={size}
      height={size}
      viewBox="0 0 24 24"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconTile({
  name,
  tone,
  size = 'md',
  className,
}: {
  name: GlyphName;
  tone: Tone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const px = size === 'sm' ? 18 : size === 'lg' ? 28 : 22;
  return (
    <span
      className={[styles.tile, styles[size], className].filter(Boolean).join(' ')}
      style={{ '--tone': `var(--tone-${tone})` } as CSSProperties}
      aria-hidden="true"
    >
      <Glyph name={name} size={px} />
    </span>
  );
}
