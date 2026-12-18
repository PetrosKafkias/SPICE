import type { TranslationKey } from '../i18n/translations';

// The pilot timeline of the Co-Creation Hub (GET /api/hub/initiatives/:id/timeline).

export type TimelineKind = 'activity' | 'milestone';
export type TimelineFormat = 'preparation' | 'in_person' | 'online' | 'hybrid' | 'follow_up' | 'other';
export type TimelineDateStatus = 'scheduled' | 'approximate' | 'tbd' | 'recurring';
export type TimelineProgress = 'done' | 'now' | 'upcoming';

export interface TimelineItem {
  id: number;
  /** Project-wide milestones are shown on every pilot and changed by administrators only. */
  scope: 'pilot' | 'project';
  kind: TimelineKind;
  phaseNumber: number | null;
  title: string;
  description: string;
  format: TimelineFormat;
  audience: string;
  startDate: string;
  endDate: string;
  dateStatus: TimelineDateStatus;
  visible: boolean;
  reference?: string;
}

export interface TimelineResponse {
  items: TimelineItem[];
  access: { canManage: boolean; canImport: boolean };
}

export const TIMELINE_FORMATS: TimelineFormat[] = ['preparation', 'in_person', 'online', 'hybrid', 'follow_up', 'other'];
export const TIMELINE_DATE_STATUSES: TimelineDateStatus[] = ['scheduled', 'approximate', 'tbd', 'recurring'];

export const FORMAT_KEYS: Record<TimelineFormat, TranslationKey> = {
  preparation: 'timeline.format.preparation',
  in_person: 'timeline.format.in_person',
  online: 'timeline.format.online',
  hybrid: 'timeline.format.hybrid',
  follow_up: 'timeline.format.follow_up',
  other: 'timeline.format.other',
};

export const DATE_STATUS_KEYS: Record<TimelineDateStatus, TranslationKey> = {
  scheduled: 'timeline.dateStatus.scheduled',
  approximate: 'timeline.dateStatus.approximate',
  tbd: 'timeline.dateStatus.tbd',
  recurring: 'timeline.dateStatus.recurring',
};

/** The colours of the SPICE Objectives on the timeline; the tints follow the implementation roadmap workbook. */
export const OBJECTIVE_COLOURS: Record<number, { bar: string; tint: string; text: string }> = {
  0: { bar: '#8d8e96', tint: '#efeff1', text: '#4d4e55' },
  1: { bar: '#6f86a6', tint: '#e5ebf3', text: '#3c5374' },
  2: { bar: '#6d8a57', tint: '#dde3d2', text: '#3f5a2e' },
  3: { bar: '#e8873a', tint: '#fde2c9', text: '#8f4d18' },
  4: { bar: '#97a92f', tint: '#ecf2cf', text: '#56620f' },
  5: { bar: '#4f8a8b', tint: '#dcecec', text: '#285a5b' },
};

export function objectiveColour(phaseNumber: number | null) {
  return OBJECTIVE_COLOURS[phaseNumber ?? 0] || OBJECTIVE_COLOURS[0];
}

/** A calendar day (YYYY-MM-DD) as a local date, so that it never shifts across time zones. */
export function localDate(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export function isoDay(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso() {
  return isoDay(new Date());
}

const DAY = 86400000;

/** Whole days from one calendar day to another. */
export function daysBetween(from: string, to: string) {
  return Math.round((localDate(to).getTime() - localDate(from).getTime()) / DAY);
}

export function progressOf(item: TimelineItem, today: string): TimelineProgress {
  if (item.endDate < today) return 'done';
  if (item.startDate <= today) return 'now';
  return 'upcoming';
}
