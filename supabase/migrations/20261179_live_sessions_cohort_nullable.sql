-- 20261179: live sessions are course-level, not cohort-scoped
-- (continuation 11).
--
-- lms.live_sessions.cohort_id is NOT NULL with no default, but neither
-- writer sets it: the Teach sessions route schedules a live class for
-- a whole course, and the learner Meet schedule books a study session
-- for an enrolled course. Both inserts therefore failed the NOT NULL
-- check live (Teach's pgQuery swallows failures as [], so its POST
-- even answered 201 with no session — fixed in the route alongside).
-- A course-level session legitimately has no cohort; the (tenant_id,
-- cohort_id) FK still guards any non-null value. Drop the NOT NULL
-- only; no other column, FK, or RLS change.

ALTER TABLE lms.live_sessions ALTER COLUMN cohort_id DROP NOT NULL;
