import {
  addFieldDays,
  addFieldMonths,
  dayKeyInZone,
  fieldToInstant,
  instantToField,
} from '@boletera/shared';

export type ResidencyFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

const STEP_DAYS: Record<Exclude<ResidencyFrequency, 'monthly'>, number> = {
  daily: 1,
  weekly: 7,
  biweekly: 14,
};

/**
 * Fechas de una residencia en la hora del RECINTO: cada función conserva el mismo reloj («20:00») aunque en medio
 * haya cambio de horario (antes se sumaban 24 h y en Tijuana la función de después del cambio se corría una hora)
 * y las excepciones se comparan por día del recinto, no por el del servidor.
 */
export function residencyStarts(input: {
  start: Date;
  frequency: ResidencyFrequency;
  count: number;
  zone: string;
  exceptions?: Array<Date | string>;
}): Date[] {
  const { frequency, count, zone } = input;
  const first = instantToField(input.start, zone);
  if (!first || !(count > 0)) return [];
  const skipped = new Set(
    (input.exceptions ?? []).map((d) => dayKeyInZone(d, zone)).filter((k) => k !== '')
  );
  const out: Date[] = [];
  // Tope de vueltas: con excepciones que cubran todo no se cicla para siempre.
  for (let step = 0; out.length < count && step < count + skipped.size + 400; step += 1) {
    const field =
      frequency === 'monthly'
        ? addFieldMonths(first, step)
        : addFieldDays(first, step * STEP_DAYS[frequency]);
    if (skipped.has(field.slice(0, 10))) continue;
    const instant = fieldToInstant(field, zone);
    if (instant) out.push(instant);
  }
  return out;
}
