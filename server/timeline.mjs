import { PILOT_ROADMAPS } from './timelineRoadmap.mjs';

// The pilot timeline of the Co-Creation Hub (migration 039): validation, serialisation and the import of
// a pilot's part of the SPICE implementation roadmap.

export const TIMELINE_KINDS = ['activity', 'milestone'];
export const TIMELINE_FORMATS = ['preparation', 'in_person', 'online', 'hybrid', 'follow_up', 'other'];
export const TIMELINE_DATE_STATUSES = ['scheduled', 'approximate', 'tbd', 'recurring'];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Reads the editable fields from a request body, keeping the stored value of any field left out. */
export function readTimelineFields(body, existing = null) {
  const pick = (key, column) => (body[key] === undefined && existing ? existing[column] : body[key]);
  const kind = TIMELINE_KINDS.includes(pick('kind', 'kind')) ? pick('kind', 'kind') : 'activity';
  const phase = pick('phaseNumber', 'phase_number');
  const phaseNumber = phase === null || phase === '' || phase === undefined ? null : Number(phase);
  const startDate = text(pick('startDate', 'start_date'), 10);
  // A milestone is a single day.
  const endDate = kind === 'milestone' ? startDate : text(pick('endDate', 'end_date'), 10) || startDate;
  return {
    kind,
    phase_number: Number.isInteger(phaseNumber) ? phaseNumber : phaseNumber === null ? null : NaN,
    title: text(pick('title', 'title'), 160),
    description: text(pick('description', 'description'), 1200),
    format: TIMELINE_FORMATS.includes(pick('format', 'format')) ? pick('format', 'format') : kind === 'milestone' ? 'other' : 'in_person',
    audience: text(pick('audience', 'audience'), 240),
    start_date: startDate,
    end_date: endDate,
    date_status: TIMELINE_DATE_STATUSES.includes(pick('dateStatus', 'date_status')) ? pick('dateStatus', 'date_status') : 'scheduled',
    visible: (body.visible === undefined && existing ? Boolean(existing.visible) : body.visible !== false) ? 1 : 0,
  };
}

export function timelineFieldErrors(fields) {
  const errors = {};
  if (fields.title.length < 3) errors.title = 'Give the item a name of at least 3 characters.';
  if (fields.phase_number !== null && !(fields.phase_number >= 1 && fields.phase_number <= 5)) errors.phaseNumber = 'Choose a valid Objective.';
  if (!validDate(fields.start_date)) errors.startDate = 'Choose a start date.';
  if (fields.kind === 'activity') {
    if (!validDate(fields.end_date)) errors.endDate = 'Choose an end date.';
    else if (validDate(fields.start_date) && fields.end_date < fields.start_date) errors.endDate = 'The end date cannot be before the start date.';
  }
  return errors;
}

export function timelineItemFromRow(row, { staff = false } = {}) {
  return {
    id: Number(row.id),
    scope: row.initiative_id == null ? 'project' : 'pilot',
    kind: row.kind,
    phaseNumber: row.phase_number == null ? null : Number(row.phase_number),
    title: row.title,
    description: row.description || '',
    format: row.format,
    audience: row.audience || '',
    startDate: row.start_date,
    endDate: row.end_date,
    dateStatus: row.date_status,
    visible: Boolean(row.visible),
    // The roadmap reference is internal context for the pilot team.
    ...(staff ? { reference: row.reference || '', updatedAt: row.updated_at } : {}),
  };
}

export function hasPilotRoadmap(pilotSlug) {
  return Boolean(pilotSlug && PILOT_ROADMAPS[pilotSlug]?.length);
}

/** Adds the pilot's activities from the SPICE implementation roadmap to its timeline. Returns how many. */
export function importPilotRoadmap(db, { initiativeId, pilotSlug, userId = null, now = new Date().toISOString() }) {
  const rows = PILOT_ROADMAPS[pilotSlug] || [];
  const insert = db.prepare(`
    INSERT INTO hub_timeline_items (
      initiative_id, kind, phase_number, title, description, format, audience, start_date, end_date,
      date_status, visible, reference, created_by_user_id, created_at, updated_at
    ) VALUES (?, 'activity', ?, ?, '', ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
  `);
  rows.forEach((row) => insert.run(
    initiativeId, row.phaseNumber, row.title, row.format, row.audience, row.startDate, row.endDate,
    row.dateStatus, row.reference, userId, now, now,
  ));
  return rows.length;
}

/** Demonstration data: pilots with a roadmap start from it the first time the platform runs. */
export function seedPilotTimelines(db) {
  const pilotItems = Number(db.prepare('SELECT COUNT(*) AS count FROM hub_timeline_items WHERE initiative_id IS NOT NULL').get().count);
  if (pilotItems > 0) return;
  db.prepare('SELECT id, pilot_slug FROM hub_initiatives').all()
    .filter((row) => hasPilotRoadmap(row.pilot_slug))
    .forEach((row) => importPilotRoadmap(db, { initiativeId: Number(row.id), pilotSlug: row.pilot_slug }));
}
