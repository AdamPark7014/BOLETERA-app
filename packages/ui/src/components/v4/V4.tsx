'use client';

import {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { cx } from '../../lib/cx';
import { V4Icon } from './V4Icon';
import s from './V4.module.scss';

/* ------------------------------------------------------------------ raíz y tema */

export type V4Theme = 'light' | 'dark';

/**
 * Tema del sistema v4. Claro por omisión; el elegido se guarda por `storageKey`. Es independiente del
 * `data-theme` de la página: solo mueve lo que cuelga de `V4Root`.
 */
export function useV4Theme(storageKey = 'bt.v4.theme'): {
  theme: V4Theme;
  setTheme: (next: V4Theme) => void;
  toggle: () => void;
} {
  const [theme, setThemeState] = useState<V4Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      return window.localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const setTheme = useCallback(
    (next: V4Theme) => {
      setThemeState(next);
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        /* sin almacenamiento: el tema vale solo en esta pestaña */
      }
    },
    [storageKey]
  );
  const toggle = useCallback(
    () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    [setTheme, theme]
  );
  return { theme, setTheme, toggle };
}

export interface V4RootProps extends HTMLAttributes<HTMLDivElement> {
  theme: V4Theme;
  /** Matiz del arte del evento (0–359). Si no llega, 38 (champaña). */
  eventHue?: number | null;
}

/** Contenedor con alcance v4: pone `data-v4`, el tema y, si hay evento, su matiz. */
export function V4Root({ theme, eventHue, className, style, children, ...rest }: V4RootProps) {
  const hueStyle =
    typeof eventHue === 'number' && Number.isFinite(eventHue)
      ? ({ '--v4-ev-h': Math.round(eventHue) } as CSSProperties)
      : undefined;
  return (
    <div
      data-v4=""
      data-v4-theme={theme}
      className={cx(s.root, className)}
      style={{ ...hueStyle, ...style }}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Logo de Black Ticket sobre fondo claro u oscuro (texto, no imagen): «Black» caligráfico y «★ TICKET ★». */
export function V4Logo({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cx(s.logo, className)}
      style={{ ['--logo-size' as string]: `${size}px` }}
      role="img"
      aria-label="Black Ticket"
    >
      <span className={s.logoScript} aria-hidden="true">
        Black
      </span>
      <span className={s.logoWord} aria-hidden="true">
        <i>★</i> TICKET <i>★</i>
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ botón */

export type V4ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'soft' | 'danger';
export type V4ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export type V4ButtonProps = {
  variant?: V4ButtonVariant;
  size?: V4ButtonSize;
  /** Cuadrado, sin texto. Exige `aria-label`. */
  iconOnly?: boolean;
  /** Radio de 12 en lugar de píldora (barras de herramientas densas). */
  rect?: boolean;
  block?: boolean;
  /** Etiqueta o componente distinto de `button`, p. ej. el `Link` de Next. */
  as?: ElementType;
} & Omit<HTMLAttributes<HTMLElement>, 'children'> & {
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    href?: string;
    target?: string;
    rel?: string;
    form?: string;
    name?: string;
    value?: string;
    children?: ReactNode;
  };

const VARIANT_CLASS: Record<V4ButtonVariant, string> = {
  primary: s.primary!,
  secondary: s.secondary!,
  ghost: s.ghost!,
  soft: s.soft!,
  danger: s.danger!,
};

/** Clases del botón v4, para quien necesita pintar un enlace o un control propio con el mismo aspecto. */
export function v4ButtonClass(
  options: {
    variant?: V4ButtonVariant;
    size?: V4ButtonSize;
    iconOnly?: boolean;
    rect?: boolean;
    block?: boolean;
  } = {}
): string {
  const { variant = 'secondary', size = 'md', iconOnly, rect, block } = options;
  return cx(
    s.btn,
    VARIANT_CLASS[variant],
    size !== 'md' && s[size],
    iconOnly && s.square,
    rect && s.rect,
    block && s.block
  );
}

export const V4Button = forwardRef<HTMLElement, V4ButtonProps>(function V4Button(
  { variant = 'secondary', size = 'md', iconOnly, rect, block, as, className, type, ...rest },
  ref
) {
  const Tag: ElementType = as ?? 'button';
  const isButton = Tag === 'button';
  return createElement(Tag, {
    ref,
    type: isButton ? (type ?? 'button') : undefined,
    className: cx(v4ButtonClass({ variant, size, iconOnly, rect, block }), className),
    ...rest,
  });
});

/* ------------------------------------------------------------------ etiquetas y estados */

export type V4Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'gold' | 'dark';

const TAG_CLASS: Record<V4Tone, string | undefined> = {
  neutral: undefined,
  ok: s.tagOk,
  warn: s.tagWarn,
  bad: s.tagBad,
  info: s.tagInfo,
  gold: s.tagGold,
  dark: s.tagDark,
};

export function V4Tag({
  tone = 'neutral',
  className,
  children,
  ...rest
}: { tone?: V4Tone } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cx(s.tag, TAG_CLASS[tone], className)} {...rest}>
      {children}
    </span>
  );
}

/** Número corto en una cajita (conteo de pestañas, de pendientes). */
export function V4Count({ children, className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cx(s.count, className)} {...rest}>
      {children}
    </span>
  );
}

const STATUS_CLASS: Record<Exclude<V4Tone, 'gold' | 'info'> | 'muted', string | undefined> = {
  neutral: undefined,
  ok: s.stOk,
  warn: s.stWarn,
  bad: s.stBad,
  dark: undefined,
  muted: s.stMuted,
};

/** Estado con punto y palabra («En venta», «Agotado»): el color nunca va solo. */
export function V4Status({
  tone = 'neutral',
  className,
  children,
  ...rest
}: { tone?: keyof typeof STATUS_CLASS } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cx(s.status, STATUS_CLASS[tone], className)} {...rest}>
      <span className={s.dot} aria-hidden="true" />
      {children}
    </span>
  );
}

/** «En vivo» con punto que late cada 2 s (quieto con movimiento reducido). */
export function V4Live({ on = true, label }: { on?: boolean; label?: string }) {
  return (
    <span className={cx(s.live, !on && s.liveOff)} role="status">
      <span className={s.dot} aria-hidden="true" />
      {label ?? (on ? 'En vivo' : 'Sin conexión')}
    </span>
  );
}

export function V4Kbd({ children }: { children: ReactNode }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}

/* ------------------------------------------------------------------ segmentado */

export interface V4SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; ariaLabel?: string }[];
  onChange: (next: T) => void;
  className?: string;
}

export function V4Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: V4SegmentedProps<T>) {
  return (
    <div className={cx(s.segmented, className)} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={option.ariaLabel}
            className={cx(s.segment, on && s.segmentOn)}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ tarjeta */

export function V4Card({
  className,
  ...rest
}: HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'article' }) {
  return <section className={cx(s.card, className)} {...rest} />;
}

export function V4CardHead({
  title,
  tag,
  action,
  className,
  headingLevel = 2,
  id,
}: {
  title: ReactNode;
  tag?: ReactNode;
  action?: ReactNode;
  className?: string;
  headingLevel?: 2 | 3;
  id?: string;
}) {
  return (
    <header className={cx(s.cardHead, className)}>
      {createElement(headingLevel === 2 ? 'h2' : 'h3', { className: s.cardTitle, id }, title, tag)}
      {action}
    </header>
  );
}

export function V4CardBody({
  flush,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { flush?: boolean }) {
  return <div className={cx(flush ? s.cardFlush : s.cardBody, className)} {...rest} />;
}

/** Enlace de texto con flecha, el «Ver todos» de cada tarjeta. Pasa `as` para usar el `Link` de Next. */
export function V4Link({
  as,
  className,
  children,
  arrow = true,
  ...rest
}: { as?: ElementType; arrow?: boolean; href?: string; type?: 'button' | 'submit' } & Omit<
  HTMLAttributes<HTMLElement>,
  'children'
> & { children?: ReactNode }) {
  const Tag: ElementType = as ?? 'a';
  return createElement(
    Tag,
    { className: cx(s.link, className), ...rest },
    children,
    arrow ? createElement(V4Icon, { name: 'arrow-right', size: 16 }) : null
  );
}

/* ------------------------------------------------------------------ medidores */

export function V4Meter({
  value,
  tone = 'ink',
  thick,
  color,
  label,
  className,
}: {
  /** 0–100 */
  value: number;
  tone?: 'ink' | 'gold';
  thick?: boolean;
  /** Color propio (zona del recinto). */
  color?: string;
  label?: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={cx(s.meter, tone === 'gold' && s.meterGold, thick && s.meterThick, className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      <i style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}

export function V4Avatar({
  initials,
  size = 38,
  src,
  alt = '',
  className,
}: {
  initials?: string;
  size?: number;
  src?: string | null;
  alt?: string;
  className?: string;
}) {
  return (
    <span
      className={cx(s.avatar, className)}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          width={size}
          height={size}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        initials
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ pestañas */

export interface V4TabItem {
  id: string;
  label: string;
  href: string;
  count?: number | null;
}

export function V4Tabs({
  items,
  activeId,
  label,
  renderLink,
  className,
}: {
  items: readonly V4TabItem[];
  activeId: string | null;
  label: string;
  /** Para usar el `Link` de Next: recibe las props ya resueltas. */
  renderLink?: (props: {
    href: string;
    className: string;
    'aria-current'?: 'page';
    children: ReactNode;
  }) => ReactNode;
  className?: string;
}) {
  return (
    <nav className={cx(s.tabs, className)} aria-label={label}>
      {items.map((item) => {
        const on = item.id === activeId;
        const props = {
          href: item.href,
          className: cx(s.tab, on && s.tabOn),
          'aria-current': on ? ('page' as const) : undefined,
          children: (
            <>
              {item.label}
              {item.count != null ? <span className={s.count}>{item.count}</span> : null}
            </>
          ),
        };
        return renderLink ? (
          <span key={item.id} style={{ display: 'contents' }}>
            {renderLink(props)}
          </span>
        ) : (
          <a key={item.id} {...props} />
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ estados vacíos, error y espera */

export function V4State({
  kind = 'empty',
  title,
  children,
  action,
  icon,
  heading: Titulo = 'h3',
}: {
  kind?: 'empty' | 'error';
  /** Nivel del título, para no saltarse uno cuando la página no trae un h2 antes. */
  heading?: 'h2' | 'h3';
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div
      className={cx(s.state, kind === 'error' && s.stateBad)}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <span className={s.stateIcon}>
        <V4Icon name={icon ?? (kind === 'error' ? 'warning' : 'calendar-blank')} size={26} />
      </span>
      <Titulo className={s.stateTitle}>{title}</Titulo>
      {children ? <p className={s.stateText}>{children}</p> : null}
      {action ? <div className={s.stateAction}>{action}</div> : null}
    </div>
  );
}

export function V4Skeleton({
  width,
  height = 16,
  radius,
  className,
  style,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(s.skeleton, className)}
      style={{ display: 'block', width: width ?? '100%', height, borderRadius: radius, ...style }}
    />
  );
}

/** Solo para lectores de pantalla. */
export function V4SrOnly({ children }: { children: ReactNode }) {
  return <span className={s.srOnly}>{children}</span>;
}

/** Útil para dejar enganchado el foco del teclado a una región con un título. */
export function useV4Mounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}
