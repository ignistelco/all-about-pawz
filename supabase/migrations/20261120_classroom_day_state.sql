-- 20261120 — CLASSROOM CANVAS DAY STATE (lms schema).
--
-- The owner's designed classroom canvas (src/components/classroom.tsx)
-- runs a per-learner, per-course school-day state machine (OPEN_DAY /
-- CHECK_IN / attempts / breaks / hand-raise / CLOSE_DAY). No existing
-- lms store fits that state:
--   * lms.lms_sessions is the learner SIGN-IN session register
--     (user_id, status, ip_address, started_at, last_activity_at,
--     ended_at — read by the admin LMS Sessions surface); it has no
--     course, lesson, break, or work fields.
--   * lms.ai_teaching_sessions is the AI-tutor session store, scoped
--     by its consent gate and tutor turns; it carries no lesson
--     position, cycle step, break timer, or active-work state.
-- So the day state gets its own small store here. Everything else the
-- canvas reads/writes already lives in real lms tables and is NOT
-- duplicated: courses/modules/lessons/content_blocks (companion),
-- enrollments, lesson_progress, quiz_attempts, assignments,
-- artifact_submissions, grade_book, learner_notes, file_uploads,
-- conversations/conversation_messages, human_escalation_routing.
--
-- RECORDS ONLY (owner ruling): this file is never the mechanism that
-- pushes schema live; the DDL is applied directly in Supabase on the
-- owner's approval. Until it lands, the classroom day routes fail
-- soft to honest states (no day can be opened; reads return no day).
--
-- POSTURE (copies the schemas' lockdown end state): RLS enabled; NO
-- grants to anon/authenticated (the app reaches lms server-side via
-- pg, as with every lms table since 20261077). Idempotent.

CREATE TABLE IF NOT EXISTS lms.classroom_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  learner_user_id uuid NOT NULL,
  course_id uuid NOT NULL REFERENCES lms.courses(id),
  enrollment_id uuid REFERENCES lms.enrollments(id),
  mode text NOT NULL DEFAULT 'SPRINT',
  state text NOT NULL DEFAULT 'CHECK_IN',
  current_lesson integer NOT NULL DEFAULT 0,
  current_item text,
  cycle_step integer NOT NULL DEFAULT 0,
  active_work_kind text NOT NULL DEFAULT 'LESSON',
  active_work_key text,
  active_work_title text,
  sentiment text,
  prior_state text,
  break_ends_at timestamptz,
  recap text,
  homework text,
  forecast text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS classroom_days_learner_course_idx
  ON lms.classroom_days (learner_user_id, course_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS lms.classroom_day_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  day_id uuid NOT NULL REFERENCES lms.classroom_days(id),
  learner_user_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS classroom_day_events_day_idx
  ON lms.classroom_day_events (day_id, created_at ASC);

CREATE TABLE IF NOT EXISTS lms.classroom_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  day_id uuid NOT NULL REFERENCES lms.classroom_days(id),
  learner_user_id uuid NOT NULL,
  course_id uuid NOT NULL REFERENCES lms.courses(id),
  lesson_index integer NOT NULL DEFAULT 0,
  item text,
  attempt_no integer NOT NULL DEFAULT 1,
  response text NOT NULL DEFAULT '',
  score numeric,
  passed boolean NOT NULL DEFAULT false,
  stage text,
  misconception text,
  feedback text,
  evidence_summary text,
  work_kind text NOT NULL DEFAULT 'LESSON',
  work_key text,
  quiz_attempt_id uuid REFERENCES lms.quiz_attempts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS classroom_attempts_day_idx
  ON lms.classroom_attempts (day_id, created_at ASC);

CREATE TABLE IF NOT EXISTS lms.classroom_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  day_id uuid NOT NULL REFERENCES lms.classroom_days(id),
  learner_user_id uuid NOT NULL,
  course_id uuid NOT NULL REFERENCES lms.courses(id),
  reason text NOT NULL DEFAULT 'Learner requested help',
  status text NOT NULL DEFAULT 'OPEN',
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolution text,
  escalation_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS classroom_queue_learner_idx
  ON lms.classroom_queue (learner_user_id, status, created_at DESC);

ALTER TABLE lms.classroom_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.classroom_day_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.classroom_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE lms.classroom_queue ENABLE ROW LEVEL SECURITY;
