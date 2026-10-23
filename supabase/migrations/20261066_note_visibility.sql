-- 20261066: cohort-visible notes (§6.16.2.7.3 All/My notes).
-- learner_notes gains a visibility flag: 'private' (default — every
-- existing note) or 'cohort', which surfaces the note to the
-- author's cohort-mates on the same course in the All-notes views
-- (canvas workspace + portal notes payload). Applied live via the
-- Supabase Management API on 2026-10-23; this file is the record.
ALTER TABLE lms.learner_notes ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'private';
