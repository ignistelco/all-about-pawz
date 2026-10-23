'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 4 — Assessment, Grading & Feedback surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns, standing in the shell now;
// hooks/APIs spin up fast later (after courses are authored). A component
// standing ready with an honest state is COMPLETE — it never shows demo
// data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 4 (17 tables). The reporting homes for quizzes, grade book,
// question bank, and learner feedback already live in
// LmsReportingSurfaces.tsx (Quiz Reporting + Learner Feedback) and are
// NOT rebuilt here — this file builds the assessment authoring /
// management side, the grading workflow + configuration side, the
// submissions side, and the portal homes the map marked missing.
//
// Read status today:
//   LIVE — assignments ride the existing /api/admin/lms/assignments route
//   (the same adminList pattern as the reporting surfaces). Everything
//   else renders its real column structure with a standing-ready state
//   until its read API lands.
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

function pair(a: any, b: any): string {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return dash;
  return `${s(a)} / ${s(b)}`;
}

function fileCount(v: any): string {
  return Array.isArray(v) ? String(v.length) : dash;
}

function bytesFmt(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  if (Number.isNaN(n)) return s(v);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function minutesFmt(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `${n} min`;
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

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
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

// ============================================================================
// GRADING QUEUE — submission reviews, the grading workflow behind them,
// and the grading configuration (scales + grade book categories).
// The submitted artifacts themselves live in the Artifact Submissions tab.
// ============================================================================

export function GradingQueueSurface() {
  const submissionReviewsList = useLmsList('/api/admin/lms/submission_reviews?limit=200');
  const gradingWorkflowList = useLmsList('/api/admin/lms/grading_workflow?limit=200');
  const gradingScalesList = useLmsList('/api/admin/lms/grading_scales?limit=200');
  const gradeBookCategoriesList = useLmsList('/api/admin/lms/grade_book_categories?limit=200');
  const stats = [
    { label: 'Awaiting review', value: dash, sub: 'lms.submission_reviews · API pending' },
    { label: 'In workflow', value: dash, sub: 'lms.grading_workflow · API pending' },
    { label: 'Grading scales', value: dash, sub: 'lms.grading_scales · API pending' },
    { label: 'Grade categories', value: dash, sub: 'lms.grade_book_categories · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Where submitted work gets graded: instructor reviews, the marking workflow behind each review
        (marker, moderator, blind marking), and the configuration grading runs on — scales and the
        grade book&apos;s weighted categories. The learner-submitted artifacts themselves are listed
        under Artifact Submissions.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Submission Reviews"
        description="Instructor reviews of submissions — the grading queue itself, with scores, rubric breakdowns, and release state."
        table="submission_reviews"
        live={submissionReviewsList.live}
        rows={submissionReviewsList.rows}
        columns={[
          { label: 'Submission', get: (r) => idShort(r.submission_id) },
          { label: 'Reviewer', get: (r) => idShort(r.reviewer_user_id) },
          { label: 'Type', get: (r) => s(r.review_type) },
          { label: 'Status', get: (r) => s(r.review_status) },
          { label: 'Score', get: (r) => pair(r.score, r.max_score), right: true },
          { label: 'AI Assisted', get: (r) => boolYN(r.is_ai_assisted) },
          { label: 'Released', get: (r) => boolYN(r.is_released_to_learner) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Grading Workflow"
        description="Per-submission marking state — assigned marker, moderator, stage, and blind-marking flag."
        table="grading_workflow"
        live={gradingWorkflowList.live}
        rows={gradingWorkflowList.rows}
        columns={[
          { label: 'Submission', get: (r) => idShort(r.submission_id) },
          { label: 'Stage', get: (r) => s(r.stage) },
          { label: 'Marker', get: (r) => idShort(r.assigned_marker_id) },
          { label: 'Moderator', get: (r) => idShort(r.moderator_id) },
          { label: 'Blind Marking', get: (r) => boolYN(r.is_blind_marking) },
          { label: 'Marker Notes', get: (r) => trunc(r.marker_notes, 60) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Grading Scales"
        description="Scale definitions (letter bands, percentage bands) courses grade against; a row with no course is the academy default."
        table="grading_scales"
        live={gradingScalesList.live}
        rows={gradingScalesList.rows}
        columns={[
          { label: 'Scale', get: (r) => s(r.scale_name) },
          { label: 'Type', get: (r) => s(r.scale_type) },
          { label: 'Course', get: (r) => (r.course_id ? idShort(r.course_id) : 'All courses') },
          { label: 'Default', get: (r) => boolYN(r.is_default) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Grade Book Categories"
        description="The weighted categories the grade book rolls up by, per course — weights, drop-lowest rules, active state."
        table="grade_book_categories"
        live={gradeBookCategoriesList.live}
        rows={gradeBookCategoriesList.rows}
        panelOf="grade_book"
        columns={[
          { label: 'Category', get: (r) => s(r.category_name) },
          { label: 'Type', get: (r) => s(r.category_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Weight %', get: (r) => s(r.weight_percent), right: true },
          { label: 'Drop Lowest', get: (r) => s(r.drop_lowest), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// QUIZ AUTHORING (Quiz Bank tab) — the authoring/management side of
// assessment. Quiz definitions, questions, settings, and attempt reporting
// live in Quiz Reporting (LmsReportingSurfaces) and are not rebuilt here.
// ============================================================================

export function QuizAuthoringSurface() {
  const questionVariantsList = useLmsList('/api/admin/lms/question_variants?limit=200');
  const oralPracticalAssessmentsList = useLmsList('/api/admin/lms/oral_practical_assessments?limit=200');
  const assignments = useLmsList('/api/admin/lms/assignments?limit=200');
  const courseTitles = useCourseTitles();
  const courseName = (r: Row) => courseTitles[String(r.course_id)] || idShort(r.course_id);

  const aRows = assignments.live ? assignments.rows ?? [] : [];
  const publishedCount = aRows.filter((r) => r.is_published).length;

  const stats = assignments.live
    ? [
        { label: 'Assignments', value: String(aRows.length), sub: 'lms.assignments · live read' },
        { label: 'Published', value: String(publishedCount), sub: 'is_published = true' },
        { label: 'Question variants', value: dash, sub: 'lms.question_variants · API pending' },
        { label: 'Practical assessments', value: dash, sub: 'lms.oral_practical_assessments · API pending' },
      ]
    : [
        { label: 'Assignments', value: dash, sub: 'lms.assignments · API pending' },
        { label: 'Published', value: dash, sub: 'lms.assignments · API pending' },
        { label: 'Question variants', value: dash, sub: 'lms.question_variants · API pending' },
        { label: 'Practical assessments', value: dash, sub: 'lms.oral_practical_assessments · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The authoring side of assessment: the assignments set for learners, the question variants behind
        the question bank, and oral/practical assessments. Quiz definitions, questions, settings, and
        attempt reporting stand in Quiz Reporting.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Assignments"
        description="Assignments set for learners — course, type, submission rules, due date, publish state. Reads live from the existing LMS API."
        table="assignments"
        live={assignments.live}
        rows={assignments.rows}
        columns={[
          { label: 'Assignment', get: (r) => trunc(r.title, 50) },
          { label: 'Course', get: courseName },
          { label: 'Type', get: (r) => s(r.assignment_type) },
          { label: 'Submission', get: (r) => s(r.submission_type) },
          { label: 'Due', get: (r) => dDateTime(r.due_date) },
          { label: 'AI Drafted', get: (r) => boolYN(r.is_ai_drafted) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
        ]}
      />

      <LmsTableSection
        title="Question Variants"
        description="Alternate wordings of bank questions — variant text, answer options, and the correct answer, AI-generated or authored."
        table="question_variants"
        live={questionVariantsList.live}
        rows={questionVariantsList.rows}
        panelOf="question_bank"
        columns={[
          { label: 'Question', get: (r) => idShort(r.question_id) },
          { label: 'Variant', get: (r) => trunc(r.variant_text, 70) },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Oral & Practical Assessments"
        description="Hands-on skills evaluations — assessor, rubric scores, pass state, and the session recording."
        table="oral_practical_assessments"
        live={oralPracticalAssessmentsList.live}
        rows={oralPracticalAssessmentsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: courseName },
          { label: 'Date', get: (r) => dDateTime(r.assessment_date) },
          { label: 'Assessor', get: (r) => idShort(r.assessor_user_id) },
          { label: 'Score', get: (r) => pair(r.overall_score, r.max_score), right: true },
          { label: 'Passed', get: (r) => boolYN(r.is_passed) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// RUBRICS — rubrics and the criteria inside them.
// ============================================================================

export function RubricsSurface() {
  const rubricsList = useLmsList('/api/admin/lms/rubrics?limit=200');
  const rubricCriteriaList = useLmsList('/api/admin/lms/rubric_criteria?limit=200');
  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Grading rubrics and the criteria rows inside each one — the standards submissions and practical
        assessments are marked against.
      </SurfaceIntro>

      <LmsTableSection
        title="Rubrics"
        description="Rubric definitions — title, type, max points, competency-based flag."
        table="rubrics"
        live={rubricsList.live}
        rows={rubricsList.rows}
        columns={[
          { label: 'Rubric', get: (r) => trunc(r.title, 50) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Type', get: (r) => s(r.rubric_type) },
          { label: 'Max Points', get: (r) => s(r.max_points), right: true },
          { label: 'Competency Based', get: (r) => boolYN(r.is_competency_based) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Rubric Criteria"
        description="The criteria inside a rubric — label, description, order, max points, performance levels."
        table="rubric_criteria"
        live={rubricCriteriaList.live}
        rows={rubricCriteriaList.rows}
        panelOf="rubrics"
        columns={[
          { label: 'Rubric', get: (r) => idShort(r.rubric_id) },
          { label: 'Criterion', get: (r) => s(r.criterion_label) },
          { label: 'Description', get: (r) => trunc(r.criterion_description, 60) },
          { label: 'Max Points', get: (r) => s(r.max_points), right: true },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />
    </div>
  );
}

// ============================================================================
// ARTIFACT SUBMISSIONS — learner-submitted work, its attachments, and the
// storage records behind the files.
// ============================================================================

export function SubmissionsSurface() {
  const artifactSubmissionsList = useLmsList('/api/admin/lms/artifact_submissions?limit=200');
  const submissionAttachmentsList = useLmsList('/api/admin/lms/submission_attachments?limit=200');
  const submissionStorageList = useLmsList('/api/admin/lms/submission_storage?limit=200');
  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Work learners submit against assignments: the submission records, the files attached to them,
        and the storage records behind those files. Reviews of these submissions stand in the
        Grading Queue.
      </SurfaceIntro>

      <LmsTableSection
        title="Artifact Submissions"
        description="Learner-submitted work artifacts (files and evidence) awaiting or past review."
        table="artifact_submissions"
        live={artifactSubmissionsList.live}
        rows={artifactSubmissionsList.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Assignment', get: (r) => idShort(r.assignment_id) },
          { label: 'Submitted', get: (r) => dDateTime(r.submitted_at) },
          { label: 'Files', get: (r) => fileCount(r.file_urls), right: true },
          { label: 'Late', get: (r) => boolYN(r.is_late) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Submission Attachments"
        description="Files attached to a submission — name, type, size, and where they live in the media library."
        table="submission_attachments"
        live={submissionAttachmentsList.live}
        rows={submissionAttachmentsList.rows}
        panelOf="artifact_submissions"
        columns={[
          { label: 'Submission', get: (r) => idShort(r.submission_id) },
          { label: 'File', get: (r) => trunc(r.file_name, 40) },
          { label: 'Type', get: (r) => s(r.file_type) },
          { label: 'Size', get: (r) => bytesFmt(r.file_size_bytes), right: true },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Added', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Submission Storage"
        description="Storage records for submission files — path, MIME type, checksum, upload time."
        table="submission_storage"
        live={submissionStorageList.live}
        rows={submissionStorageList.rows}
        panelOf="artifact_submissions"
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'File', get: (r) => trunc(r.file_name, 40) },
          { label: 'Path', get: (r) => trunc(r.storage_path, 50) },
          { label: 'MIME', get: (r) => s(r.mime_type) },
          { label: 'Size', get: (r) => bytesFmt(r.file_size_bytes), right: true },
          { label: 'Uploaded', get: (r) => dDateTime(r.uploaded_at) },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------ portal pieces

function PortalPanelShell({
  label,
  intro,
  children,
}: {
  label: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">{label}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{intro}</p>
      </div>
      {children}
    </section>
  );
}

function PortalTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
  emptyText,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  /** Honest empty copy for a live table with no rows yet. */
  emptyText?: string;
  panelOf?: string;
}) {
  return (
    <div className={panelOf ? 'space-y-2.5 border-l-2 border-muted pl-4' : 'space-y-2.5'}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <span className="shrink-0 rounded bg-muted/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border">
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
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t">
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
            {live && (rows === null || rows === undefined || rows.length === 0) && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  {emptyText ?? `No records in lms.${table} yet.`}
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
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

// ============================================================================
// PORTAL — My Quizzes: the learner-side quiz surface (take a quiz) and the
// learner's own attempts and results.
// ============================================================================

export function QuizzesPortalPanel() {
  return (
    <PortalPanelShell
      label="My quizzes"
      intro="Quizzes in your courses and your own attempts and results. Graded attempts show your score and pass state as soon as results are released."
    >
      <PortalTableSection
        title="Quizzes"
        description="Quizzes attached to your courses and lessons — type, time limit, attempts allowed, and the passing score."
        table="quizzes"
        live={false}
        emptyText="No quizzes in your courses yet."
        columns={[
          { label: 'Quiz', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.quiz_type) },
          { label: 'Time Limit', get: (r) => minutesFmt(r.time_limit_minutes) },
          { label: 'Max Attempts', get: (r) => s(r.max_attempts), right: true },
          { label: 'Passing Score', get: (r) => s(r.passing_score), right: true },
          { label: 'Opens', get: (r) => dDate(r.available_from) },
        ]}
      />

      <PortalTableSection
        title="My Quiz Attempts"
        description="Every attempt you have made — score, result, and whether a human verified the grading."
        table="quiz_attempts"
        live={false}
        emptyText="No quiz attempts yet — your results will appear here."
        columns={[
          { label: 'Quiz', get: (r) => idShort(r.quiz_id) },
          { label: 'Attempt', get: (r) => s(r.attempt_number), right: true },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Score', get: (r) => pair(r.score, r.max_score), right: true },
          { label: 'Result', get: (r) => pct(r.percentage), right: true },
          { label: 'Passed', get: (r) => boolYN(r.is_passed) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — My Assignments: assignments set for the learner, the work they
// submitted against them, and their practical assessment results.
// ============================================================================

export interface HomeSubmissionData {
  id: string;
  assignmentTitle: string | null;
  courseTitle: string | null;
  submittedAt: string | null;
  isLate: boolean;
  status: string | null;
  fileCount: number;
}

export function AssignmentsPortalPanel({
  submissions,
}: {
  submissions?: HomeSubmissionData[];
} = {}) {
  const submissionRows = (submissions ?? []) as unknown as Row[];
  return (
    <PortalPanelShell
      label="My assignments"
      intro="The assignments set in your courses, the work you have submitted against them, and your hands-on practical assessment results."
    >
      <PortalTableSection
        title="Assignments"
        description="Assignments in your courses — what to submit, how, and when it is due."
        table="assignments"
        live={false}
        emptyText="No assignments set yet."
        columns={[
          { label: 'Assignment', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.assignment_type) },
          { label: 'Submission', get: (r) => s(r.submission_type) },
          { label: 'Due', get: (r) => dDateTime(r.due_date) },
          { label: 'Late Allowed', get: (r) => boolYN(r.late_submission_allowed) },
        ]}
      />

      <PortalTableSection
        title="My Submissions"
        description="Work you have submitted — when it went in, whether it was late, and its review status."
        table="artifact_submissions"
        live
        rows={submissionRows}
        emptyText="Nothing submitted yet — your submissions will appear here."
        columns={[
          { label: 'Assignment', get: (r) => trunc(r.assignmentTitle, 50) },
          { label: 'Course', get: (r) => trunc(r.courseTitle, 40) },
          { label: 'Submitted', get: (r) => dDateTime(r.submittedAt) },
          { label: 'Files', get: (r) => s(r.fileCount), right: true },
          { label: 'Late', get: (r) => boolYN(r.isLate) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <PortalTableSection
        title="Practical Assessments"
        description="Your oral and hands-on practical results — score, pass state, and assessor feedback."
        table="oral_practical_assessments"
        live={false}
        emptyText="No practical assessments recorded yet."
        columns={[
          { label: 'Date', get: (r) => dDateTime(r.assessment_date) },
          { label: 'Score', get: (r) => pair(r.overall_score, r.max_score), right: true },
          { label: 'Passed', get: (r) => boolYN(r.is_passed) },
          { label: 'Feedback', get: (r) => trunc(r.feedback_notes, 70) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — Reviews & Peer Feedback: the learner's own course reviews
// (write-a-review home), their peer-review inbox, and feedback given.
// ============================================================================

export function ReviewsPortalPanel() {
  return (
    <PortalPanelShell
      label="Reviews & peer feedback"
      intro="Your course reviews, the peer reviews assigned to you, and the feedback you give fellow learners. Reviews you write are moderated before they publish."
    >
      <PortalTableSection
        title="My Course Reviews"
        description="Reviews you have written for your courses — rating, text, and publication state."
        table="course_reviews"
        live={false}
        emptyText="You have not reviewed a course yet."
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Rating', get: (r) => `${s(r.rating)} / 5`, right: true },
          { label: 'Review', get: (r) => trunc(r.review_text, 70) },
          { label: 'Moderation', get: (r) => s(r.moderation_status) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Written', get: (r) => dDate(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="Peer Review Inbox"
        description="Fellow learners' work assigned to you for peer review — due dates and completion state."
        table="peer_review_assignments"
        live={false}
        emptyText="No peer reviews assigned to you right now."
        columns={[
          { label: 'Assignment', get: (r) => idShort(r.assignment_id) },
          { label: 'Reviewee', get: (r) => idShort(r.reviewee_user_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Due', get: (r) => dDateTime(r.due_date) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
        ]}
      />

      <PortalTableSection
        title="Peer Feedback Given"
        description="Feedback you have given on fellow learners' submissions."
        table="peer_feedback"
        live={false}
        emptyText="You have not given peer feedback yet."
        columns={[
          { label: 'Submission', get: (r) => idShort(r.submission_id) },
          { label: 'Rating', get: (r) => (r.rating === null || r.rating === undefined ? dash : `${s(r.rating)} / 5`), right: true },
          { label: 'Feedback', get: (r) => trunc(r.feedback_text, 70) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Given', get: (r) => dDate(r.created_at) },
        ]}
      />
    </PortalPanelShell>
  );
}
