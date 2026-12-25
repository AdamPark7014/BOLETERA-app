import type { CSSProperties, SVGAttributes } from 'react';
import { GLYPH_FILL, GLYPH_REGULAR, MODULES, type ModuleDef } from './glyphs.generated';

export type V4GlyphName = keyof typeof GLYPH_REGULAR | (string & {});

export interface V4IconProps extends Omit<SVGAttributes<SVGSVGElement>, 'name' | 'fill'> {
  /** Nombre del glifo Phosphor («magnifying-glass», «bell», «caret-down»…). */
  name: V4GlyphName;
  size?: number;
  /** `regular` para interfaz; `fill` para el relleno (barra activa, glifos de módulo). */
  weight?: 'regular' | 'fill';
}

/** Glifo de interfaz del sistema v4 (Phosphor 2.1.1, MIT). Decorativo salvo que se pase `aria-label`. */
export function V4Icon({ name, size = 20, weight = 'regular', style, ...rest }: V4IconProps) {
  const d =
    weight === 'fill'
      ? (GLYPH_FILL[name] ?? GLYPH_REGULAR[name])
      : (GLYPH_REGULAR[name] ?? GLYPH_FILL[name]);
  if (!d) return null;
  const labelled = Boolean(rest['aria-label']);
  return (
    <svg
      viewBox="0 0 256 256"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? 'img' : undefined}
      focusable="false"
      style={{ flex: 'none', ...style }}
      {...rest}
    >
      <path d={d} />
    </svg>
  );
}

/** Mezcla un color `#RRGGBB` con blanco (el degradado vertical del tile). */
function lighten(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const MODULE_BY_ID = new Map<string, ModuleDef>(MODULES.map((m) => [m.id, m]));

export type ModuleIconId =
  | 'inicio'
  | 'eventos'
  | 'recintos'
  | 'ordenes'
  | 'liquidaciones'
  | 'cupones'
  | 'equipo'
  | 'reportes'
  | 'calendario'
  | 'compradores'
  | 'reembolsos'
  | 'crear'
  | 'vender'
  | 'entregar'
  | 'corte'
  | 'efectivo'
  | 'tarjeta'
  | 'spei'
  | 'mixto'
  | 'cortesia'
  | 'escanear'
  | 'envivo'
  | 'buscar'
  | 'mas'
  | 'a_reembolsos'
  | 'a_sinboletos'
  | 'a_atorados'
  | 'a_contracargos'
  | (string & {});

/** Casas que el catálogo de módulos no trae: se arman con el mismo tile. */
const EXTRA: Record<string, { glyph: string; color: string; ink?: boolean; name: string }> = {
  inicio: { glyph: 'house', color: '#17140F', ink: true, name: 'Inicio' },
  descuento: { glyph: 'seal-percent', color: '#5FA31B', name: 'Descuento' },
  ajustes: { glyph: 'gear', color: '#5B687A', name: 'Ajustes' },
};

export interface ModuleIconProps {
  id: ModuleIconId;
  /** Lado del tile en px. El radio es el 24 % del lado y el glifo el 60 %. */
  size?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

/**
 * Tile de módulo del sistema v4: cuadrado redondeado de color pleno con degradado vertical de 10 % de blanco,
 * filo interior de 1 px y glifo Phosphor `fill` al 60 % del lado. Un color y un glifo por módulo, el mismo en
 * app, web y admin. Los módulos «firma» (Inicio, Boletos, Crear, Vender) son negro cálido con glifo champaña.
 */
export function ModuleIcon({ id, size = 28, className, style, title }: ModuleIconProps) {
  const found = MODULE_BY_ID.get(id);
  const def = found
    ? { glyph: found.glyph, color: found.color, ink: found.ink, name: found.name }
    : EXTRA[id];
  if (!def) return null;
  const path = GLYPH_FILL[def.glyph] ?? GLYPH_REGULAR[def.glyph];
  if (!path) return null;
  const glyphColor = def.ink ? '#D0B896' : '#FFFFFF';
  const top = def.ink ? '#26221B' : lighten(def.color, 0.1);
  const bottom = def.ink ? '#0E0C09' : def.color;
  const rim = def.ink ? 'rgba(208,184,150,.45)' : 'rgba(255,255,255,.14)';
  const grad = `v4g-${id}`;
  return (
    <svg
      className={className}
      style={{ flex: 'none', display: 'block', ...style }}
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="31" fill={`url(#${grad})`} />
      <rect x=".5" y=".5" width="127" height="127" rx="30.5" fill="none" stroke={rim} />
      <g transform="translate(25.5 25.5) scale(0.30078125)" fill={glyphColor}>
        <path d={path} />
      </g>
    </svg>
  );
}
