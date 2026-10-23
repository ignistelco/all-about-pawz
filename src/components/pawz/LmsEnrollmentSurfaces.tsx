'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 2 — Enrollment, Cohorts & Learner Records (Master Tree B.14
// territory). Companion to LmsCurriculumSurfaces (Cluster 1) and
// LmsReportingSurfaces (analytics).
//
// Component-coverage doctrine (Sunny, 2026-10-13): every lms table gets
// its component, shaped to the real lms.* columns (verified live against
// information_schema 2026-10-13), standing in the shell now; hooks/APIs
// spin up fast later. A component standing ready with an honest state is
// COMPLETE — it never shows demo data.
//
// Coverage in this file (15 owed tables from the component map):
//   CohortsSurface        — cohorts (live read via /api/admin/lms/cohorts)
//                           + panels: cohort_members, cohort_capacity,
//                           cohort_groups, cohort_instructors,
//                           cohort_calendar + instructor_profiles
//   EnrollmentsAdminSurface — program_tracks, mass_enrollment_batches
//   PacingSurface         — pacing_schedules
//   LearnerRecordsSurface — emergency_contacts, guardian_consents,
//                           minor_profiles, minor_consent_guardrails
//   LearnerProfilePortalPanel — the PORTAL home of learner_profiles,
//                           mounted on the customer Learn page (its admin
//                           table already renders in Learner Tracking).
//
// NOT rebuilt here (already covered by LmsReportingSurfaces, Learner
// Tracking): enrollments, cohort_enrollments, enrollment_extensions,
// enrollment_transfers, enrollment_waits, learner_profiles (admin side).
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

function boolYN(v: any): string {
  if (v === null || v === undefined) return dash;
  return v ? 'Yes' : 'No';
}

function trunc(v: any, max = 90): string {
  const t = s(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function pair(a: any, b: any): string {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return dash;
  return `${s(a)} / ${s(b)}`;
}

function tags(v: any): string {
  if (!Array.isArray(v) || v.length === 0) return dash;
  return v.map(String).join(', ');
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

function usePathwayNames(): Record<string, string> {
  const pathways = useLmsList('/api/admin/lms/pathways?limit=200');
  const map: Record<string, string> = {};
  if (pathways.live && pathways.rows) {
    for (const p of pathways.rows) {
      if (p.id && p.name) map[String(p.id)] = String(p.name);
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
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  panelOf?: string;
}) {
  return (
    <div className={`space-y-3 ${panelOf ? 'pl-4 border-l-2 border-muted' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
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
// COHORTS — cohorts + its panels (members, capacity, groups, instructors,
// calendar) + instructor_profiles
// ============================================================================

export function CohortsSurface() {
  const cohortMembersList = useLmsList('/api/admin/lms/cohort_members?limit=200');
  const cohortCapacityList = useLmsList('/api/admin/lms/cohort_capacity?limit=200');
  const cohortGroupsList = useLmsList('/api/admin/lms/cohort_groups?limit=200');
  const cohortInstructorsList = useLmsList('/api/admin/lms/cohort_instructors?limit=200');
  const cohortCalendarList = useLmsList('/api/admin/lms/cohort_calendar?limit=200');
  const instructorProfilesList = useLmsList('/api/admin/lms/instructor_profiles?limit=200');
  const cohorts = useLmsList('/api/admin/lms/cohorts?limit=200');
  const courseTitles = useCourseTitles();
  const pathwayNames = usePathwayNames();

  const cRows = cohorts.live ? cohorts.rows ?? [] : [];
  const activeCount = cRows.filter((r) => String(r.status ?? '').toLowerCase() === 'active').length;

  const stats = cohorts.live
    ? [
        { label: 'Cohorts', value: String(cRows.length), sub: 'lms.cohorts · live read' },
        { label: 'Active', value: String(activeCount), sub: 'status = active' },
        { label: 'Members', value: dash, sub: 'lms.cohort_members · API pending' },
        { label: 'Instructors', value: dash, sub: 'lms.instructor_profiles · API pending' },
      ]
    : [
        { label: 'Cohorts', value: dash, sub: 'lms.cohorts · API pending' },
        { label: 'Active', value: dash, sub: 'lms.cohorts · API pending' },
        { label: 'Members', value: dash, sub: 'lms.cohort_members · API pending' },
        { label: 'Instructors', value: dash, sub: 'lms.instructor_profiles · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Cohorts group learners onto a course with dates, an instructor, and a delivery mode. The cohort
        list reads live from the existing LMS API; its panels — members, capacity, groups, instructor
        assignments, and the cohort calendar — stand ready for their read APIs. Cohort enrollment records
        (lms.cohort_enrollments) render in Learner Tracking, under Learner Progress.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Cohorts"
        description="Named learner cohorts with their course, pathway, instructor, and seat counts."
        table="cohorts"
        live={cohorts.live}
        rows={cohorts.rows}
        columns={[
          { label: 'Cohort', get: (r) => s(r.name) },
          { label: 'Slug', get: (r) => s(r.slug) },
          { label: 'Course', get: (r) => courseTitles[String(r.course_id)] || idShort(r.course_id) },
          { label: 'Pathway', get: (r) => pathwayNames[String(r.pathway_id)] || idShort(r.pathway_id) },
          { label: 'Instructor', get: (r) => idShort(r.instructor_user_id) },
          { label: 'Starts', get: (r) => dDate(r.start_date) },
          { label: 'Ends', get: (r) => dDate(r.end_date) },
          { label: 'Enrolled', get: (r) => pair(r.current_enrollment, r.max_enrollment) },
          { label: 'Mode', get: (r) => s(r.default_delivery_mode) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Cohort Members"
        description="Which learners belong to each cohort, and where each membership stands."
        table="cohort_members"
        panelOf="cohorts"
        live={cohortMembersList.live}
        rows={cohortMembersList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'Mode', get: (r) => s(r.delivery_mode) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Invited', get: (r) => dDate(r.invited_at) },
          { label: 'Enrolled', get: (r) => dDate(r.enrolled_at) },
          { label: 'Completed', get: (r) => dDate(r.completed_at) },
          { label: 'Dropped', get: (r) => dDate(r.dropped_at) },
        ]}
      />

      <LmsTableSection
        title="Cohort Capacity"
        description="Seat limits and waitlist settings per cohort."
        table="cohort_capacity"
        panelOf="cohorts"
        live={cohortCapacityList.live}
        rows={cohortCapacityList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Max enrollments', get: (r) => s(r.max_enrollments), right: true },
          { label: 'Current', get: (r) => s(r.current_enrollments), right: true },
          { label: 'Waitlist', get: (r) => boolYN(r.waitlist_enabled) },
          { label: 'Max waitlist', get: (r) => s(r.max_waitlist), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Cohort Groups"
        description="Sub-groups inside a cohort (breakout teams, study groups)."
        table="cohort_groups"
        panelOf="cohorts"
        live={cohortGroupsList.live}
        rows={cohortGroupsList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Group', get: (r) => s(r.name) },
          { label: 'Description', get: (r) => trunc(r.description) },
          { label: 'Max members', get: (r) => s(r.max_members), right: true },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Cohort Instructors"
        description="Instructor assignments to cohorts, with role and active state."
        table="cohort_instructors"
        panelOf="cohorts"
        live={cohortInstructorsList.live}
        rows={cohortInstructorsList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Instructor', get: (r) => idShort(r.instructor_user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Assigned', get: (r) => dDateTime(r.assigned_at) },
          { label: 'Assigned by', get: (r) => idShort(r.assigned_by) },
        ]}
      />

      <LmsTableSection
        title="Cohort Calendar"
        description="Dated events for a cohort — starts, deadlines, sessions, breaks."
        table="cohort_calendar"
        panelOf="cohorts"
        live={cohortCalendarList.live}
        rows={cohortCalendarList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Type', get: (r) => s(r.event_type) },
          { label: 'Event', get: (r) => s(r.title) },
          { label: 'Starts', get: (r) => dDateTime(r.start_time) },
          { label: 'Ends', get: (r) => dDateTime(r.end_time) },
          { label: 'Location', get: (r) => s(r.location) },
        ]}
      />

      <LmsTableSection
        title="Instructor Profiles"
        description="The instructor roster — who teaches, their title, and their areas of expertise."
        table="instructor_profiles"
        live={instructorProfilesList.live}
        rows={instructorProfilesList.rows}
        columns={[
          { label: 'Instructor', get: (r) => s(r.display_name) },
          { label: 'Title', get: (r) => s(r.title) },
          { label: 'Bio', get: (r) => trunc(r.bio) },
          { label: 'Expertise', get: (r) => tags(r.expertise_areas) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// ENROLLMENT STRUCTURE — program_tracks + mass_enrollment_batches.
// (Enrollment records themselves — lms.enrollments, cohort_enrollments,
// extensions, transfers, waits — render in Learner Tracking.)
// ============================================================================

export function EnrollmentsAdminSurface() {
  const programTracksList = useLmsList('/api/admin/lms/program_tracks?limit=200');
  const massEnrollmentBatchesList = useLmsList('/api/admin/lms/mass_enrollment_batches?limit=200');
  const pathwayNames = usePathwayNames();

  const stats = [
    { label: 'Program tracks', value: dash, sub: 'lms.program_tracks · API pending' },
    { label: 'Mass enroll batches', value: dash, sub: 'lms.mass_enrollment_batches · API pending' },
    { label: 'Enrollments', value: dash, sub: 'renders in Learner Tracking' },
    { label: 'Waitlist', value: dash, sub: 'lms.enrollment_waits · Learner Tracking' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The structure enrollments hang off: program tracks place learners on a pathway, and mass
        enrollment batches record bulk imports. The enrollment records themselves — enrollments,
        cohort enrollments, extensions, transfers, and the waitlist — render in Learner Tracking,
        under Learner Progress.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Program Tracks"
        description="Tracks within a pathway that learners are placed on, with their clock-hour totals."
        table="program_tracks"
        live={programTracksList.live}
        rows={programTracksList.rows}
        columns={[
          { label: 'Pathway', get: (r) => pathwayNames[String(r.pathway_id)] || idShort(r.pathway_id) },
          { label: 'Code', get: (r) => s(r.code) },
          { label: 'Track', get: (r) => s(r.title) },
          { label: 'Description', get: (r) => trunc(r.description) },
          { label: 'Clock hours', get: (r) => s(r.total_clock_hours), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Mass Enrollment Batches"
        description="Bulk enrollment import jobs — file, throughput, and outcome per batch."
        table="mass_enrollment_batches"
        live={massEnrollmentBatchesList.live}
        rows={massEnrollmentBatchesList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Records', get: (r) => s(r.total_records), right: true },
          { label: 'Processed', get: (r) => s(r.processed_count), right: true },
          { label: 'Succeeded', get: (r) => s(r.success_count), right: true },
          { label: 'Failed', get: (r) => s(r.failure_count), right: true },
          { label: 'File', get: (r) => trunc(r.file_storage_path, 60) },
          { label: 'Created', get: (r) => dDateTime(r.created_at) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// PACING — pacing_schedules (module/lesson release + target dates per cohort)
// ============================================================================

export function PacingSurface() {
  const pacingSchedulesList = useLmsList('/api/admin/lms/pacing_schedules?limit=200');
  const stats = [
    { label: 'Schedules', value: dash, sub: 'lms.pacing_schedules · API pending' },
    { label: 'Cohorts paced', value: dash, sub: 'lms.pacing_schedules · API pending' },
    { label: 'Locked releases', value: dash, sub: 'lms.pacing_schedules · API pending' },
    { label: 'Calendar events', value: dash, sub: 'lms.cohort_calendar · Cohorts tab' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Pacing schedules set when each module and lesson releases for a cohort, and when it should be
        complete. The dated cohort events that sit alongside pacing (starts, deadlines, breaks) render
        as the Cohort Calendar panel inside the Cohorts tab — cohort_calendar is a panel of cohorts.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Pacing Schedules"
        description="Release and target-completion dates per cohort, module, and lesson."
        table="pacing_schedules"
        live={pacingSchedulesList.live}
        rows={pacingSchedulesList.rows}
        columns={[
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Module', get: (r) => idShort(r.module_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Releases', get: (r) => dDate(r.release_date) },
          { label: 'Target completion', get: (r) => dDate(r.target_completion_date) },
          { label: 'Locked', get: (r) => boolYN(r.is_locked) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// LEARNER RECORDS — staff-held records about learners: emergency contacts,
// guardian consents, minor profiles, minor consent guardrails.
// (lms.learner_profiles itself renders in Learner Tracking on the admin
// side, and as the profile panel on the portal Learn page.)
// ============================================================================

export function LearnerRecordsSurface() {
  const emergencyContactsList = useLmsList('/api/admin/lms/emergency_contacts?limit=200');
  const guardianConsentsList = useLmsList('/api/admin/lms/guardian_consents?limit=200');
  const minorProfilesList = useLmsList('/api/admin/lms/minor_profiles?limit=200');
  const minorConsentGuardrailsList = useLmsList('/api/admin/lms/minor_consent_guardrails?limit=200');
  const stats = [
    { label: 'Emergency contacts', value: dash, sub: 'lms.emergency_contacts · API pending' },
    { label: 'Guardian consents', value: dash, sub: 'lms.guardian_consents · API pending' },
    { label: 'Minor profiles', value: dash, sub: 'lms.minor_profiles · API pending' },
    { label: 'Consent guardrails', value: dash, sub: 'lms.minor_consent_guardrails · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Staff-held records that sit behind a learner: who to call in an emergency, and — for minor
        learners — the guardian consent chain. Learner profiles themselves (lms.learner_profiles)
        render in Learner Tracking on the admin side, and as the learner&apos;s own profile panel on
        the portal Learn page.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Emergency Contacts"
        description="Emergency contacts held for each learner, primary contact first-class."
        table="emergency_contacts"
        live={emergencyContactsList.live}
        rows={emergencyContactsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Contact', get: (r) => s(r.contact_name) },
          { label: 'Relationship', get: (r) => s(r.relationship) },
          { label: 'Phone', get: (r) => s(r.phone) },
          { label: 'Email', get: (r) => s(r.email) },
          { label: 'Primary', get: (r) => boolYN(r.is_primary) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Guardian Consents"
        description="Consent records granted by guardians for minor learners — type, state, and expiry."
        table="guardian_consents"
        live={guardianConsentsList.live}
        rows={guardianConsentsList.rows}
        columns={[
          { label: 'Minor', get: (r) => idShort(r.minor_user_id) },
          { label: 'Guardian', get: (r) => idShort(r.guardian_user_id) },
          { label: 'Type', get: (r) => s(r.consent_type) },
          { label: 'Status', get: (r) => s(r.consent_status) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Expires', get: (r) => dDate(r.expires_at) },
          { label: 'Revoked', get: (r) => dDateTime(r.revoked_at) },
          { label: 'Signature ref', get: (r) => trunc(r.signature_reference, 40) },
        ]}
      />

      <LmsTableSection
        title="Minor Profiles"
        description="Profiles of minor learners — date of birth and the responsible guardian."
        table="minor_profiles"
        live={minorProfilesList.live}
        rows={minorProfilesList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Date of birth', get: (r) => dDate(r.date_of_birth) },
          { label: 'Guardian', get: (r) => s(r.guardian_name) },
          { label: 'Relationship', get: (r) => s(r.guardian_relationship) },
          { label: 'Guardian email', get: (r) => s(r.guardian_email) },
          { label: 'Guardian phone', get: (r) => s(r.guardian_phone) },
          { label: 'Consent captured', get: (r) => dDateTime(r.consent_captured_at) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Minor Consent Guardrails"
        description="The guardrail record per minor learner — signed consent state, expiry, and revocation."
        table="minor_consent_guardrails"
        live={minorConsentGuardrailsList.live}
        rows={minorConsentGuardrailsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Guardian', get: (r) => s(r.guardian_name) },
          { label: 'Relationship', get: (r) => s(r.guardian_relationship) },
          { label: 'Guardian email', get: (r) => s(r.guardian_email) },
          { label: 'Consent', get: (r) => s(r.consent_status) },
          { label: 'Signed', get: (r) => dDateTime(r.signed_at) },
          { label: 'Expires', get: (r) => dDate(r.expires_at) },
          { label: 'Revoked', get: (r) => dDateTime(r.revoked_at) },
          { label: 'Revoke reason', get: (r) => trunc(r.revoke_reason, 50) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// PORTAL — the learner-facing home of lms.learner_profiles, mounted on the
// customer portal's Learn page. Data arrives via /api/customer/learn, which
// reads the signed-in learner's own profile row (identity = auth user id).
// ============================================================================

export interface LearnerProfileData {
  preferredName: string | null;
  pronouns: string | null;
  bio: string | null;
  avatarUrl: string | null;
  timezone: string | null;
  languagePreference: string | null;
  educationLevel: string | null;
  employmentStatus: string | null;
  careerGoals: string | null;
  marketingOptIn: boolean | null;
  updatedAt: string | null;
}

export function LearnerProfilePortalPanel({ profile }: { profile: LearnerProfileData | null }) {
  const fields: { label: string; value: string }[] = [
    { label: 'Preferred name', value: s(profile?.preferredName) },
    { label: 'Pronouns', value: s(profile?.pronouns) },
    { label: 'Timezone', value: s(profile?.timezone) },
    { label: 'Language', value: s(profile?.languagePreference) },
    { label: 'Education level', value: s(profile?.educationLevel) },
    { label: 'Employment status', value: s(profile?.employmentStatus) },
    { label: 'Career goals', value: s(profile?.careerGoals) },
    {
      label: 'Program updates',
      value: profile ? boolYN(profile.marketingOptIn) : dash,
    },
    { label: 'Last updated', value: profile ? dDate(profile.updatedAt) : dash },
  ];

  return (
    <section aria-label="Learner profile" className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-[15px] font-semibold text-foreground">Learner profile</h2>
        <span className="shrink-0 rounded bg-muted/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          lms.learner_profiles
        </span>
      </div>
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        {!profile && (
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            No learner profile on file yet. When your profile is created it will appear here — the
            name you go by, your goals, and your learning preferences.
          </p>
        )}
        {profile?.bio && (
          <p className="mb-5 text-[13.5px] leading-relaxed text-foreground">{profile.bio}</p>
        )}
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((f) => (
            <div key={f.label}>
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                {f.label}
              </dt>
              <dd className="mt-1 text-[13.5px] text-foreground">{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
