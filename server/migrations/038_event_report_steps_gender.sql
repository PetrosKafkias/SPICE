-- The event report links to one Google Drive folder with its annexes (invitation, agenda,
-- attendance list, presentations, photos, press clippings and raw data of the feedback form).
ALTER TABLE hub_event_reports ADD COLUMN drive_folder_url TEXT;

-- Optional gender at registration, written by the person in their own words, used only to monitor
-- the inclusiveness of the participation.
ALTER TABLE users ADD COLUMN gender TEXT;
