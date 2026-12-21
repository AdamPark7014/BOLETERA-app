import { dayStartDaysAgo } from '@boletera/shared';
import { formatNumber, formatPercent } from '@boletera/ui';
import type { RangeKey } from './types';

/** Medianoche (hora de México, la de la plataforma) de hace `days` días; no depende de la zona del navegador. */
export function daysAgoIso(days: number): string {
  return dayStartDaysAgo(days).toISOString();
}

export function rangeLabel(range: RangeKey): string {
  if (range === '30') return 'Últimos 30 días';
  if (range === '90') return 'Últimos 90 días';
  return 'Últimos 12 meses';
}

export function formatCount(value: number): string {
  return formatNumber(value);
}

export function formatAvailability(percent: number): string {
  if (!Number.isFinite(percent)) return '—';
  return `${formatNumber(percent, 1)} %`;
}

export function formatVelocity(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${formatNumber(value, 1)} / día`;
}

export function formatDaysToSellOut(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return 'Sin ritmo';
  if (value < 1) return '< 1 día';
  return `${formatNumber(value, 0)} días`;
}

export function formatOccupancyRatio(sold: number, total: number): string {
  if (!total) return formatPercent(0, 1);
  return formatPercent(sold / total, 1);
}

export function isRangeKey(value: string): value is RangeKey {
  return value === '30' || value === '90' || value === '365';
}
