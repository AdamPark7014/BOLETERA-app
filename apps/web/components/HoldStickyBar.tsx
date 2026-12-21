'use client';

import { useEffect, useRef } from 'react';
import { HoldCountdown } from './HoldCountdown';
import styles from './HoldStickyBar.module.scss';

/**
 * Temporizador de apartado fijo (mapa y pago): aviso a 2 min y salida clara al vencer.
 */
export function HoldStickyBar({
  expiresAt,
  onExpire,
  onWarn,
  warnSeconds = 120,
  className,
  compact = false,
}: {
  expiresAt: string | null | undefined;
  onExpire?: () => void;
  onWarn?: () => void;
  warnSeconds?: number;
  className?: string;
  /** Una sola línea con el reloj: en la ficha el apartado no debe comerse la pantalla del teléfono. */
  compact?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Las columnas fijas (compra, pago) se acomodan debajo del reloj: su `top` suma
  // `--apartado-barra`. Solo cuenta mientras el reloj está fijo arriba.
  useEffect(() => {
    const node = ref.current;
    const root = document.documentElement;
    if (!node) return;
    const measure = () => {
      const fixed = getComputedStyle(node).position === 'sticky';
      root.style.setProperty('--apartado-barra', fixed ? `${node.offsetHeight}px` : '0px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--apartado-barra');
    };
  }, [expiresAt]);

  if (!expiresAt) return null;

  return (
    <div
      ref={ref}
      className={`${styles.bar} ${compact ? styles.barCompact : ''} ${className ?? ''}`.trim()}
      role="region"
      aria-label="Tiempo de apartado"
    >
      <HoldCountdown
        expiresAt={expiresAt}
        warnSeconds={warnSeconds}
        onExpire={onExpire}
        onWarn={onWarn}
        label={compact ? 'Lugares apartados' : 'Apartado'}
        compact={compact}
        hint="Completa tu compra antes de que se liberen los lugares"
        expiredHint="El apartado venció. Vuelve al mapa y elige de nuevo."
      />
    </div>
  );
}
