-- The pilot timeline of the Co-Creation Hub: the activities and milestones of a pilot over time, which
-- the Municipality and its facilitators keep up to date so that citizens can follow what happens and
-- what comes next. Rows without a pilot (initiative_id NULL) are project-wide milestones shown on every
-- pilot's timeline; only administrators change them.
CREATE TABLE IF NOT EXISTS hub_timeline_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiative_id INTEGER REFERENCES hub_initiatives(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'activity' CHECK (kind IN ('activity', 'milestone')),
  -- The SPICE Objective the item belongs to (1 to 5), or NULL for items that span the whole pilot.
  phase_number INTEGER CHECK (phase_number IS NULL OR phase_number BETWEEN 1 AND 5),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'in_person' CHECK (format IN ('preparation', 'in_person', 'online', 'hybrid', 'follow_up', 'other')),
  audience TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  -- How firm the dates are: confirmed, approximate, still to be confirmed, or recurring within the window.
  date_status TEXT NOT NULL DEFAULT 'scheduled' CHECK (date_status IN ('scheduled', 'approximate', 'tbd', 'recurring')),
  -- Hidden items are drafts for the pilot team; citizens see only visible ones.
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
  -- The row of the SPICE implementation roadmap the item came from (e.g. "EV03-1"), if any.
  reference TEXT NOT NULL DEFAULT '',
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_hub_timeline_items_initiative ON hub_timeline_items(initiative_id, start_date);

-- Project-wide milestones of the SPICE implementation roadmap (SPICE_Gantt_Master_and_Pilots.xlsx).
INSERT INTO hub_timeline_items (initiative_id, kind, phase_number, title, format, start_date, end_date, reference, created_at, updated_at)
SELECT NULL, 'milestone', phase_number, title, 'other', day, day, reference, '2026-12-18T00:00:00.000Z', '2026-12-18T00:00:00.000Z'
FROM (
  SELECT NULL AS phase_number, 'Digital tools ready to be used' AS title, '2026-11-16' AS day, 'Digital Tools ready to be used' AS reference
  UNION ALL SELECT NULL, 'Demo action plan and capacity-building activities (D5.1, D3.3)', '2026-11-23', 'D5.1 Demo Action Plan; D3.3. Capacity Building Activities'
  UNION ALL SELECT 2, 'Recommended end of the Event 03 activities', '2027-01-25', 'Recommended end date for EV03'
  UNION ALL SELECT 3, 'Recommended end of the Event 04 activities', '2027-04-05', 'Recommended end date for EV04 activities'
  UNION ALL SELECT NULL, 'Version 2 of the digital tools', '2027-04-30', 'V2 of Digital Tools'
  UNION ALL SELECT 4, 'Recommended end of the Event 05 activities', '2027-08-23', 'Recommended end date for EV05'
)
WHERE NOT EXISTS (SELECT 1 FROM hub_timeline_items WHERE initiative_id IS NULL);
