'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS reporting surfaces — Master Tree B.9.9 / B.9.10 / B.9.11.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns, standing in the shell now;
// hooks/APIs spin up fast later (after courses are authored). A component
// standing ready with an honest state is COMPLETE — it never shows demo
// data.
//
// Read status today:
//   LIVE reads ride the /api/admin/lms/* routes that already exist
//   (enrollments, quizzes, courses). Everything else renders its real
//   column structure with a standing-ready state until its read API lands.
// ============================================================================

type Row = Record<string, any>;

interface ColDef {
  label: string;
  get: (r: Row) => string;
  right?: boolean;
}

// ------------------------------------------------------------------ helpers

const dash = '—';

function s(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  return String(v);
}

function idShort(v: any): string {
  const t = s(v);
  return t === dash ? dash : t.length > 13 ? `${t.slice(0, 8)}…` : t;
}

function dDate(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? s(v) : dt.toLocaleDateString();
}

function dDateTime(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime())
    ? s(v)
    : `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function pct(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n.toFixed(1)}%`;
}

function boolYN(v: any): string {
  if (v === null || v === undefined) return dash;
  return v ? 'Yes' : 'No';
}

function trunc(v: any, max = 90): string {
  const t = s(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function durSeconds(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const sec = Number(v);
  if (Number.isNaN(sec)) return s(v);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

function pair(a: any, b: any): string {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return dash;
  return `${s(a)} / ${s(b)}`;
}

// ------------------------------------------------------------- data loading

interface ListState {
  rows: Row[] | null; // null = still loading (live sections only)
  live: boolean; // true only when the API actually returned rows data
}

function useLmsList(path: string): ListState {
  const [state, setState] = useState<ListState>({ rows: null, live: false });
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d && Array.isArray(d.data) && !d._empty) {
          setState({ rows: d.data as Row[], live: true });
        } else {
          // Route exists but the lms schema read is not exposed yet — the
          // component stands ready rather than claiming an empty table.
          setState({ rows: [], live: false });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ rows: [], live: false });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return state;
}

function useCourseTitles(): Record<string, string> {
  const courses = useLmsList('/api/admin/lms/courses?limit=200');
  const map: Record<string, string> = {};
  if (courses.live && courses.rows) {
    for (const c of courses.rows) {
      if (c.id && c.title) map[String(c.id)] = String(c.title);
    }
  }
  return map;
}

// ------------------------------------------------------------ shell pieces

function StatGrid({ stats }: { stats: { label: string; value: string; sub: string }[] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {stats.map((c) => (
        <div key={c.label} className="border border-border bg-card rounded-xl p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{c.label}</p>
          <p className="text-3xl font-bold text-foreground mt-2">{c.value}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
        </div>
      ))}
    </div>
  );
}

function LmsTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows === null && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-border">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-foreground ${col.right ? 'text-right' : 'text-left'}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && rows !== null && rows !== undefined && rows.length === 0 && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  No records in lms.{table} yet.
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Surface ready — shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
}

// ============================================================================
// B.9.9 — LEARNER TRACKING
// ============================================================================

export function LearnerTrackingSurface() {
  const vLearnerDashboardList = useLmsList('/api/admin/lms/v_learner_dashboard?limit=200');
  const vCourseCompletionSummaryList = useLmsList('/api/admin/lms/v_course_completion_summary?limit=200');
  const lessonProgressList = useLmsList('/api/admin/lms/lesson_progress?limit=200');
  const moduleProgressList = useLmsList('/api/admin/lms/module_progress?limit=200');
  const progressSnapshotsList = useLmsList('/api/admin/lms/progress_snapshots?limit=200');
  const cohortProgressSnapshotsList = useLmsList('/api/admin/lms/cohort_progress_snapshots?limit=200');
  const courseCompletionsList = useLmsList('/api/admin/lms/course_completions?limit=200');
  const readingProgressList = useLmsList('/api/admin/lms/reading_progress?limit=200');
  const attendanceRecordsList = useLmsList('/api/admin/lms/attendance_records?limit=200');
  const liveSessionAttendanceList = useLmsList('/api/admin/lms/live_session_attendance?limit=200');
  const atRiskLearnersList = useLmsList('/api/admin/lms/at_risk_learners?limit=200');
  const streakTrackingList = useLmsList('/api/admin/lms/streak_tracking?limit=200');
  const learningAnalyticsEventsList = useLmsList('/api/admin/lms/learning_analytics_events?limit=200');
  const learnerProfilesList = useLmsList('/api/admin/lms/learner_profiles?limit=200');
  const cohortEnrollmentsList = useLmsList('/api/admin/lms/cohort_enrollments?limit=200');
  const enrollmentExtensionsList = useLmsList('/api/admin/lms/enrollment_extensions?limit=200');
  const enrollmentTransfersList = useLmsList('/api/admin/lms/enrollment_transfers?limit=200');
  const enrollmentWaitsList = useLmsList('/api/admin/lms/enrollment_waits?limit=200');
  const enrollments = useLmsList('/api/admin/lms/enrollments?limit=200');
  const courseTitles = useCourseTitles();
  const courseName = (r: Row) => courseTitles[String(r.course_id)] || idShort(r.course_id);

  const eRows = enrollments.live ? enrollments.rows ?? [] : [];
  const activeCount = eRows.filter((r) => ['active', 'enrolled', 'in_progress'].includes(String(r.status))).length;
  const completedCount = eRows.filter((r) => String(r.status) === 'completed' || r.completed_at).length;
  const avgProgress =
    eRows.length > 0
      ? `${(eRows.reduce((sum, r) => sum + (Number(r.progress_percentage) || 0), 0) / eRows.length).toFixed(1)}%`
      : dash;

  const stats = enrollments.live
    ? [
        { label: 'Enrollments', value: String(eRows.length), sub: 'lms.enrollments · live read' },
        { label: 'Active learners', value: String(activeCount), sub: 'Status active / in progress' },
        { label: 'Completed', value: String(completedCount), sub: 'Status completed' },
        { label: 'Avg progress', value: avgProgress, sub: 'Mean of progress_percentage' },
      ]
    : [
        { label: 'Enrollments', value: dash, sub: 'lms.enrollments · API pending' },
        { label: 'Active learners', value: dash, sub: 'lms.enrollments · API pending' },
        { label: 'Completed', value: dash, sub: 'lms.course_completions · API pending' },
        { label: 'Avg progress', value: dash, sub: 'lms.progress_snapshots · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Per-learner and per-course progress across the academy. Enrollments read live from the existing LMS API;
        every other tracking table below already has its component, standing ready for its read API.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Enrollments"
        description="Every learner enrollment, with course, status, and progress."
        table="enrollments"
        live={enrollments.live}
        rows={enrollments.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: courseName },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Mode', get: (r) => s(r.delivery_mode) },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Enrolled', get: (r) => dDate(r.enrolled_at) },
          { label: 'Last activity', get: (r) => dDateTime(r.last_activity_at) },
        ]}
      />

      <LmsTableSection
        title="Learner Dashboard (view)"
        description="Per-enrollment rollup: progress, clock hours, verification, and risk in one row."
        table="v_learner_dashboard"
        live={vLearnerDashboardList.live}
        rows={vLearnerDashboardList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => s(r.course_title) },
          { label: 'Status', get: (r) => s(r.enrollment_status) },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Clock hours', get: (r) => s(r.total_clock_hours), right: true },
          { label: 'Verified hours', get: (r) => s(r.verified_clock_hours), right: true },
          { label: 'Risk', get: (r) => s(r.risk_level) },
        ]}
      />

      <LmsTableSection
        title="Course Completion Summary (view)"
        description="Per-course totals: enrollments, completions, and completion rate."
        table="v_course_completion_summary"
        live={vCourseCompletionSummaryList.live}
        rows={vCourseCompletionSummaryList.rows}
        columns={[
          { label: 'Course', get: (r) => s(r.course_title) },
          { label: 'Enrollments', get: (r) => s(r.total_enrollments), right: true },
          { label: 'Completed', get: (r) => s(r.completed_count), right: true },
          { label: 'Active', get: (r) => s(r.active_count), right: true },
          { label: 'Dropped', get: (r) => s(r.dropped_count), right: true },
          { label: 'Avg progress', get: (r) => pct(r.avg_progress), right: true },
          { label: 'Completion rate', get: (r) => pct(r.completion_rate), right: true },
        ]}
      />

      <LmsTableSection
        title="Lesson Progress"
        description="Lesson-by-lesson completion per enrollment."
        table="lesson_progress"
        live={lessonProgressList.live}
        rows={lessonProgressList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Time spent', get: (r) => durSeconds(r.time_spent_seconds), right: true },
          { label: 'Last accessed', get: (r) => dDateTime(r.last_accessed_at) },
        ]}
      />

      <LmsTableSection
        title="Module Progress"
        description="Module rollups: lessons completed against lessons total, per enrollment."
        table="module_progress"
        live={moduleProgressList.live}
        rows={moduleProgressList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Module', get: (r) => idShort(r.module_id) },
          { label: 'Lessons', get: (r) => pair(r.lessons_completed, r.lessons_total), right: true },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Last accessed', get: (r) => dDateTime(r.last_accessed_at) },
        ]}
      />

      <LmsTableSection
        title="Progress Snapshots"
        description="Point-in-time progress captures per learner, including risk level and clock hours."
        table="progress_snapshots"
        live={progressSnapshotsList.live}
        rows={progressSnapshotsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Type', get: (r) => s(r.snapshot_type) },
          { label: 'Overall', get: (r) => pct(r.overall_progress), right: true },
          { label: 'Lessons', get: (r) => pair(r.lessons_completed, r.total_lessons), right: true },
          { label: 'Clock hours', get: (r) => s(r.clock_hours_accumulated), right: true },
          { label: 'Risk', get: (r) => s(r.risk_level) },
          { label: 'Taken', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Cohort Progress Snapshots"
        description="Cohort-level averages: progress, active learners, at-risk count, completion rate."
        table="cohort_progress_snapshots"
        live={cohortProgressSnapshotsList.live}
        rows={cohortProgressSnapshotsList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Avg progress', get: (r) => pct(r.average_progress), right: true },
          { label: 'Active learners', get: (r) => s(r.active_learners), right: true },
          { label: 'At risk', get: (r) => s(r.at_risk_count), right: true },
          { label: 'Completion rate', get: (r) => pct(r.completion_rate), right: true },
          { label: 'Taken', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Course Completions"
        description="Finished enrollments with final scores, clock hours, and certificate state."
        table="course_completions"
        live={courseCompletionsList.live}
        rows={courseCompletionsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
          { label: 'Final', get: (r) => pct(r.final_percentage), right: true },
          { label: 'Clock hours', get: (r) => s(r.total_clock_hours), right: true },
          { label: 'Passed', get: (r) => boolYN(r.is_passed) },
          { label: 'Certificate', get: (r) => boolYN(r.certificate_issued) },
        ]}
      />

      <LmsTableSection
        title="Reading Progress"
        description="Reading and resource progress: status, page position, and last read."
        table="reading_progress"
        live={readingProgressList.live}
        rows={readingProgressList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Status', get: (r) => s(r.reading_status) },
          { label: 'Progress', get: (r) => pct(r.progress_percentage), right: true },
          { label: 'Page', get: (r) => pair(r.current_page, r.total_pages), right: true },
          { label: 'Last read', get: (r) => dDateTime(r.last_read_at) },
        ]}
      />

      <LmsTableSection
        title="Attendance Records"
        description="Session-day attendance with check-in and check-out times."
        table="attendance_records"
        live={attendanceRecordsList.live}
        rows={attendanceRecordsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Date', get: (r) => dDate(r.session_date) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Check-in', get: (r) => dDateTime(r.check_in_time) },
          { label: 'Check-out', get: (r) => dDateTime(r.check_out_time) },
        ]}
      />

      <LmsTableSection
        title="Live Session Attendance"
        description="Who joined each live session, for how long, and their attendance status."
        table="live_session_attendance"
        live={liveSessionAttendanceList.live}
        rows={liveSessionAttendanceList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Session', get: (r) => idShort(r.live_session_id) },
          { label: 'Joined', get: (r) => dDateTime(r.joined_at) },
          { label: 'Left', get: (r) => dDateTime(r.left_at) },
          { label: 'Duration', get: (r) => (r.duration_minutes == null ? dash : `${r.duration_minutes} min`), right: true },
          { label: 'Status', get: (r) => s(r.attendance_status) },
        ]}
      />

      <LmsTableSection
        title="At-Risk Learners"
        description="Learners flagged by risk evaluation, with intervention state."
        table="at_risk_learners"
        live={atRiskLearnersList.live}
        rows={atRiskLearnersList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Risk', get: (r) => s(r.risk_level) },
          { label: 'Intervention', get: (r) => s(r.intervention_status) },
          { label: 'Identified', get: (r) => dDateTime(r.identified_at) },
          { label: 'Last evaluated', get: (r) => dDateTime(r.last_evaluated_at) },
        ]}
      />

      <LmsTableSection
        title="Streak Tracking"
        description="Learning streaks per learner: current run, longest run, last active day."
        table="streak_tracking"
        live={streakTrackingList.live}
        rows={streakTrackingList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Current streak', get: (r) => (r.current_streak_days == null ? dash : `${r.current_streak_days} days`), right: true },
          { label: 'Longest streak', get: (r) => (r.longest_streak_days == null ? dash : `${r.longest_streak_days} days`), right: true },
          { label: 'Last active', get: (r) => dDate(r.last_active_date) },
          { label: 'Type', get: (r) => s(r.streak_type) },
        ]}
      />

      <LmsTableSection
        title="Learning Analytics Events"
        description="Raw learner activity events feeding the tracking rollups."
        table="learning_analytics_events"
        live={learningAnalyticsEventsList.live}
        rows={learningAnalyticsEventsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Event', get: (r) => s(r.event_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Recorded', get: (r) => dDateTime(r.recorded_at) },
        ]}
      />

      <LmsTableSection
        title="Learner Profiles"
        description="The learner roster: profile, education, employment, and locale per learner."
        table="learner_profiles"
        live={learnerProfilesList.live}
        rows={learnerProfilesList.rows}
        columns={[
          { label: 'Learner', get: (r) => s(r.preferred_name) },
          { label: 'Education', get: (r) => s(r.education_level) },
          { label: 'Employment', get: (r) => s(r.employment_status) },
          { label: 'Timezone', get: (r) => s(r.timezone) },
          { label: 'Updated', get: (r) => dDateTime(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Cohort Enrollments"
        description="Enrollment-to-cohort links with their own lifecycle status."
        table="cohort_enrollments"
        live={cohortEnrollmentsList.live}
        rows={cohortEnrollmentsList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Enrolled', get: (r) => dDate(r.enrolled_at) },
          { label: 'Completed', get: (r) => dDate(r.completed_at) },
        ]}
      />

      <LmsTableSection
        title="Enrollment Extensions"
        description="End-date extensions: requested, approved, and their reasons."
        table="enrollment_extensions"
        live={enrollmentExtensionsList.live}
        rows={enrollmentExtensionsList.rows}
        columns={[
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'Original end', get: (r) => dDate(r.original_end_date) },
          { label: 'New end', get: (r) => dDate(r.new_end_date) },
          { label: 'Reason', get: (r) => trunc(r.extension_reason, 60) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Enrollment Transfers"
        description="Cohort-to-cohort transfer requests and their outcomes."
        table="enrollment_transfers"
        live={enrollmentTransfersList.live}
        rows={enrollmentTransfersList.rows}
        columns={[
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'From cohort', get: (r) => idShort(r.from_cohort_id) },
          { label: 'To cohort', get: (r) => idShort(r.to_cohort_id) },
          { label: 'Reason', get: (r) => trunc(r.transfer_reason, 60) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Date', get: (r) => dDate(r.transfer_date) },
        ]}
      />

      <LmsTableSection
        title="Enrollment Waits"
        description="Waitlisted learners per course/cohort, in position order."
        table="enrollment_waits"
        live={enrollmentWaitsList.live}
        rows={enrollmentWaitsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Position', get: (r) => s(r.waitlist_position), right: true },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Offered', get: (r) => dDateTime(r.offered_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// B.9.10 — QUIZ AND ASSESSMENT REPORTING
// ============================================================================

export function QuizReportingSurface() {
  const quizAttemptsList = useLmsList('/api/admin/lms/quiz_attempts?limit=200');
  const quizAttemptAnswersList = useLmsList('/api/admin/lms/quiz_attempt_answers?limit=200');
  const gradeBookList = useLmsList('/api/admin/lms/grade_book?limit=200');
  const questionBankList = useLmsList('/api/admin/lms/question_bank?limit=200');
  const quizQuestionsList = useLmsList('/api/admin/lms/quiz_questions?limit=200');
  const quizSettingsList = useLmsList('/api/admin/lms/quiz_settings?limit=200');
  const retakePoliciesList = useLmsList('/api/admin/lms/retake_policies?limit=200');
  const quizzes = useLmsList('/api/admin/lms/quizzes?limit=200');
  const courseTitles = useCourseTitles();
  const courseName = (r: Row) => courseTitles[String(r.course_id)] || idShort(r.course_id);

  const qRows = quizzes.live ? quizzes.rows ?? [] : [];
  const publishedCount = qRows.filter((r) => r.is_published).length;

  const stats = quizzes.live
    ? [
        { label: 'Quizzes', value: String(qRows.length), sub: 'lms.quizzes · live read' },
        { label: 'Published', value: String(publishedCount), sub: 'is_published = true' },
        { label: 'Attempts', value: dash, sub: 'lms.quiz_attempts · API pending' },
        { label: 'Avg score', value: dash, sub: 'lms.quiz_attempts · API pending' },
      ]
    : [
        { label: 'Quizzes', value: dash, sub: 'lms.quizzes · API pending' },
        { label: 'Published', value: dash, sub: 'lms.quizzes · API pending' },
        { label: 'Attempts', value: dash, sub: 'lms.quiz_attempts · API pending' },
        { label: 'Avg score', value: dash, sub: 'lms.quiz_attempts · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Assessment reporting: every quiz, every attempt, every score. The quiz bank reads live from the existing LMS API;
        attempt-level reporting stands ready below — no scores are shown until real attempts exist and their API lands.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Quizzes"
        description="The quiz bank with passing thresholds, limits, and publish state."
        table="quizzes"
        live={quizzes.live}
        rows={quizzes.rows}
        columns={[
          { label: 'Quiz', get: (r) => s(r.title) },
          { label: 'Course', get: courseName },
          { label: 'Type', get: (r) => s(r.quiz_type) },
          { label: 'Passing score', get: (r) => pct(r.passing_score), right: true },
          { label: 'Time limit', get: (r) => (r.time_limit_minutes == null ? dash : `${r.time_limit_minutes} min`), right: true },
          { label: 'Max attempts', get: (r) => s(r.max_attempts), right: true },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
        ]}
      />

      <LmsTableSection
        title="Quiz Attempts"
        description="Every attempt: score, percentage, pass state, and grading provenance."
        table="quiz_attempts"
        live={quizAttemptsList.live}
        rows={quizAttemptsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Quiz', get: (r) => idShort(r.quiz_id) },
          { label: 'Attempt', get: (r) => s(r.attempt_number), right: true },
          { label: 'Score', get: (r) => pair(r.score, r.max_score), right: true },
          { label: 'Percent', get: (r) => pct(r.percentage), right: true },
          { label: 'Passed', get: (r) => boolYN(r.is_passed) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Submitted', get: (r) => dDateTime(r.submitted_at) },
        ]}
      />

      <LmsTableSection
        title="Attempt Answers"
        description="Per-question answers inside attempts: correctness, points, and review flags."
        table="quiz_attempt_answers"
        live={quizAttemptAnswersList.live}
        rows={quizAttemptAnswersList.rows}
        columns={[
          { label: 'Attempt', get: (r) => idShort(r.attempt_id) },
          { label: 'Question', get: (r) => idShort(r.question_id) },
          { label: 'Correct', get: (r) => boolYN(r.is_correct) },
          { label: 'Points', get: (r) => pair(r.points_earned, r.max_points), right: true },
          { label: 'Flagged', get: (r) => boolYN(r.is_flagged_for_review) },
          { label: 'Time', get: (r) => durSeconds(r.time_spent_seconds), right: true },
        ]}
      />

      <LmsTableSection
        title="Grade Book"
        description="Released and unreleased grade items per learner and course."
        table="grade_book"
        live={gradeBookList.live}
        rows={gradeBookList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Category', get: (r) => s(r.category) },
          { label: 'Item', get: (r) => s(r.item_name) },
          { label: 'Score', get: (r) => pair(r.score, r.max_score), right: true },
          { label: 'Released', get: (r) => boolYN(r.is_released) },
        ]}
      />

      <LmsTableSection
        title="Question Bank"
        description="Reusable questions with difficulty, points, and AI provenance."
        table="question_bank"
        live={questionBankList.live}
        rows={questionBankList.rows}
        columns={[
          { label: 'Type', get: (r) => s(r.question_type) },
          { label: 'Question', get: (r) => trunc(r.question_text, 80) },
          { label: 'Difficulty', get: (r) => s(r.difficulty_level) },
          { label: 'Points', get: (r) => s(r.points_possible), right: true },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Quiz Questions"
        description="Question composition per quiz: order, points, and required flags."
        table="quiz_questions"
        live={quizQuestionsList.live}
        rows={quizQuestionsList.rows}
        columns={[
          { label: 'Quiz', get: (r) => idShort(r.quiz_id) },
          { label: 'Question', get: (r) => idShort(r.question_id) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Points', get: (r) => s(r.points_possible), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
        ]}
      />

      <LmsTableSection
        title="Quiz Settings"
        description="Delivery controls per quiz: review, pacing, backtracking, lockdown."
        table="quiz_settings"
        live={quizSettingsList.live}
        rows={quizSettingsList.rows}
        columns={[
          { label: 'Quiz', get: (r) => idShort(r.quiz_id) },
          { label: 'Review allowed', get: (r) => boolYN(r.allow_review) },
          { label: 'One at a time', get: (r) => boolYN(r.show_one_question_at_a_time) },
          { label: 'No backtracking', get: (r) => boolYN(r.prevent_backtracking) },
          { label: 'Lockdown browser', get: (r) => boolYN(r.require_lockdown_browser) },
        ]}
      />

      <LmsTableSection
        title="Retake Policies"
        description="Retake limits, cooldowns, approval requirements, and score penalties."
        table="retake_policies"
        live={retakePoliciesList.live}
        rows={retakePoliciesList.rows}
        columns={[
          { label: 'Quiz', get: (r) => idShort(r.quiz_id) },
          { label: 'Max retakes', get: (r) => s(r.max_retakes), right: true },
          { label: 'Cooldown', get: (r) => (r.cooldown_hours == null ? dash : `${r.cooldown_hours}h`), right: true },
          { label: 'Instructor approval', get: (r) => boolYN(r.require_instructor_approval) },
          { label: 'Penalty', get: (r) => pct(r.retake_penalty_percent), right: true },
        ]}
      />
    </div>
  );
}

// ============================================================================
// B.9.11 — LEARNER FEEDBACK TOOLS
// ============================================================================

export function LearnerFeedbackSurface() {
  const courseReviewsList = useLmsList('/api/admin/lms/course_reviews?limit=200');
  const reviewSummariesList = useLmsList('/api/admin/lms/review_summaries?limit=200');
  const peerFeedbackList = useLmsList('/api/admin/lms/peer_feedback?limit=200');
  const peerReviewAssignmentsList = useLmsList('/api/admin/lms/peer_review_assignments?limit=200');
  const feedbackTemplatesList = useLmsList('/api/admin/lms/feedback_templates?limit=200');
  const stats = [
    { label: 'Course reviews', value: dash, sub: 'lms.course_reviews · API pending' },
    { label: 'Avg rating', value: dash, sub: 'lms.review_summaries · API pending' },
    { label: 'Peer feedback', value: dash, sub: 'lms.peer_feedback · API pending' },
    { label: 'Feedback templates', value: dash, sub: 'lms.feedback_templates · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The learner's voice, as data: course reviews, their AI summaries, peer feedback, and the templates that
        structure it. Every table below has its component, standing ready — no ratings or reviews are shown until
        real feedback exists and its read API lands.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Course Reviews"
        description="Learner ratings and reviews per course, with moderation and publish state."
        table="course_reviews"
        live={courseReviewsList.live}
        rows={courseReviewsList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Rating', get: (r) => (r.rating == null ? dash : `${r.rating} / 5`), right: true },
          { label: 'Review', get: (r) => trunc(r.review_text, 90) },
          { label: 'Moderation', get: (r) => s(r.moderation_status) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Date', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Review Summaries"
        description="Per-course review rollups: average rating, volume, and AI summary."
        table="review_summaries"
        live={reviewSummariesList.live}
        rows={reviewSummariesList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Avg rating', get: (r) => (r.average_rating == null ? dash : Number(r.average_rating).toFixed(2)), right: true },
          { label: 'Reviews', get: (r) => s(r.total_reviews), right: true },
          { label: 'AI summary', get: (r) => trunc(r.ai_summary_text, 90) },
          { label: 'Generated', get: (r) => dDateTime(r.generated_at) },
        ]}
      />

      <LmsTableSection
        title="Peer Feedback"
        description="Feedback learners give each other on submissions, with ratings and status."
        table="peer_feedback"
        live={peerFeedbackList.live}
        rows={peerFeedbackList.rows}
        columns={[
          { label: 'Submission', get: (r) => idShort(r.submission_id) },
          { label: 'Reviewer', get: (r) => idShort(r.reviewer_user_id) },
          { label: 'Rating', get: (r) => (r.rating == null ? dash : `${r.rating} / 5`), right: true },
          { label: 'Feedback', get: (r) => trunc(r.feedback_text, 90) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Date', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Peer Review Assignments"
        description="Who reviews whom: assignment, due date, and completion state."
        table="peer_review_assignments"
        live={peerReviewAssignmentsList.live}
        rows={peerReviewAssignmentsList.rows}
        columns={[
          { label: 'Assignment', get: (r) => idShort(r.assignment_id) },
          { label: 'Reviewer', get: (r) => idShort(r.reviewer_user_id) },
          { label: 'Reviewee', get: (r) => idShort(r.reviewee_user_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Due', get: (r) => dDate(r.due_date) },
          { label: 'Completed', get: (r) => dDate(r.completed_at) },
        ]}
      />

      <LmsTableSection
        title="Feedback Templates"
        description="Reusable feedback templates by type, including AI-generated ones."
        table="feedback_templates"
        live={feedbackTemplatesList.live}
        rows={feedbackTemplatesList.rows}
        columns={[
          { label: 'Template', get: (r) => s(r.template_name) },
          { label: 'Type', get: (r) => s(r.feedback_type) },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDateTime(r.updated_at) },
        ]}
      />
    </div>
  );
}
