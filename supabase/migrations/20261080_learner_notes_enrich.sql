-- §6.16.6 Notes enrichment — the designed notes surface carries a
-- title, a favorite/pin flag, tags, and a note type; lms.learner_notes
-- shipped with only note_body / ai_summary / course_id. The portal code
-- probes for these columns (information_schema) and serves real values
-- when they exist, honest defaults until this migration is applied.
-- Apply through the normal migration path; never applied live by hand.

ALTER TABLE lms.learner_notes
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS note_type text;

CREATE INDEX IF NOT EXISTS learner_notes_pinned_idx
  ON lms.learner_notes (learner_user_id, is_pinned)
  WHERE is_pinned;
