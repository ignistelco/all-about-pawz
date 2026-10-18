-- 20261154_consult_recordings_session_fk.sql
-- RECORD of DDL applied live via the Supabase Management API (2026-10-18, pre-audit gap closure).
--
-- clinical.consult_recordings.session_id had no FK and the column name alone
-- was ambiguous (four session-shaped candidate tables). The single writer
-- settles it: src/lib/telemedicine/video-events.ts loads the session
-- FROM clinical.consultation_sessions (line 183), passes session.id as
-- sessionId (line 236) into the consult_recordings INSERT (line 295).
-- The column is all-null today (table has 0 rows), so the constraint
-- validates trivially and now enforces what the code already assumes.

ALTER TABLE clinical.consult_recordings
  ADD CONSTRAINT consult_recordings_session_id_fk
  FOREIGN KEY (session_id) REFERENCES clinical.consultation_sessions(id);

CREATE INDEX IF NOT EXISTS idx_consult_recordings_session_id
  ON clinical.consult_recordings (session_id);
