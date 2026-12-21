import { PLATFORM_TIMEZONE, addFieldDays, dayKeyInZone } from '@boletera/shared';
import type { RecurrenceRule } from '@boletera/shared';
import type { EventDraft, EventDraftForm, ScheduleBuilderValue, StepId } from './types';
import { STEP_IDS } from './types';

/** Dentro de 30 días a las 20:00; el día se cuenta en la zona de la plataforma, no en la del navegador. */
export function defaultStartLocal(): string {
  return addFieldDays(`${dayKeyInZone(new Date(), PLATFORM_TIMEZONE)}T20:00`, 30);
}

export function defaultForm(): EventDraftForm {
  return {
    title: '',
    description: '',
    category: 'MUSIC',
    seriesKind: 'SERIES',
    venueId: '',
    capacity: 500,
    basePrice: 450,
    zoneName: 'General',
    durationMinutes: 180,
    doorsOffsetMinutes: 60,
    announceOffsetDays: 60,
    salesStartOffsetDays: 45,
    salesEndOffsetHours: 2,
    autoPublish: true,
    publishNow: false,
  };
}

export function defaultSchedule(): ScheduleBuilderValue {
  return {
    mode: 'single',
    rule: {
      frequency: 'WEEKLY',
      startLocal: defaultStartLocal(),
      timezone: 'America/Mexico_City',
      interval: 1,
      count: 8,
    } satisfies RecurrenceRule,
  };
}

export function emptyDraft(): EventDraft {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    form: defaultForm(),
    schedule: defaultSchedule(),
    phases: [],
    force: false,
  };
}

export function parseStep(value: string | null): StepId {
  if (value && (STEP_IDS as readonly string[]).includes(value)) {
    return value as StepId;
  }
  return 'datos';
}

export function stepIndex(step: StepId): number {
  return STEP_IDS.indexOf(step);
}
