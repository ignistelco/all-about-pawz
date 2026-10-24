-- 20261178: contributor invite lifecycle + live session types (continuation 11).
--
-- The code writes values the live CHECKs reject, so both chains fail live
-- even though the routes read correctly:
--   * POST /api/vet/teach/invites inserts collaborative_authors with
--     status 'invited' and (from TeachStudio) role 'contributor', but the
--     live status CHECK allows only ('active','removed') and the role
--     CHECK has no 'contributor'. Accept then sets 'accepted', which the
--     status CHECK also rejects, and teachSession's accepted-contributor
--     gate can therefore never pass.
--   * POST /api/vet/teach/courses/[id]/sessions inserts session_type
--     'live_class', and the learner Meet schedule inserts
--     'learner_meeting' — neither is in the live session_type CHECK.
-- Widening only: every previously allowed value stays allowed, so
-- existing rows validate unchanged. No table, FK, or RLS change.

ALTER TABLE lms.collaborative_authors
  DROP CONSTRAINT IF EXISTS collaborative_authors_status_check;
ALTER TABLE lms.collaborative_authors
  ADD CONSTRAINT collaborative_authors_status_check
  CHECK (status = ANY (ARRAY['invited'::text, 'accepted'::text, 'active'::text, 'removed'::text]));

ALTER TABLE lms.collaborative_authors
  DROP CONSTRAINT IF EXISTS collaborative_authors_role_check;
ALTER TABLE lms.collaborative_authors
  ADD CONSTRAINT collaborative_authors_role_check
  CHECK (role = ANY (ARRAY['contributor'::text, 'lead_author'::text, 'co_author'::text, 'reviewer'::text, 'co_instructor'::text]));

ALTER TABLE lms.live_sessions
  DROP CONSTRAINT IF EXISTS live_sessions_session_type_check;
ALTER TABLE lms.live_sessions
  ADD CONSTRAINT live_sessions_session_type_check
  CHECK (session_type = ANY (ARRAY['lecture'::text, 'lab'::text, 'workshop'::text, 'q_and_a'::text, 'review'::text, 'exam_review'::text, 'hands_on_lab'::text, 'live_class'::text, 'learner_meeting'::text]));
