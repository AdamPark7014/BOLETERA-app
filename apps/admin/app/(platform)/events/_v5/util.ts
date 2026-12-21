import { useEffect, useState } from 'react';
import { pesos } from '../../_listas/dinero';
import { entero } from '../../_v5/numeros';

/** Dinero para cifras grandes: con centavos hasta 999,999.99 y sin ellos desde un millón, para que quepa. */
export function dinero(valor: number | null | undefined): string {
  if (valor == null || !Number.isFinite(valor)) return '—';
  return Math.abs(valor) >= 1_000_000 ? `$${entero(Math.round(valor))}` : pesos(valor);
}

export type TonoEstado = 'ok' | 'warn' | 'bad' | 'neutral';

export function tonoDeEstado(status: string | null): TonoEstado {
  if (status === 'LIVE' || status === 'SCHEDULED') return 'ok';
  if (status === 'CANCELLED') return 'bad';
  if (status === 'DRAFT' || status === 'ANNOUNCED') return 'warn';
  return 'neutral';
}

const DIA_MS = 86_400_000;

/** Días enteros que faltan para `inicio` (0 = hoy, negativo = ya pasó), contados por día calendario de México. */
export function diasHasta(inicio: string, ahora: number, zona = 'America/Mexico_City'): number {
  const dia = (t: number) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zona,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(t));
  const a = Date.parse(`${dia(ahora)}T00:00:00Z`);
  const b = Date.parse(`${dia(new Date(inicio).getTime())}T00:00:00Z`);
  return Math.round((b - a) / DIA_MS);
}

const CANAL: Record<string, string> = {
  WEB: 'Web',
  APP: 'App',
  MOBILE: 'App',
  TAQUILLA: 'Taquilla',
  BOX_OFFICE: 'Taquilla',
  POS: 'Taquilla',
  AFFILIATE: 'Afiliados',
  PARTNER: 'Socios',
  RESALE: 'Reventa',
  API: 'API',
  PHONE: 'Teléfono',
  PROMOTER: 'Promotor',
  ADMIN: 'Administración',
  COURTESY: 'Cortesía',
  CORPORATE: 'Corporativo',
  VIP: 'VIP',
  INVITATION: 'Invitación',
  KIOSK: 'Quiosco',
};

export function nombreCanal(raw: string): string {
  return CANAL[raw.toUpperCase()] ?? raw.charAt(0) + raw.slice(1).toLowerCase();
}

/** Teléfono (≤ 720 px): las tarjetas largas enseñan lo esencial y piden «Ver todo». Sin SSR: arranca en falso. */
export function useMovil(): boolean {
  const [movil, setMovil] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 720px)');
    const leer = () => setMovil(q.matches);
    leer();
    q.addEventListener('change', leer);
    return () => q.removeEventListener('change', leer);
  }, []);
  return movil;
}
