import { pgQueryStrict } from "@/lib/pg";

// ============================================================================
// lib/lms/pinned.ts — pinned-version serving for enrolled learners.
//
// An enrollment pins the course version that was current when the learner
// enrolled (lms.enrollments.course_version_id, NOT NULL by schema): the
// learner bought THAT curriculum. Learner-facing content — modules,
// lessons, content blocks — is therefore served from the pinned version's
// content_snapshot (lms.course_versions), never from the live tables: a
// republish mints a new version for NEW enrollees and must not rewrite a
// pinned learner's course mid-flight.
//
// Verified break this closes (Track 4, 2026-10-25): after a course was
// republished as v2, a learner whose enrollment pinned v1 was served the
// v2 lesson title and body by /api/customer/learn/lesson and the v2
// sections by /api/courses — the loaders read the live tables and no
// serving surface honoured the pin.
//
// Snapshot shape (written by the admin publish bridge,
// POST /api/admin/lms/publish): full row copies —
//   { course: {...}, modules: [...], lessons: [...], blocks: [...],
//     publishedAt }
// Row ids are the live ids, so progress rows keyed by lesson id join
// unchanged. Quizzes and assignments are NOT part of the snapshot; they
// keep serving live (they are not versioned content).
//
// All reads here are strict (pgQueryStrict): a failed read throws to the
// caller's error surface instead of collapsing into an empty classroom.
// ============================================================================

export interface PinnedVersion {
  versionId: string;
  course: Record<string, any>;
  modules: Record<string, any>[];
  lessons: Record<string, any>[];
  blocks: Record<string, any>[];
}

const ACTIVE_ENROLLMENT = `status NOT IN ('dropped', 'withdrawn', 'cancelled')`;

function shape(versionId: string, snap: unknown): PinnedVersion | null {
  if (!snap || typeof snap !== "object") return null;
  const s = snap as Record<string, any>;
  return {
    versionId,
    course: (s.course ?? {}) as Record<string, any>,
    modules: Array.isArray(s.modules) ? (s.modules as Record<string, any>[]) : [],
    lessons: Array.isArray(s.lessons) ? (s.lessons as Record<string, any>[]) : [],
    blocks: Array.isArray(s.blocks) ? (s.blocks as Record<string, any>[]) : [],
  };
}

/** Load one version's snapshot by version id (the enrollment's pin). */
export async function pinnedVersionById(
  versionId: string,
): Promise<PinnedVersion | null> {
  const rows = await pgQueryStrict<{ id: string; content_snapshot: unknown }>(
    `SELECT id::text AS id, content_snapshot
       FROM lms.course_versions
      WHERE id = $1::uuid
      LIMIT 1`,
    [versionId],
  );
  return rows[0] ? shape(rows[0].id, rows[0].content_snapshot) : null;
}

/** The pinned version for a learner's active enrollment in a course. */
export async function pinnedVersionForEnrollment(
  learnerUserId: string,
  courseId: string,
): Promise<PinnedVersion | null> {
  const rows = await pgQueryStrict<{ version_id: string; content_snapshot: unknown }>(
    `SELECT e.course_version_id::text AS version_id, v.content_snapshot
       FROM lms.enrollments e
       JOIN lms.course_versions v ON v.id = e.course_version_id
      WHERE e.learner_user_id = $1 AND e.course_id = $2::uuid
        AND e.${ACTIVE_ENROLLMENT}
      ORDER BY e.enrolled_at ASC
      LIMIT 1`,
    [learnerUserId, courseId],
  );
  return rows[0] ? shape(rows[0].version_id, rows[0].content_snapshot) : null;
}

/** Curriculum order, matching the live loaders' ORDER BY sort_order, title. */
export function byCurriculumOrder<T extends Record<string, any>>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) ||
      String(a.title ?? "").localeCompare(String(b.title ?? "")),
  );
}

/** Block order, matching the live loaders' ORDER BY sort_order, created_at. */
export function byBlockOrder<T extends Record<string, any>>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) ||
      String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
  );
}
