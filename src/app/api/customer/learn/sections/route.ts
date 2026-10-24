import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { TENANT_ID } from "@/lib/crm/enterprise";

// ============================================================================
// /api/customer/learn/sections?section=<key> — the data behind the pages
// that support the classroom canvas components (Customer Portal Tree
// §6.16). The canvas carries the components; these are their pages: one
// learner-scoped section per dock destination (Lessons, Assignments,
// Grades, Notes, Books, Calendar, Messages, Files, Notebook, Media,
// Meet, Share).
//
// Every query is scoped to the signed-in learner at the SQL level:
// personal rows by the learner's user id, course content by the
// learner's OWN enrollment course ids — never a whole table filtered
// in memory. The lms schema is read with schema-qualified SQL via the
// pg pool (PostgREST exposes only `public`). Every column referenced
// here was verified against the live lms schema.
//
// Honest by construction: a section with no rows returns an empty list
// and the page renders the real empty state — never sample content.
// Fields a table doesn't carry come back null, and the pages label
// only what the record actually says.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

const str = (v: unknown): string | null => (v == null ? null : String(v));

const SECTIONS = [
  "lessons",
  "assignments",
  "quizzes",
  "grades",
  "notes",
  "notebook",
  "books",
  "calendar",
  "messages",
  "files",
  "media",
  "meet",
  "share",
] as const;

type Section = (typeof SECTIONS)[number];

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const section = String(req.nextUrl.searchParams.get("section") || "") as Section;
    if (!SECTIONS.includes(section)) {
      return noStore({ error: "unknown_section" }, 400);
    }

    const userId = user.authUserId;

    // The learner's own enrollment course ids — the scope for all
    // course-content sections.
    const enrollmentRows = await pgQuery<{ course_id: string }>(
      `SELECT DISTINCT course_id FROM lms.enrollments
        WHERE learner_user_id = $1 AND status NOT IN ('dropped', 'withdrawn', 'cancelled')`,
      [userId],
    );
    const courseIds = enrollmentRows.map((r) => String(r.course_id));

    switch (section) {
      case "lessons": {
        if (!courseIds.length) return noStore({ section, lessons: [] });
        const rows = await pgQuery<Record<string, any>>(
          `SELECT l.id, l.title, l.lesson_type, l.estimated_minutes, l.sort_order,
                  m.title AS module_title, m.sort_order AS module_order,
                  c.id AS course_id, c.title AS course_title,
                  lp.status AS my_status, lp.progress_percentage AS my_progress,
                  lp.completed_at AS my_completed_at
             FROM lms.lessons l
             JOIN lms.modules m ON m.id = l.module_id
             JOIN lms.courses c ON c.id = m.course_id
             LEFT JOIN lms.lesson_progress lp
               ON lp.lesson_id = l.id AND lp.learner_user_id = $1
            WHERE l.is_published AND m.is_published AND c.id = ANY($2::uuid[])
            ORDER BY c.title, m.sort_order, l.sort_order
            LIMIT 400`,
          [userId, courseIds],
        );
        return noStore({
          section,
          lessons: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            lessonType: str(r.lesson_type),
            durationMinutes: r.estimated_minutes == null ? null : num(r.estimated_minutes),
            moduleTitle: str(r.module_title),
            courseId: String(r.course_id),
            courseTitle: str(r.course_title) ?? "",
            myStatus: str(r.my_status),
            myProgress: r.my_progress == null ? null : num(r.my_progress),
            myCompletedAt: iso(r.my_completed_at),
          })),
        });
      }

      case "assignments": {
        if (!courseIds.length) return noStore({ section, assignments: [] });
        const rows = await pgQuery<Record<string, any>>(
          `SELECT a.id, a.title, a.instructions, a.assignment_type,
                  a.submission_type, a.due_date, a.late_submission_allowed,
                  c.id AS course_id, c.title AS course_title,
                  s.id AS submission_id, s.status AS submission_status,
                  s.submitted_at AS submitted_at, s.is_late AS submission_is_late,
                  s.text_content AS submission_text
             FROM lms.assignments a
             JOIN lms.courses c ON c.id = a.course_id
             LEFT JOIN lms.artifact_submissions s
               ON s.assignment_id = a.id AND s.learner_user_id = $1
            WHERE a.is_published AND a.course_id = ANY($2::uuid[])
            ORDER BY a.due_date ASC NULLS LAST, c.title, a.title
            LIMIT 200`,
          [userId, courseIds],
        );
        return noStore({
          section,
          assignments: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            instructions: str(r.instructions),
            assignmentType: str(r.assignment_type),
            submissionType: str(r.submission_type),
            dueDate: iso(r.due_date),
            lateSubmissionAllowed: Boolean(r.late_submission_allowed),
            courseId: String(r.course_id),
            courseTitle: str(r.course_title) ?? "",
            submission: r.submission_id
              ? {
                  id: String(r.submission_id),
                  status: str(r.submission_status),
                  submittedAt: iso(r.submitted_at),
                  isLate: Boolean(r.submission_is_late),
                  hasText: Boolean(str(r.submission_text)),
                }
              : null,
          })),
        });
      }

      case "quizzes": {
        if (!courseIds.length) return noStore({ section, quizzes: [] });
        const rows = await pgQuery<Record<string, any>>(
          `SELECT q.id, q.title, q.instructions, q.passing_score,
                  q.time_limit_minutes, q.max_attempts,
                  c.id AS course_id, c.title AS course_title,
                  (SELECT count(*)::int FROM lms.quiz_attempts qa
                    WHERE qa.quiz_id = q.id AND qa.learner_user_id = $1) AS my_attempts,
                  (SELECT max(qa.score) FROM lms.quiz_attempts qa
                    WHERE qa.quiz_id = q.id AND qa.learner_user_id = $1) AS my_best_score,
                  (SELECT max(qa.max_score) FROM lms.quiz_attempts qa
                    WHERE qa.quiz_id = q.id AND qa.learner_user_id = $1) AS my_best_max
             FROM lms.quizzes q
             JOIN lms.courses c ON c.id = q.course_id
            WHERE q.is_published AND q.course_id = ANY($2::uuid[])
            ORDER BY c.title, q.title
            LIMIT 200`,
          [userId, courseIds],
        );
        return noStore({
          section,
          quizzes: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            instructions: str(r.instructions),
            passingScore: r.passing_score == null ? null : num(r.passing_score),
            timeLimitMinutes: r.time_limit_minutes == null ? null : num(r.time_limit_minutes),
            maxAttempts: r.max_attempts == null ? null : num(r.max_attempts),
            courseId: String(r.course_id),
            courseTitle: str(r.course_title) ?? "",
            myAttempts: num(r.my_attempts),
            myBestScore: r.my_best_score == null ? null : num(r.my_best_score),
            myBestMax: r.my_best_max == null ? null : num(r.my_best_max),
          })),
        });
      }

      case "grades": {
        // grade_book carries score/max_score per item for the learner;
        // a percentage exists only as the ratio of the two, and only
        // released grades belong in front of the learner. Instructor
        // feedback has no column of its own — it lives in the row's
        // metadata jsonb under "feedback" when a grader records it, and
        // is returned as-is (null when nobody wrote any).
        //
        // The completion counts come from the assignment side of the
        // LMS, not from grade_book: completed = the learner's own
        // turned-in submissions, late = submissions flagged is_late or
        // turned in after the assignment's due date, missing =
        // published assignments in the learner's courses whose due
        // date has passed with no turned-in submission.
        const [rows, submissionStats, missingRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT g.id, g.category, g.item_name, g.score, g.max_score,
                    g.weight, g.created_at, g.course_id,
                    g.metadata->>'feedback' AS feedback,
                    c.title AS course_title
               FROM lms.grade_book g
               LEFT JOIN lms.courses c ON c.id = g.course_id
              WHERE g.learner_user_id = $1 AND g.is_released
              ORDER BY g.created_at DESC
              LIMIT 200`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT count(*)::int AS completed_count,
                    count(*) FILTER (
                      WHERE s.is_late
                         OR (a.due_date IS NOT NULL AND s.submitted_at > a.due_date)
                    )::int AS late_count
               FROM lms.artifact_submissions s
               LEFT JOIN lms.assignments a ON a.id = s.assignment_id
              WHERE s.learner_user_id = $1 AND s.status <> 'draft'`,
            [userId],
          ),
          courseIds.length
            ? pgQuery<Record<string, any>>(
                `SELECT count(*)::int AS missing_count
                   FROM lms.assignments a
                  WHERE a.is_published AND a.course_id = ANY($1::uuid[])
                    AND a.due_date IS NOT NULL AND a.due_date < now()
                    AND NOT EXISTS (
                      SELECT 1 FROM lms.artifact_submissions s
                       WHERE s.assignment_id = a.id
                         AND s.learner_user_id = $2
                         AND s.status <> 'draft'
                    )`,
                [courseIds, userId],
              )
            : Promise.resolve([{ missing_count: 0 }] as Record<string, any>[]),
        ]);
        const pct = (r: Record<string, any>): number | null =>
          r.score != null && r.max_score != null && num(r.max_score) > 0
            ? Math.round((num(r.score) / num(r.max_score)) * 1000) / 10
            : null;
        const graded = rows.filter((r) => pct(r) != null);
        const average =
          graded.length > 0
            ? graded.reduce((acc, r) => acc + (pct(r) ?? 0), 0) / graded.length
            : null;
        // Per-course ("subject") performance from the same released rows.
        const byCourse = new Map<string, { pcts: number[]; count: number }>();
        for (const r of rows) {
          const key = str(r.course_title) ?? "Course";
          const entry = byCourse.get(key) ?? { pcts: [], count: 0 };
          entry.count += 1;
          const p = pct(r);
          if (p != null) entry.pcts.push(p);
          byCourse.set(key, entry);
        }
        const subjectPerformance = [...byCourse.entries()]
          .map(([courseTitle, entry]) => ({
            courseTitle,
            gradedCount: entry.count,
            averagePercentage:
              entry.pcts.length > 0
                ? Math.round((entry.pcts.reduce((a, b) => a + b, 0) / entry.pcts.length) * 10) / 10
                : null,
          }))
          .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle));
        const subjects = subjectPerformance.map((s) => s.courseTitle);
        const gradeRows = rows.map((r) => ({
          id: String(r.id),
          itemType: str(r.category),
          title: str(r.item_name) ?? "",
          courseId: r.course_id ? String(r.course_id) : null,
          courseTitle: str(r.course_title),
          score: r.score == null ? null : num(r.score),
          maxScore: r.max_score == null ? null : num(r.max_score),
          percentage: pct(r),
          letterGrade: null,
          // Every row here passed the is_released filter, so "released"
          // is the row's real state, not a placeholder.
          status: "released",
          feedback: str(r.feedback),
          dueAt: null,
          submittedAt: null,
          gradedAt: iso(r.created_at),
        }));
        return noStore({
          section,
          summary: {
            gradedCount: graded.length,
            completedCount: num(submissionStats[0]?.completed_count),
            averagePercentage: average == null ? null : Math.round(average * 10) / 10,
            highestPercentage: graded.length > 0 ? Math.max(...graded.map((r) => pct(r) ?? 0)) : null,
            lateCount: num(submissionStats[0]?.late_count),
            missingCount: num(missingRows[0]?.missing_count),
          },
          subjects,
          subjectPerformance,
          recentFeedback: gradeRows
            .filter((g) => g.feedback)
            .slice(0, 3)
            .map((g) => ({
              id: g.id,
              title: g.title,
              courseTitle: g.courseTitle,
              feedback: g.feedback,
              gradedAt: g.gradedAt,
            })),
          grades: gradeRows,
        });
      }

      case "notes": {
        // lms.learner_notes core columns are note_body / ai_summary /
        // course_id. Title / pin / tags / type arrive with migration
        // 20261080 — probe for them (the shell route's quick_actions
        // pattern) so this case serves real values the moment the
        // columns exist and honest defaults until then, never a 500.
        const noteCols = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = 'learner_notes'`,
          [],
        ).catch(() => [] as { column_name: string }[]);
        const noteColSet = new Set(noteCols.map((c) => String(c.column_name)));
        const extraCols = [
          ...(noteColSet.has("title") ? ["n.title"] : []),
          ...(noteColSet.has("is_pinned") ? ["n.is_pinned"] : []),
          ...(noteColSet.has("is_favorite") ? ["n.is_favorite"] : []),
          ...(noteColSet.has("tags") ? ["n.tags"] : []),
          ...(noteColSet.has("note_type") ? ["n.note_type"] : []),
        ];
        const rows = await pgQuery<Record<string, any>>(
          `SELECT n.id, n.note_body, n.ai_summary, n.created_at, n.updated_at,
                  n.course_id, n.visibility${extraCols.length ? `, ${extraCols.join(", ")}` : ""},
                  c.title AS course_title
             FROM lms.learner_notes n
             LEFT JOIN lms.courses c ON c.id = n.course_id
            WHERE n.learner_user_id = $1
            ORDER BY n.updated_at DESC
            LIMIT 200`,
          [userId],
        );
        // §6.16.2.7.3 — cohort-shared notes from my cohort-mates.
        const sharedRows = await pgQuery<Record<string, any>>(
          `SELECT DISTINCT n.id, n.note_body, n.created_at, n.updated_at, n.course_id,
                  c.title AS course_title,
                  (SELECT lp.preferred_name FROM lms.learner_profiles lp
                    WHERE lp.user_id = n.learner_user_id
                    ORDER BY lp.created_at ASC LIMIT 1) AS author_name
             FROM lms.learner_notes n
             JOIN lms.cohort_members cm_peer
               ON cm_peer.learner_user_id = n.learner_user_id AND cm_peer.status NOT IN ('dropped', 'withdrawn', 'removed')
             JOIN lms.cohort_members cm_mine
               ON cm_mine.cohort_id = cm_peer.cohort_id AND cm_mine.learner_user_id = $1
             JOIN lms.cohorts co ON co.id = cm_peer.cohort_id AND co.course_id = n.course_id
             LEFT JOIN lms.courses c ON c.id = n.course_id
            WHERE n.visibility = 'cohort' AND n.learner_user_id <> $1
            ORDER BY n.updated_at DESC LIMIT 100`,
          [userId],
        ).catch(() => [] as Record<string, any>[]);
        return noStore({
          section,
          notes: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title),
            content: str(r.note_body) ?? "",
            aiSummary: str(r.ai_summary),
            noteType: str(r.note_type),
            isPinned: Boolean(r.is_pinned),
            pinSupported: noteColSet.has("is_pinned"),
            isFavorite: Boolean(r.is_favorite),
            favoriteSupported: noteColSet.has("is_favorite"),
            visibility: str(r.visibility) ?? "private",
            tags: Array.isArray(r.tags) ? r.tags.map((t: unknown) => String(t)) : [],
            courseId: r.course_id ? String(r.course_id) : null,
            courseTitle: str(r.course_title),
            createdAt: iso(r.created_at),
            updatedAt: iso(r.updated_at),
          })),
          sharedNotes: sharedRows.map((r) => ({
            id: String(r.id),
            content: str(r.note_body) ?? "",
            authorName: str(r.author_name),
            courseId: r.course_id ? String(r.course_id) : null,
            courseTitle: str(r.course_title),
            createdAt: iso(r.created_at),
            updatedAt: iso(r.updated_at),
          })),
        });
      }

      case "notebook": {
        const [sectionRows, pageRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, name, description, section_type, color, sort_order
               FROM lms.notebook_sections
              WHERE user_id = $1 AND NOT is_archived
              ORDER BY sort_order, name`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT id, section_id, title, page_type, is_starred, updated_at
               FROM lms.notebook_pages
              WHERE user_id = $1 AND NOT is_archived
              ORDER BY updated_at DESC
              LIMIT 200`,
            [userId],
          ),
        ]);
        return noStore({
          section,
          notebookSections: sectionRows.map((r) => ({
            id: String(r.id),
            name: str(r.name) ?? "",
            description: str(r.description),
            sectionType: str(r.section_type),
          })),
          notebookPages: pageRows.map((r) => ({
            id: String(r.id),
            sectionId: r.section_id ? String(r.section_id) : null,
            title: str(r.title) ?? "",
            contentFormat: str(r.page_type),
            isStarred: Boolean(r.is_starred),
            updatedAt: iso(r.updated_at),
          })),
          notebookTemplates: await (async () => {
            const cols = await pgQuery<{ column_name: string }>(
              `SELECT column_name FROM information_schema.columns
                WHERE table_schema = 'lms' AND table_name = 'notebook_templates'`,
              [],
            ).catch(() => [] as { column_name: string }[]);
            if (!cols.length) return [];
            const colSet = new Set(cols.map((c) => String(c.column_name)));
            if (!colSet.has("id") || !colSet.has("name")) return [];
            const tRows = await pgQuery<Record<string, any>>(
              `SELECT id, name${colSet.has("description") ? ", description" : ""}${
                colSet.has("template_type") ? ", template_type" : ""
              }
                 FROM lms.notebook_templates
                ORDER BY name LIMIT 50`,
              [],
            ).catch(() => [] as Record<string, any>[]);
            return tRows.map((r) => ({
              id: String(r.id),
              name: str(r.name) ?? "",
              description: str(r.description),
              templateType: str(r.template_type),
            }));
          })(),
          // §6.16.11.2.5 — templates other authors shared (is_shared),
          // usable through the same create-from-template leg.
          sharedTemplates: await (async () => {
            const rows = await pgQuery<Record<string, any>>(
              `SELECT id, name, description, template_type
                 FROM lms.notebook_templates
                WHERE is_shared AND (user_id IS NULL OR user_id <> $1)
                ORDER BY name LIMIT 50`,
              [userId],
            ).catch(() => [] as Record<string, any>[]);
            return rows.map((r) => ({
              id: String(r.id),
              name: str(r.name) ?? "",
              description: str(r.description),
              templateType: str(r.template_type),
            }));
          })(),
        });
      }

      case "books": {
        const [listRows, itemRows, progressRows, monthRows, libraryCols, ratingRows, goalRows, finishedRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT l.id, l.name, l.description, l.list_type, l.created_at,
                    (SELECT count(*)::int FROM lms.reading_list_items i
                      WHERE i.reading_list_id = l.id) AS item_count
               FROM lms.reading_lists l
              WHERE l.created_by = $1
              ORDER BY l.created_at DESC LIMIT 50`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT i.id, i.reading_list_id, i.item_type, i.sort_order,
                    i.content_item_id,
                    i.title AS own_title, ci.title AS item_title
               FROM lms.reading_list_items i
               JOIN lms.reading_lists l ON l.id = i.reading_list_id AND l.created_by = $1
               LEFT JOIN lms.content_library_items ci ON ci.id = i.content_item_id
              ORDER BY i.reading_list_id, i.sort_order
              LIMIT 300`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT rp.id, rp.content_item_id, rp.reading_status,
                    rp.progress_percentage, rp.current_page, rp.total_pages,
                    rp.current_section, rp.total_sections, rp.time_spent_seconds,
                    rp.last_read_at, rp.completed_at, rp.course_id,
                    ci.title AS item_title, ci.item_type AS item_item_type,
                    ci.cover_image_url AS cover_url,
                    co.title AS course_title
               FROM lms.reading_progress rp
               LEFT JOIN lms.content_library_items ci ON ci.id = rp.content_item_id
               LEFT JOIN lms.courses co ON co.id = rp.course_id
              WHERE rp.user_id = $1
              ORDER BY rp.last_read_at DESC NULLS LAST, rp.updated_at DESC LIMIT 25`,
            [userId],
          ),
          // Hours this month from the real time-on-reading column.
          pgQuery<Record<string, any>>(
            `SELECT COALESCE(SUM(time_spent_seconds), 0)::int AS seconds
               FROM lms.reading_progress
              WHERE user_id = $1
                AND updated_at >= date_trunc('month', now())`,
            [userId],
          ),
          // The add-to-library catalog: library columns are probed
          // (the shell route's quick_actions pattern) and items already
          // on any of the learner's lists are excluded.
          pgQuery<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns
              WHERE table_schema = 'lms' AND table_name = 'content_library_items'`,
            [],
          ).catch(() => [] as { column_name: string }[]),
          // §6.16.7.3.4 — book ratings: per-item average + count and
          // the learner's own rating (lms.book_ratings, 20261064).
          pgQuery<Record<string, any>>(
            `SELECT content_item_id,
                    ROUND(AVG(rating)::numeric, 1)::float AS avg_rating,
                    COUNT(*)::int AS rating_count,
                    MAX(CASE WHEN user_id = $1 THEN rating END) AS my_rating
               FROM lms.book_ratings
              GROUP BY content_item_id`,
            [userId],
          ).catch(() => [] as Record<string, any>[]),
          // §6.16.7.4.x — the learner's reading goal (monthly period).
          pgQuery<Record<string, any>>(
            `SELECT target_books, target_minutes FROM lms.reading_goals
              WHERE user_id = $1 AND period = 'month' LIMIT 1`,
            [userId],
          ).catch(() => [] as Record<string, any>[]),
          // Books finished this month — goal progress numerator.
          pgQuery<Record<string, any>>(
            `SELECT COUNT(*)::int AS finished
               FROM lms.reading_progress
              WHERE user_id = $1 AND completed_at >= date_trunc('month', now())`,
            [userId],
          ).catch(() => [] as Record<string, any>[]),
        ]);
        const itemsByList = new Map<string, Record<string, unknown>[]>();
        for (const r of itemRows) {
          const list = itemsByList.get(String(r.reading_list_id)) ?? [];
          list.push({
            id: String(r.id),
            itemType: str(r.item_type),
            contentItemId: r.content_item_id ? String(r.content_item_id) : null,
            title: str(r.own_title) ?? str(r.item_title),
          });
          itemsByList.set(String(r.reading_list_id), list);
        }
        const libraryColSet = new Set(libraryCols.map((c) => String(c.column_name)));
        const coverCol = ["cover_image_url", "cover_url", "image_url", "thumbnail_url"].find((c) => libraryColSet.has(c));
        const authorCol = ["author", "authors", "author_name"].find((c) => libraryColSet.has(c));
        let libraryItems: Record<string, unknown>[] = [];
        if (libraryColSet.has("id") && libraryColSet.has("title")) {
          const catalogRows = await pgQuery<Record<string, any>>(
            `SELECT ci.id, ci.title${libraryColSet.has("item_type") ? ", ci.item_type" : ""}${
              coverCol ? `, ci.${coverCol} AS cover_url` : ""
            }${authorCol ? `, ci.${authorCol} AS author` : ""}
               FROM lms.content_library_items ci
              WHERE NOT EXISTS (
                SELECT 1 FROM lms.reading_list_items i
                JOIN lms.reading_lists l ON l.id = i.reading_list_id AND l.created_by = $1
                WHERE i.content_item_id = ci.id
              )
              ORDER BY ci.title LIMIT 100`,
            [userId],
          ).catch(() => [] as Record<string, any>[]);
          libraryItems = catalogRows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            itemType: str(r.item_type),
            coverUrl: str(r.cover_url),
            author: str(r.author),
          }));
        }
        return noStore({
          section,
          readingLists: listRows.map((r) => ({
            id: String(r.id),
            title: str(r.name) ?? "",
            description: str(r.description),
            listType: str(r.list_type),
            itemCount: num(r.item_count),
            items: itemsByList.get(String(r.id)) ?? [],
          })),
          readingProgress: progressRows.map((r) => ({
            id: String(r.id),
            contentItemId: r.content_item_id ? String(r.content_item_id) : null,
            itemTitle: str(r.item_title),
            itemType: str(r.item_item_type),
            courseTitle: str(r.course_title),
            readingStatus: str(r.reading_status),
            progressPercentage: r.progress_percentage == null ? null : num(r.progress_percentage),
            currentPage: r.current_page == null ? null : num(r.current_page),
            totalPages: r.total_pages == null ? null : num(r.total_pages),
            currentSection: str(r.current_section),
            totalSections: r.total_sections == null ? null : num(r.total_sections),
            coverUrl: str(r.cover_url),
            timeSpentSeconds: r.time_spent_seconds == null ? null : num(r.time_spent_seconds),
            lastReadAt: iso(r.last_read_at),
            completedAt: iso(r.completed_at),
          })),
          hoursThisMonth: Math.round((num(monthRows[0]?.seconds) / 3600) * 10) / 10,
          libraryItems,
          // §6.16.7.3.4 — ratings by content item + the shelf average.
          bookRatings: ratingRows.map((r) => ({
            contentItemId: String(r.content_item_id),
            average: r.avg_rating == null ? null : num(r.avg_rating),
            count: num(r.rating_count),
            mine: r.my_rating == null ? null : num(r.my_rating),
          })),
          averageRating: ratingRows.length
            ? Math.round((ratingRows.reduce((s, r) => s + num(r.avg_rating), 0) / ratingRows.length) * 10) / 10
            : null,
          // §6.16.7.4.x — the reading goal with this month's progress.
          readingGoal: goalRows.length
            ? {
                period: "month",
                targetBooks: goalRows[0].target_books == null ? null : num(goalRows[0].target_books),
                targetMinutes: goalRows[0].target_minutes == null ? null : num(goalRows[0].target_minutes),
                booksFinished: num(finishedRows[0]?.finished),
                minutesRead: Math.round(num(monthRows[0]?.seconds) / 60),
              }
            : null,
        });
      }

      case "calendar": {
        // §6.16.8 — the calendar carries three real event kinds: live
        // sessions, cohort events, and assignment due dates
        // (lms.assignments.due_date for the learner's enrolled courses,
        // with the learner's own submission status). The window is wide
        // (± months) so month navigation has real data to show in
        // either direction; the page grids/filters client-side.
        const [sessionRows, eventRows, assignmentRows] = await Promise.all([
          courseIds.length
            ? pgQuery<Record<string, any>>(
                `SELECT s.id, s.title, s.session_type, s.description,
                        s.starts_at, s.ends_at, s.status, s.meeting_url,
                        c.title AS course_title
                   FROM lms.live_sessions s
                   LEFT JOIN lms.courses c ON c.id = s.course_id
                  WHERE s.course_id = ANY($1::uuid[])
                    AND s.starts_at >= now() - interval '6 months'
                    AND s.starts_at < now() + interval '12 months'
                  ORDER BY s.starts_at LIMIT 200`,
                [courseIds],
              )
            : Promise.resolve([] as Record<string, any>[]),
          pgQuery<Record<string, any>>(
            `SELECT e.id, e.title, e.event_type, e.description,
                    e.start_time, e.end_time, e.location
               FROM lms.cohort_calendar e
               JOIN lms.cohort_members m ON m.cohort_id = e.cohort_id
              WHERE m.learner_user_id = $1 AND m.status NOT IN ('dropped', 'withdrawn')
                AND e.start_time >= now() - interval '6 months'
                AND e.start_time < now() + interval '12 months'
              ORDER BY e.start_time LIMIT 200`,
            [userId],
          ),
          courseIds.length
            ? pgQuery<Record<string, any>>(
                `SELECT a.id, a.title, a.assignment_type, a.submission_type,
                        a.due_date, a.late_submission_allowed,
                        c.title AS course_title,
                        s.status AS submission_status, s.submitted_at
                   FROM lms.assignments a
                   JOIN lms.courses c ON c.id = a.course_id
                   LEFT JOIN lms.artifact_submissions s
                     ON s.assignment_id = a.id AND s.learner_user_id = $2
                  WHERE a.is_published AND a.course_id = ANY($1::uuid[])
                    AND a.due_date IS NOT NULL
                    AND a.due_date >= now() - interval '6 months'
                    AND a.due_date < now() + interval '12 months'
                  ORDER BY a.due_date LIMIT 200`,
                [courseIds, userId],
              )
            : Promise.resolve([] as Record<string, any>[]),
        ]);
        const events = [
          ...sessionRows.map((r) => ({
            id: `session-${String(r.id)}`,
            kind: "live_session" as const,
            title: str(r.title) ?? "",
            detail: str(r.course_title),
            courseTitle: str(r.course_title),
            description: str(r.description),
            location: null,
            meetingUrl: str(r.meeting_url),
            joinable: Boolean(r.meeting_url),
            href: "/customer/learn/meet",
            startsAt: iso(r.starts_at),
            endsAt: iso(r.ends_at),
            status: str(r.status),
          })),
          ...eventRows.map((r) => ({
            id: `event-${String(r.id)}`,
            kind: "cohort_event" as const,
            title: str(r.title) ?? "",
            detail: str(r.location),
            courseTitle: null,
            description: str(r.description),
            location: str(r.location),
            meetingUrl: null,
            href: null,
            startsAt: iso(r.start_time),
            endsAt: iso(r.end_time),
            status: str(r.event_type),
          })),
          ...assignmentRows.map((r) => ({
            id: `assignment-${String(r.id)}`,
            kind: "assignment_due" as const,
            title: str(r.title) ?? "",
            detail: str(r.course_title),
            courseTitle: str(r.course_title),
            description: null,
            location: null,
            meetingUrl: null,
            href: "/customer/learn/assignments",
            startsAt: iso(r.due_date),
            endsAt: iso(r.due_date),
            status: str(r.submission_status) ?? "not_submitted",
          })),
        ].sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));
        const upcomingAssignments = assignmentRows
          .filter((r) => r.due_date && new Date(iso(r.due_date) ?? "").getTime() >= Date.now())
          .map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            courseTitle: str(r.course_title),
            assignmentType: str(r.assignment_type),
            submissionType: str(r.submission_type),
            dueDate: iso(r.due_date),
            lateSubmissionAllowed: Boolean(r.late_submission_allowed),
            submissionStatus: str(r.submission_status),
            submittedAt: iso(r.submitted_at),
          }));
        // §6.16.8.4.4 — the reading-goal banner data (lms.reading_goals
        // + this month's real progress), the same numbers the Books
        // surface shows.
        const calGoalRows = await pgQuery<Record<string, any>>(
          `SELECT g.target_books, g.target_minutes,
                  (SELECT COUNT(*)::int FROM lms.reading_progress rp
                    WHERE rp.user_id = $1 AND rp.completed_at >= date_trunc('month', now())) AS finished,
                  (SELECT COALESCE(SUM(time_spent_seconds), 0)::int FROM lms.reading_progress rp2
                    WHERE rp2.user_id = $1 AND rp2.updated_at >= date_trunc('month', now())) AS seconds
             FROM lms.reading_goals g
            WHERE g.user_id = $1 AND g.period = 'month' LIMIT 1`,
          [userId],
        ).catch(() => [] as Record<string, any>[]);
        const readingGoal = calGoalRows.length
          ? {
              period: "month",
              targetBooks: calGoalRows[0].target_books == null ? null : num(calGoalRows[0].target_books),
              targetMinutes: calGoalRows[0].target_minutes == null ? null : num(calGoalRows[0].target_minutes),
              booksFinished: num(calGoalRows[0].finished),
              minutesRead: Math.round(num(calGoalRows[0].seconds) / 60),
            }
          : null;
        return noStore({ section, events, upcomingAssignments, readingGoal });
      }

      case "messages": {
        // §6.16.9 — folders are real partitions of the same stores:
        //   Inbox  = lms.in_app_messages addressed to the learner +
        //            their active (not archived) conversations
        //   Sent   = lms.conversation_messages the learner sent +
        //            in_app_messages they sent
        //   Trash  = their archived conversations (lms.conversations
        //            .is_archived)
        // Participant display names resolve from the profile stores
        // that actually carry names: lms.learner_profiles
        // (preferred_name) then lms.instructor_profiles (display_name).
        const nameFor = (uid: string) =>
          `COALESCE(
             (SELECT lp.preferred_name FROM lms.learner_profiles lp
               WHERE lp.user_id = ${uid} ORDER BY lp.created_at ASC LIMIT 1),
             (SELECT ip.display_name FROM lms.instructor_profiles ip
               WHERE ip.user_id = ${uid} ORDER BY ip.created_at ASC LIMIT 1))`;
        // §6.16.9.1.1 — full thread view: ?thread=<conversationId>
        // returns the whole conversation (participant-gated) so the
        // messages page can open a thread in place instead of
        // dead-ending. Read state is written by the POST mark_read
        // action below, not by this read.
        const threadId = String(req.nextUrl.searchParams.get("thread") || "");
        if (threadId) {
          const partRows = await pgQuery<Record<string, any>>(
            `SELECT cv.id, cv.title, cv.conversation_type, cv.course_id,
                    c.title AS course_title
               FROM lms.conversations cv
               JOIN lms.conversation_participants p
                 ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
               LEFT JOIN lms.courses c ON c.id = cv.course_id
              WHERE cv.id = $2::uuid`,
            [userId, threadId],
          );
          if (!partRows.length) return noStore({ error: "thread_not_found" }, 404);
          const msgRows = await pgQuery<Record<string, any>>(
            `SELECT cm.id, cm.sender_id, cm.body, cm.created_at,
                    ${nameFor("cm.sender_id")} AS sender_name
               FROM lms.conversation_messages cm
              WHERE cm.conversation_id = $1::uuid AND cm.deleted_at IS NULL
              ORDER BY cm.created_at ASC LIMIT 500`,
            [threadId],
          );
          const cv = partRows[0];
          return noStore({
            section,
            thread: {
              id: String(cv.id),
              subject: str(cv.title),
              conversationType: str(cv.conversation_type),
              courseTitle: str(cv.course_title),
              messages: msgRows.map((r) => ({
                id: String(r.id),
                senderId: String(r.sender_id),
                senderName: str(r.sender_name),
                isSelf: String(r.sender_id) === userId,
                body: str(r.body) ?? "",
                createdAt: iso(r.created_at),
              })),
            },
          });
        }
        const convoSelect = `
            SELECT cv.id, cv.title, cv.conversation_type, cv.course_id,
                   cv.cohort_id, cv.last_message_at, cv.created_at,
                   c.title AS course_title,
                   (SELECT body FROM lms.conversation_messages cm
                      WHERE cm.conversation_id = cv.id AND cm.deleted_at IS NULL
                      ORDER BY cm.created_at DESC LIMIT 1) AS last_body,
                   (SELECT count(*)::int FROM lms.conversation_messages cm
                      WHERE cm.conversation_id = cv.id AND cm.deleted_at IS NULL
                        AND cm.sender_id <> $1
                        AND cm.created_at > COALESCE(p.last_read_at, 'epoch'::timestamptz)
                   ) AS unread_count
              FROM lms.conversations cv
              JOIN lms.conversation_participants p
                ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
              LEFT JOIN lms.courses c ON c.id = cv.course_id`;
        const [inboxRows, convoRows, archivedRows, participantRows, sentRows, sentInboxRows, contactRows] =
          await Promise.all([
            pgQuery<Record<string, any>>(
              `SELECT id, message_body, sender_type, sender_id, is_read, created_at,
                      ${nameFor("sender_id")} AS sender_name
                 FROM lms.in_app_messages
                WHERE recipient_id = $1
                ORDER BY created_at DESC LIMIT 50`,
              [userId],
            ),
            pgQuery<Record<string, any>>(
              `${convoSelect}
                WHERE NOT cv.is_archived
                ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 50`,
              [userId],
            ),
            pgQuery<Record<string, any>>(
              `${convoSelect}
                WHERE cv.is_archived
                ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 50`,
              [userId],
            ),
            pgQuery<Record<string, any>>(
              `SELECT p.conversation_id, p.user_id, p.role,
                      ${nameFor("p.user_id")} AS display_name
                 FROM lms.conversation_participants p
                 JOIN lms.conversations cv ON cv.id = p.conversation_id
                 JOIN lms.conversation_participants mine
                   ON mine.conversation_id = cv.id AND mine.user_id = $1 AND mine.left_at IS NULL
                WHERE p.left_at IS NULL
                ORDER BY p.joined_at ASC LIMIT 500`,
              [userId],
            ),
            pgQuery<Record<string, any>>(
              `SELECT cm.id, cm.conversation_id, cm.body, cm.created_at,
                      cv.title AS conversation_title, cv.conversation_type
                 FROM lms.conversation_messages cm
                 JOIN lms.conversations cv ON cv.id = cm.conversation_id
                WHERE cm.sender_id = $1 AND cm.deleted_at IS NULL
                ORDER BY cm.created_at DESC LIMIT 50`,
              [userId],
            ),
            pgQuery<Record<string, any>>(
              `SELECT id, message_body, recipient_id, created_at,
                      ${nameFor("recipient_id")} AS recipient_name
                 FROM lms.in_app_messages
                WHERE sender_id = $1
                ORDER BY created_at DESC LIMIT 50`,
              [userId],
            ),
            // Real contacts the learner may start a conversation with:
            // instructors of their enrolled courses, peers in their
            // cohorts, and people they already converse with.
            pgQuery<Record<string, any>>(
              `SELECT contact_id, display_name, context FROM (
                 SELECT ci.instructor_user_id AS contact_id,
                        ${nameFor("ci.instructor_user_id")} AS display_name,
                        ('Instructor · ' || c.title) AS context, 1 AS rank
                   FROM lms.course_instructors ci
                   JOIN lms.courses c ON c.id = ci.course_id
                  WHERE ci.is_active AND ci.course_id = ANY($2::uuid[])
                 UNION
                 SELECT peer.learner_user_id AS contact_id,
                        ${nameFor("peer.learner_user_id")} AS display_name,
                        'Classmate · cohort' AS context, 2 AS rank
                   FROM lms.cohort_members mine
                   JOIN lms.cohort_members peer ON peer.cohort_id = mine.cohort_id
                  WHERE mine.learner_user_id = $1 AND peer.learner_user_id <> $1
                    AND peer.status NOT IN ('dropped', 'withdrawn', 'removed')
                 UNION
                 SELECT p.user_id AS contact_id,
                        ${nameFor("p.user_id")} AS display_name,
                        'Existing conversation' AS context, 3 AS rank
                   FROM lms.conversation_participants p
                   JOIN lms.conversation_participants mine
                     ON mine.conversation_id = p.conversation_id
                    AND mine.user_id = $1 AND mine.left_at IS NULL
                  WHERE p.user_id <> $1 AND p.left_at IS NULL
               ) contacts
               ORDER BY rank, display_name NULLS LAST LIMIT 100`,
              [userId, courseIds],
            ),
          ]);
        const participantsByConvo = new Map<string, Record<string, unknown>[]>();
        for (const r of participantRows) {
          const list = participantsByConvo.get(String(r.conversation_id)) ?? [];
          list.push({
            userId: String(r.user_id),
            name: str(r.display_name),
            role: str(r.role),
            isSelf: String(r.user_id) === userId,
          });
          participantsByConvo.set(String(r.conversation_id), list);
        }
        const mapConvo = (r: Record<string, any>) => ({
          id: String(r.id),
          subject: str(r.title),
          conversationType: str(r.conversation_type),
          courseId: r.course_id ? String(r.course_id) : null,
          courseTitle: str(r.course_title),
          lastMessageAt: iso(r.last_message_at),
          lastBody: str(r.last_body),
          unreadCount: num(r.unread_count),
          participants: participantsByConvo.get(String(r.id)) ?? [],
        });
        // §6.16.9.1.5 search: full-text over the learner's own stores —
        // inbox bodies, conversation titles, and the full thread bodies
        // in lms.conversation_messages (scoped to their conversations).
        const q = String(req.nextUrl.searchParams.get("q") || "").trim();
        let searchMatches: Record<string, unknown>[] = [];
        if (q.length >= 2) {
          const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
          const matchRows = await pgQuery<Record<string, any>>(
            `SELECT cm.id, cm.conversation_id, cm.body, cm.created_at,
                    cm.sender_id, cv.title AS conversation_title,
                    ${nameFor("cm.sender_id")} AS sender_name
               FROM lms.conversation_messages cm
               JOIN lms.conversations cv ON cv.id = cm.conversation_id
               JOIN lms.conversation_participants p
                 ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
              WHERE cm.deleted_at IS NULL AND cm.body ILIKE $2 ESCAPE '\\'
              ORDER BY cm.created_at DESC LIMIT 50`,
            [userId, like],
          );
          searchMatches = matchRows.map((r) => ({
            id: String(r.id),
            conversationId: String(r.conversation_id),
            conversationTitle: str(r.conversation_title),
            body: str(r.body) ?? "",
            senderName: str(r.sender_name),
            isSelf: String(r.sender_id) === userId,
            createdAt: iso(r.created_at),
          }));
        }
        const contactsById = new Map<string, Record<string, unknown>>();
        for (const r of contactRows) {
          const id = String(r.contact_id);
          if (!contactsById.has(id)) {
            contactsById.set(id, {
              userId: id,
              name: str(r.display_name),
              context: str(r.context),
            });
          }
        }
        // §6.16.9.3.3 — files the other participants have shared via
        // the Share chain (their live file share-links, named from
        // their own uploads), for the in-thread contact panel.
        const otherUserIds = Array.from(
          new Set(
            Array.from(participantsByConvo.values())
              .flat()
              .filter((p: any) => !p.isSelf)
              .map((p: any) => String(p.userId)),
          ),
        );
        const contactFileRows = otherUserIds.length
          ? await pgQuery<Record<string, any>>(
              `SELECT sl.created_by, fu.file_name, sl.created_at
                 FROM lms.shared_links sl
                 JOIN lms.file_uploads fu
                   ON fu.user_id = sl.created_by
                  AND sl.resource_id ~ '^[0-9a-fA-F-]{36}$'
                  AND fu.id = sl.resource_id::uuid
                WHERE sl.created_by = ANY($1::uuid[])
                ORDER BY sl.created_at DESC LIMIT 50`,
              [otherUserIds],
            ).catch(() => [] as Record<string, any>[])
          : ([] as Record<string, any>[]);
        const contactFiles: Record<string, { fileName: string; sharedAt: string | null }[]> = {};
        for (const r of contactFileRows) {
          const key = String(r.created_by);
          (contactFiles[key] ??= []).push({
            fileName: str(r.file_name) ?? "File",
            sharedAt: iso(r.created_at),
          });
        }
        return noStore({
          section,
          inbox: inboxRows.map((r) => ({
            id: String(r.id),
            subject: null,
            body: str(r.message_body) ?? "",
            messageType: str(r.sender_type),
            senderName: str(r.sender_name),
            priority: null,
            isRead: Boolean(r.is_read),
            sentAt: iso(r.created_at),
          })),
          conversations: convoRows.map(mapConvo),
          archivedConversations: archivedRows.map(mapConvo),
          sent: [
            ...sentRows.map((r) => ({
              id: `cm-${String(r.id)}`,
              kind: "conversation_message" as const,
              conversationId: String(r.conversation_id),
              conversationTitle: str(r.conversation_title),
              conversationType: str(r.conversation_type),
              body: str(r.body) ?? "",
              sentAt: iso(r.created_at),
            })),
            ...sentInboxRows.map((r) => ({
              id: `inapp-${String(r.id)}`,
              kind: "in_app" as const,
              conversationId: null,
              conversationTitle: str(r.recipient_name),
              conversationType: null,
              body: str(r.message_body) ?? "",
              sentAt: iso(r.created_at),
            })),
          ].sort((a, b) => String(b.sentAt ?? "").localeCompare(String(a.sentAt ?? ""))),
          contacts: [...contactsById.values()],
          searchMatches,
          contactFiles,
        });
      }

      case "files": {
        // storage_path (migration 20261081) is probed: files backed by
        // stored bytes get a download route; metadata-only rows stay
        // honest rows with no action.
        const fileCols = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = 'file_uploads'`,
          [],
        ).catch(() => [] as { column_name: string }[]);
        const fileColSet = new Set(fileCols.map((c) => String(c.column_name)));
        const hasPath = fileColSet.has("storage_path");
        const [fileRows, usageRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, file_name, file_type, mime_type, file_size_bytes, created_at
                    ${hasPath ? ", storage_path" : ""}
               FROM lms.file_uploads
              WHERE user_id = $1
              ORDER BY created_at DESC LIMIT 200`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT total_files, total_size_bytes, storage_limit_bytes
               FROM lms.storage_usage WHERE user_id = $1
              ORDER BY last_calculated_at DESC NULLS LAST LIMIT 1`,
            [userId],
          ),
        ]);
        const usage = usageRows[0];
        // §6.16.10.2.4 — recent activity on this surface: the newest
        // file events (uploads + web imports) and share links the
        // learner created, newest first.
        const shareRows = await pgQuery<Record<string, any>>(
          `SELECT resource_type, resource_id, created_at FROM lms.shared_links
            WHERE created_by = $1 ORDER BY created_at DESC LIMIT 25`,
          [userId],
        ).catch(() => [] as Record<string, any>[]);
        // §6.16.10.1.5 — which of my files carry a live share link.
        const sharedFileIds = new Set(
          shareRows
            .filter((r) => str(r.resource_type) === "file" && r.resource_id)
            .map((r) => String(r.resource_id)),
        );
        const fileActivity = fileRows.slice(0, 8).map((r) => ({
          kind: r.file_type === "link" || r.file_type === "embed" ? "Added from web" : "Uploaded",
          label: str(r.file_name) ?? "File",
          at: iso(r.created_at),
        }));
        const shareActivity = shareRows.map((r) => ({
          kind: "Shared",
          label: `${str(r.resource_type) ?? "resource"} link created`,
          at: iso(r.created_at),
        }));
        const recentActivity = [...fileActivity, ...shareActivity]
          .filter((a) => a.at)
          .sort((a, b) => String(b.at).localeCompare(String(a.at)))
          .slice(0, 6);
        return noStore({
          section,
          files: fileRows.map((r) => ({
            id: String(r.id),
            fileName: str(r.file_name) ?? "",
            fileUrl:
              typeof r.storage_path === "string" && /^https?:\/\//i.test(r.storage_path)
                ? r.storage_path
                : null,
            downloadable: hasPath && !!r.storage_path,
            mimeType: str(r.mime_type),
            sizeBytes: r.file_size_bytes == null ? null : num(r.file_size_bytes),
            fileType: str(r.file_type),
            accessLevel: null,
            shared: sharedFileIds.has(String(r.id)),
            createdAt: iso(r.created_at),
          })),
          recentActivity,
          uploadsEnabled: hasPath,
          storage: usage
            ? {
                totalFiles: num(usage.total_files),
                totalSizeBytes: num(usage.total_size_bytes),
                storageLimitBytes:
                  usage.storage_limit_bytes == null ? null : num(usage.storage_limit_bytes),
              }
            : null,
        });
      }

      case "media": {
        // Captions / transcript columns are probed (the shell route's
        // pattern): when media_assets carries them, the player gets a
        // real caption track + transcript; when it doesn't, the page
        // simply has none to show — never an invented track.
        const mediaCols = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = 'media_assets'`,
          [],
        ).catch(() => [] as { column_name: string }[]);
        const mediaColSet = new Set(mediaCols.map((c) => String(c.column_name)));
        const captionsCol = ["captions_url", "caption_url", "subtitle_url"].find((c) => mediaColSet.has(c));
        const transcriptCol = ["transcript", "transcript_text"].find((c) => mediaColSet.has(c));
        const rows = await pgQuery<Record<string, any>>(
          `SELECT id, media_type, title, description, public_url, thumbnail_url,
                  duration_seconds, mime_type, created_at
                  ${captionsCol ? `, ${captionsCol} AS captions_url` : ""}
                  ${transcriptCol ? `, ${transcriptCol} AS transcript` : ""}
             FROM lms.media_assets
            WHERE is_published
            ORDER BY created_at DESC LIMIT 100`,
          [],
        );
        // §6.16.12.10 — the learner's own xAPI statements (the
        // learning-record view) + SCORM flagging: an asset published
        // as a SCORM package launches in the player frame.
        const stmtRows = await pgQuery<Record<string, any>>(
          `SELECT id, verb, object_type, object_id, result, created_at
             FROM lms.xapi_statements
            WHERE actor_user_id = $1
            ORDER BY created_at DESC LIMIT 25`,
          [userId],
        ).catch(() => [] as Record<string, any>[]);
        return noStore({
          section,
          media: rows.map((r) => ({
            id: String(r.id),
            assetType: str(r.media_type),
            isScorm: str(r.media_type) === "scorm",
            title: str(r.title) ?? "",
            description: str(r.description),
            fileUrl: str(r.public_url),
            thumbnailUrl: str(r.thumbnail_url),
            durationSeconds: r.duration_seconds == null ? null : num(r.duration_seconds),
            mimeType: str(r.mime_type),
            captionsUrl: str(r.captions_url),
            transcript: str(r.transcript),
            createdAt: iso(r.created_at),
          })),
          xapiStatements: stmtRows.map((r) => ({
            id: String(r.id),
            verb: str(r.verb),
            objectType: str(r.object_type),
            objectId: str(r.object_id),
            result: r.result && typeof r.result === "object" ? r.result : {},
            createdAt: iso(r.created_at),
          })),
          // §6.16.12.6 — the learner's storage usage, on this surface
          // too (same store the Files page reads).
          storage: await (async () => {
            const usageRows = await pgQuery<Record<string, any>>(
              `SELECT total_files, total_size_bytes, storage_limit_bytes
                 FROM lms.storage_usage WHERE user_id = $1
                ORDER BY last_calculated_at DESC NULLS LAST LIMIT 1`,
              [userId],
            ).catch(() => [] as Record<string, any>[]);
            const u = usageRows[0];
            if (!u) return null;
            return {
              totalFiles: num(u.total_files),
              totalSizeBytes: num(u.total_size_bytes),
              storageLimitBytes: u.storage_limit_bytes == null ? null : num(u.storage_limit_bytes),
            };
          })(),
          // §6.16.12.4 — the learner's own media uploads (their Files
          // store, media-shaped rows): uploading from this page lands
          // here through the learner upload leg.
          myUploads: await (async () => {
            const upRows = await pgQuery<Record<string, any>>(
              `SELECT id, file_name, file_type, mime_type, created_at, storage_path
                 FROM lms.file_uploads
                WHERE user_id = $1
                  AND (mime_type LIKE 'image/%' OR mime_type LIKE 'video/%'
                       OR mime_type LIKE 'audio/%' OR file_type IN ('image', 'video', 'audio'))
                ORDER BY created_at DESC LIMIT 12`,
              [userId],
            ).catch(() => [] as Record<string, any>[]);
            return upRows.map((r) => ({
              id: String(r.id),
              fileName: str(r.file_name) ?? "",
              mimeType: str(r.mime_type),
              fileType: str(r.file_type),
              fileUrl:
                typeof r.storage_path === "string" && /^https?:\/\//i.test(r.storage_path)
                  ? r.storage_path
                  : null,
              createdAt: iso(r.created_at),
            }));
          })(),
        });
      }

      case "meet": {
        if (!courseIds.length) return noStore({ section, sessions: [], courses: [] });
        const courseRows = await pgQuery<Record<string, any>>(
          `SELECT id, title FROM lms.courses WHERE id = ANY($1::uuid[]) ORDER BY title`,
          [courseIds],
        ).catch(() => [] as Record<string, any>[]);
        const rows = await pgQuery<Record<string, any>>(
          `SELECT s.id, s.title, s.description, s.session_type, s.starts_at,
                  s.ends_at, s.status, s.meeting_url, s.meeting_provider,
                  s.recording_url, s.course_id, c.title AS course_title
             FROM lms.live_sessions s
             LEFT JOIN lms.courses c ON c.id = s.course_id
            WHERE s.course_id = ANY($1::uuid[])
              AND s.starts_at >= now() - interval '7 days'
            ORDER BY s.starts_at LIMIT 100`,
          [courseIds],
        );
        // The learner's own live-session reminders (§6.16.13.4), so
        // the page can show which sessions already have one. Reminder
        // time is deterministic: 30 minutes before the session start.
        const reminderRows = await pgQuery<Record<string, any>>(
          `SELECT scheduled_for FROM lms.learner_reminders
            WHERE user_id = $1 AND reminder_type = 'live_session'
              AND scheduled_for >= now() - interval '7 days'`,
          [userId],
        ).catch(() => [] as Record<string, any>[]);
        return noStore({
          section,
          sessions: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            description: str(r.description),
            sessionType: str(r.session_type),
            courseId: r.course_id ? String(r.course_id) : null,
            scheduledStart: iso(r.starts_at),
            scheduledEnd: iso(r.ends_at),
            status: str(r.status),
            meetingUrl: str(r.meeting_url),
            joinable: Boolean(r.meeting_url),
            meetingProvider: str(r.meeting_provider),
            recordingUrl: str(r.recording_url),
            courseTitle: str(r.course_title),
          })),
          courses: courseRows.map((r) => ({ id: String(r.id), title: str(r.title) ?? "" })),
          reminderTimes: reminderRows
            .map((r) => iso(r.scheduled_for))
            .filter((v): v is string => !!v),
        });
      }

      case "share": {
        // shared_links carries share_token / password_hash — never
        // selected, never returned; the page shows link metadata only.
        const [linkRows, groupRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, resource_type, resource_id, access_level,
                    expires_at, current_views, created_at
               FROM lms.shared_links
              WHERE created_by = $1 AND is_active
              ORDER BY created_at DESC LIMIT 100`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT g.id, g.group_name, g.description, g.current_members,
                    g.max_members, m.role AS my_role
               FROM lms.peer_study_groups g
               JOIN lms.peer_study_group_members m
                 ON m.group_id = g.id AND m.learner_user_id = $1 AND m.is_active
              WHERE g.is_active
              ORDER BY g.group_name LIMIT 100`,
            [userId],
          ),
        ]);
        return noStore({
          section,
          sharedLinks: linkRows.map((r) => ({
            id: String(r.id),
            resourceType: str(r.resource_type),
            shareType: str(r.access_level),
            expiresAt: iso(r.expires_at),
            accessCount: num(r.current_views),
            createdAt: iso(r.created_at),
          })),
          studyGroups: groupRows.map((r) => ({
            id: String(r.id),
            groupName: str(r.group_name) ?? "",
            description: str(r.description),
            currentMembers: num(r.current_members),
            maxMembers: r.max_members == null ? null : num(r.max_members),
            myRole: str(r.my_role),
          })),
          shareable: await (async () => {
            const [noteRows, listRows2, pageRows] = await Promise.all([
              pgQuery<Record<string, any>>(
                `SELECT id, note_body FROM lms.learner_notes
                  WHERE learner_user_id = $1 ORDER BY updated_at DESC LIMIT 50`,
                [userId],
              ),
              pgQuery<Record<string, any>>(
                `SELECT id, name FROM lms.reading_lists
                  WHERE created_by = $1 ORDER BY created_at DESC LIMIT 50`,
                [userId],
              ),
              pgQuery<Record<string, any>>(
                `SELECT id, title FROM lms.notebook_pages
                  WHERE user_id = $1 AND NOT is_archived
                  ORDER BY updated_at DESC LIMIT 50`,
                [userId],
              ),
            ]);
            const firstLine = (body: unknown) =>
              String(body ?? "").split("\n").map((s) => s.trim()).find(Boolean)?.slice(0, 80) ??
              "Untitled note";
            return {
              notes: noteRows.map((r) => ({ id: String(r.id), label: firstLine(r.note_body) })),
              readingLists: listRows2.map((r) => ({ id: String(r.id), label: str(r.name) ?? "Reading list" })),
              notebookPages: pageRows.map((r) => ({ id: String(r.id), label: str(r.title) ?? "Notebook page" })),
            };
          })(),
        });
      }
    }
  } catch (err: any) {
    console.error("[GET /api/customer/learn/sections]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load this section" },
      { status: 500 },
    );
  }
}

// ============================================================================
// POST /api/customer/learn/sections — the messages write path
// (§6.16.9.1.1 thread replies, §6.16.9.1.3 compose, read receipts).
// Every action is gated the same way the reads are: replies and read
// receipts require the learner to be an active participant of the
// conversation; compose requires the recipient to be one of the
// learner's real contacts (an instructor of an enrolled course, a
// cohort peer, or an existing conversation partner). Writes land in
// lms.conversation_messages / lms.conversations /
// lms.conversation_participants — the same stores the desk reads.
// ============================================================================

const MSG_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const userId = user.authUserId;

    const body = (await req.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    if (!body) return noStore({ error: "unknown_section" }, 400);
    const action = String(body.action || "");
    const reqSection = String(body.section || "");

    // ---- Notes actions (§6.16.6): create / edit / pin / delete on the
    // learner's own lms.learner_notes rows. Pin writes only when the
    // is_pinned column exists (migration 20261080); until then the API
    // says so honestly instead of pretending the pin saved.
    if (reqSection === "notes") {
      const noteId = String(body.noteId || "");
      if (action === "create" || action === "update") {
        const text = String(body.body || "").trim();
        if (!text) return noStore({ error: "empty_note" }, 400);
        if (text.length > 20000) return noStore({ error: "note_too_long" }, 400);
        if (action === "create") {
          const courseId =
            typeof body.courseId === "string" && MSG_UUID_RE.test(body.courseId)
              ? body.courseId
              : null;
          if (courseId) {
            const enrolled = await pgQuery<{ ok: number }>(
              `SELECT 1 AS ok FROM lms.enrollments
                WHERE learner_user_id = $1 AND course_id = $2::uuid
                  AND status NOT IN ('dropped', 'withdrawn', 'cancelled') LIMIT 1`,
              [userId, courseId],
            );
            if (!enrolled.length) return noStore({ error: "not_enrolled" }, 403);
          }
          const inserted = await pgQuery<Record<string, any>>(
            `INSERT INTO lms.learner_notes (tenant_id, learner_user_id, course_id, note_body, visibility)
             VALUES ($1::uuid, $2, $3::uuid, $4, $5)
             RETURNING id`,
            [TENANT_ID(), userId, courseId, text, body.visibility === "cohort" ? "cohort" : "private"],
          );
          const id = inserted[0]?.id ? String(inserted[0].id) : null;
          if (!id) return noStore({ error: "Failed to save your note" }, 500);
          return noStore({ ok: true, noteId: id });
        }
        if (!MSG_UUID_RE.test(noteId)) return noStore({ error: "note_not_found" }, 404);
        const updated = await pgQuery<Record<string, any>>(
          `UPDATE lms.learner_notes SET note_body = $3, updated_at = now()
            WHERE id = $1::uuid AND learner_user_id = $2
            RETURNING id`,
          [noteId, userId, text],
        );
        if (!updated.length) return noStore({ error: "note_not_found" }, 404);
        return noStore({ ok: true, noteId });
      }
      if (action === "pin") {
        if (!MSG_UUID_RE.test(noteId)) return noStore({ error: "note_not_found" }, 404);
        const cols = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = 'learner_notes'
              AND column_name = 'is_pinned'`,
          [],
        ).catch(() => [] as { column_name: string }[]);
        if (!cols.length) return noStore({ error: "pin_unavailable" }, 501);
        const updated = await pgQuery<Record<string, any>>(
          `UPDATE lms.learner_notes SET is_pinned = $3, updated_at = now()
            WHERE id = $1::uuid AND learner_user_id = $2
            RETURNING id`,
          [noteId, userId, Boolean(body.pinned)],
        );
        if (!updated.length) return noStore({ error: "note_not_found" }, 404);
        return noStore({ ok: true, noteId, pinned: Boolean(body.pinned) });
      }
      if (action === "favorite") {
        // §6.16.6.2.2 — favorite is its own toggle, distinct from pin
        // (lms.learner_notes.is_favorite, migration 20261064).
        if (!MSG_UUID_RE.test(noteId)) return noStore({ error: "note_not_found" }, 404);
        const updated = await pgQuery<Record<string, any>>(
          `UPDATE lms.learner_notes SET is_favorite = $3, updated_at = now()
            WHERE id = $1::uuid AND learner_user_id = $2
            RETURNING id`,
          [noteId, userId, Boolean(body.favorite)],
        );
        if (!updated.length) return noStore({ error: "note_not_found" }, 404);
        return noStore({ ok: true, noteId, favorite: Boolean(body.favorite) });
      }
      if (action === "delete") {
        if (!MSG_UUID_RE.test(noteId)) return noStore({ error: "note_not_found" }, 404);
        const deleted = await pgQuery<Record<string, any>>(
          `DELETE FROM lms.learner_notes
            WHERE id = $1::uuid AND learner_user_id = $2
            RETURNING id`,
          [noteId, userId],
        );
        if (!deleted.length) return noStore({ error: "note_not_found" }, 404);
        return noStore({ ok: true, noteId });
      }
      return noStore({ error: "unknown_action" }, 400);
    }

    // ---- Books action (§6.16.7.2.7): add a library item to the
    // learner's own reading list ("My Library", created on first
    // use). Idempotent: an item already on any of their lists is a
    // no-op success.
    if (reqSection === "books") {
      const tenantId = TENANT_ID();
      // §6.16.7.3.4 — rate a library book (lms.book_ratings, one
      // rating per learner per book, upserted).
      if (action === "rate_book") {
        const contentItemId = String(body.contentItemId || "");
        const rating = Math.round(Number(body.rating));
        if (!MSG_UUID_RE.test(contentItemId)) return noStore({ error: "item_not_found" }, 404);
        if (!(rating >= 1 && rating <= 5)) return noStore({ error: "invalid_rating" }, 400);
        await pgQuery(
          `INSERT INTO lms.book_ratings (tenant_id, user_id, content_item_id, rating)
           VALUES ($1, $2, $3::uuid, $4)
           ON CONFLICT (tenant_id, user_id, content_item_id)
           DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()`,
          [tenantId, userId, contentItemId, rating],
        );
        return noStore({ ok: true, contentItemId, rating });
      }
      // §6.16.7.4.x — set the learner's reading goal for the period
      // (lms.reading_goals); the books payload and the calendar's
      // goal banner both read it back.
      if (action === "set_reading_goal") {
        const period = body.period === "week" ? "week" : "month";
        const targetBooks = Number.isFinite(Number(body.targetBooks)) ? Math.max(0, Math.round(Number(body.targetBooks))) : null;
        const targetMinutes = Number.isFinite(Number(body.targetMinutes)) ? Math.max(0, Math.round(Number(body.targetMinutes))) : null;
        await pgQuery(
          `INSERT INTO lms.reading_goals (tenant_id, user_id, period, target_books, target_minutes)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, user_id, period)
           DO UPDATE SET target_books = EXCLUDED.target_books,
                         target_minutes = EXCLUDED.target_minutes, updated_at = now()`,
          [tenantId, userId, period, targetBooks, targetMinutes],
        );
        return noStore({ ok: true, period, targetBooks, targetMinutes });
      }
      // §6.16.7.3.3's writer — log reading time/progress against a
      // book (upserts lms.reading_progress, accumulating
      // time_spent_seconds; Hours This Month reads it back).
      if (action === "log_reading") {
        const contentItemId = String(body.contentItemId || "");
        if (!MSG_UUID_RE.test(contentItemId)) return noStore({ error: "item_not_found" }, 404);
        const seconds = Math.max(0, Math.min(6 * 3600, Math.round(Number(body.seconds) || 0)));
        const page = Number.isFinite(Number(body.currentPage)) ? Math.round(Number(body.currentPage)) : null;
        const section = typeof body.currentSection === "string" ? body.currentSection.slice(0, 200) : null;
        const pct = Number.isFinite(Number(body.progressPercentage))
          ? Math.max(0, Math.min(100, Number(body.progressPercentage)))
          : null;
        const done = pct != null && pct >= 100;
        const existing = await pgQuery<Record<string, any>>(
          `SELECT id FROM lms.reading_progress WHERE user_id = $1 AND content_item_id = $2::uuid LIMIT 1`,
          [userId, contentItemId],
        );
        if (existing.length) {
          await pgQuery(
            `UPDATE lms.reading_progress SET
               time_spent_seconds = COALESCE(time_spent_seconds, 0) + $3,
               current_page = COALESCE($4, current_page),
               current_section = COALESCE($5, current_section),
               progress_percentage = COALESCE($6, progress_percentage),
               reading_status = CASE WHEN $7 THEN 'completed' ELSE reading_status END,
               completed_at = CASE WHEN $7 THEN COALESCE(completed_at, now()) ELSE completed_at END,
               last_read_at = now(), updated_at = now()
             WHERE id = $1::uuid AND user_id = $2`,
            [String(existing[0].id), userId, seconds, page, section, pct, done],
          );
        } else {
          await pgQuery(
            `INSERT INTO lms.reading_progress
               (tenant_id, user_id, content_item_id, reading_status, progress_percentage,
                current_page, current_section, time_spent_seconds, last_read_at, completed_at)
             VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, now(), $9)`,
            [
              tenantId,
              userId,
              contentItemId,
              done ? "completed" : "in_progress",
              pct,
              page,
              section,
              seconds,
              done ? new Date().toISOString() : null,
            ],
          );
        }
        return noStore({ ok: true, contentItemId });
      }
      if (action !== "add_to_library") {
        return noStore({ error: "unknown_action" }, 400);
      }
      const contentItemId = String(body.contentItemId || "");
      if (!MSG_UUID_RE.test(contentItemId)) {
        return noStore({ error: "item_not_found" }, 404);
      }
      const itemRows = await pgQuery<Record<string, any>>(
        `SELECT id, title, item_type FROM lms.content_library_items
          WHERE id = $1::uuid LIMIT 1`,
        [contentItemId],
      );
      if (!itemRows.length) return noStore({ error: "item_not_found" }, 404);
      const existing = await pgQuery<{ ok: number }>(
        `SELECT 1 AS ok FROM lms.reading_list_items i
          JOIN lms.reading_lists l ON l.id = i.reading_list_id AND l.created_by = $2
          WHERE i.content_item_id = $1::uuid LIMIT 1`,
        [contentItemId, userId],
      );
      if (existing.length) return noStore({ ok: true, already: true });
      let listRows = await pgQuery<Record<string, any>>(
        `SELECT id FROM lms.reading_lists
          WHERE created_by = $1 AND list_type = 'personal'
          ORDER BY created_at ASC LIMIT 1`,
        [userId],
      );
      if (!listRows.length) {
        listRows = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.reading_lists (tenant_id, name, list_type, created_by)
           VALUES ($1::uuid, 'My Library', 'personal', $2)
           RETURNING id`,
          [TENANT_ID(), userId],
        );
      }
      const listId = listRows[0]?.id ? String(listRows[0].id) : null;
      if (!listId) return noStore({ error: "Failed to open your library" }, 500);
      const orderRows = await pgQuery<{ next_order: number }>(
        `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order
           FROM lms.reading_list_items WHERE reading_list_id = $1::uuid`,
        [listId],
      );
      await pgQuery(
        `INSERT INTO lms.reading_list_items
           (tenant_id, reading_list_id, content_item_id, item_type, title, sort_order)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)`,
        [
          TENANT_ID(),
          listId,
          contentItemId,
          itemRows[0].item_type ? String(itemRows[0].item_type) : "book",
          itemRows[0].title ? String(itemRows[0].title) : null,
          num(orderRows[0]?.next_order) || 1,
        ],
      );
      return noStore({ ok: true, already: false, listId });
    }

    // ---- Files actions (§6.16.10.4 cloud import + §6.16.10.5 embed):
    // add an external resource by URL. The row lands in the same
    // lms.file_uploads store as device uploads, with storage_path =
    // the URL itself; embeddable hosts (YouTube/Vimeo) are typed
    // 'embed' so the page renders the player inline, everything else
    // is a 'link' resource that opens at its source.
    if (reqSection === "files") {
      if (action !== "import_url") return noStore({ error: "unknown_action" }, 400);
      const url = String(body.url || "").trim().slice(0, 2000);
      if (!/^https:\/\/[^\s]+$/i.test(url)) return noStore({ error: "invalid_url" }, 400);
      let host = "";
      try {
        host = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        return noStore({ error: "invalid_url" }, 400);
      }
      const embeddable = ["youtube.com", "youtu.be", "vimeo.com", "player.vimeo.com"].includes(host);
      const name =
        String(body.name || "").trim().slice(0, 255) ||
        url.split("/").filter(Boolean).pop()?.slice(0, 255) ||
        url;
      const inserted = await pgQuery<Record<string, any>>(
        `INSERT INTO lms.file_uploads
           (tenant_id, user_id, file_name, file_type, mime_type, file_size_bytes, storage_path)
         VALUES ($1::uuid, $2, $3, $4, NULL, 0, $5)
         RETURNING id`,
        [TENANT_ID(), userId, name, embeddable ? "embed" : "link", url],
      );
      const id = inserted[0]?.id ? String(inserted[0].id) : null;
      if (!id) return noStore({ error: "import_failed" }, 500);
      return noStore({ ok: true, fileId: id, embeddable });
    }

    // ---- Meet action (§6.16.13.4): set a reminder for a live
    // session in one of the learner's enrolled courses. Lands in
    // lms.learner_reminders — the same store the notifications
    // surface reads. Title/message columns are probed and filled
    // when the table carries them.
    if (reqSection === "meet") {
      // §6.16.13.3 — a learner schedules a meeting for a course they
      // are enrolled in (a study/1:1 session on lms.live_sessions,
      // typed learner_meeting and stamped with the scheduler in
      // metadata; it lists on the Meet surface like any session).
      // The scheduler may attach their own meeting link (their Zoom
      // or Meet room, pasted in — never minted here, and never a
      // provider the platform does not run). With a link the row is
      // joinable on both the Meet page and the canvas video box;
      // without one it lists honestly as a room-less study session.
      // meeting_provider is written explicitly: 'zoom' for a Zoom
      // link, otherwise the table's own default marker 'internal'.
      // NULL is not an option — the column rejects it, and writing
      // NULL for a room-less meeting 500s the whole schedule (found
      // live post-deploy of the first version of this fix).
      if (action === "schedule") {
        const courseId = String(body.courseId || "");
        const title = String(body.title || "").trim().slice(0, 200);
        const startsAt = new Date(String(body.startsAt || ""));
        const meetingUrl = String(body.meetingUrl || "").trim().slice(0, 2000);
        if (!MSG_UUID_RE.test(courseId) || !title || Number.isNaN(startsAt.getTime())) {
          return noStore({ error: "invalid_meeting" }, 400);
        }
        if (meetingUrl && !/^https:\/\/[^\s]+$/i.test(meetingUrl)) {
          return noStore({ error: "invalid_meeting_url" }, 400);
        }
        let meetingProvider = "internal";
        if (meetingUrl) {
          try {
            meetingProvider = new URL(meetingUrl).hostname.includes("zoom.us") ? "zoom" : "internal";
          } catch {
            return noStore({ error: "invalid_meeting_url" }, 400);
          }
        }
        if (startsAt.getTime() < Date.now() - 60_000) {
          return noStore({ error: "meeting_in_past" }, 400);
        }
        const enrolled = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok FROM lms.enrollments
            WHERE learner_user_id = $1 AND course_id = $2::uuid
              AND status NOT IN ('dropped', 'withdrawn', 'cancelled') LIMIT 1`,
          [userId, courseId],
        );
        if (!enrolled.length) return noStore({ error: "not_enrolled" }, 403);
        const minutes = Math.max(15, Math.min(240, Math.round(Number(body.durationMinutes) || 30)));
        const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.live_sessions
             (tenant_id, course_id, title, session_type, starts_at, ends_at, status,
              meeting_url, meeting_provider, metadata)
           VALUES ($1, $2::uuid, $3, 'learner_meeting', $4, $5, 'scheduled',
                   NULLIF($6, ''), $7, $8::jsonb)
           RETURNING id`,
          [
            TENANT_ID(),
            courseId,
            title,
            startsAt.toISOString(),
            endsAt.toISOString(),
            meetingUrl || null,
            meetingProvider,
            JSON.stringify({ scheduled_by: userId, kind: "learner_scheduled" }),
          ],
        );
        const id = inserted[0]?.id ? String(inserted[0].id) : null;
        if (!id) return noStore({ error: "schedule_failed" }, 500);
        return noStore({
          ok: true,
          sessionId: id,
          joinable: Boolean(meetingUrl),
          meetingUrl: meetingUrl || null,
          videoNote: meetingUrl
            ? "Join link attached — the meeting opens at the link you provided."
            : "No video room is attached to a learner-scheduled meeting — it lists as a scheduled study session with no Join link. Attach a meeting link when scheduling to make it joinable.",
        });
      }
      if (action !== "remind") return noStore({ error: "unknown_action" }, 400);
      const sessionId = String(body.sessionId || "");
      if (!MSG_UUID_RE.test(sessionId)) {
        return noStore({ error: "session_not_found" }, 404);
      }
      const sessionRows = await pgQuery<Record<string, any>>(
        `SELECT s.id, s.title, s.starts_at, s.course_id
           FROM lms.live_sessions s
          WHERE s.id = $1::uuid LIMIT 1`,
        [sessionId],
      );
      if (!sessionRows.length) return noStore({ error: "session_not_found" }, 404);
      const session = sessionRows[0];
      const enrolled = await pgQuery<{ ok: number }>(
        `SELECT 1 AS ok FROM lms.enrollments
          WHERE learner_user_id = $1 AND course_id = $2::uuid
            AND status NOT IN ('dropped', 'withdrawn', 'cancelled') LIMIT 1`,
        [userId, String(session.course_id)],
      );
      if (!enrolled.length) return noStore({ error: "not_enrolled" }, 403);
      const startsAt = session.starts_at ? new Date(session.starts_at as any) : null;
      if (!startsAt || Number.isNaN(startsAt.getTime())) {
        return noStore({ error: "session_unscheduled" }, 400);
      }
      const remindAt = new Date(startsAt.getTime() - 30 * 60 * 1000);
      // §6.16.13.4 due-time filter: a reminder whose moment has
      // already passed is never written — the surface says so
      // instead of recording a reminder that can only fire late.
      if (remindAt.getTime() <= Date.now()) {
        return noStore({ error: "reminder_in_past" }, 400);
      }
      const existing = await pgQuery<{ ok: number }>(
        `SELECT 1 AS ok FROM lms.learner_reminders
          WHERE user_id = $1 AND reminder_type = 'live_session'
            AND scheduled_for = $2 LIMIT 1`,
        [userId, remindAt.toISOString()],
      );
      if (existing.length) return noStore({ ok: true, already: true, remindAt: remindAt.toISOString() });
      const cols = await pgQuery<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'lms' AND table_name = 'learner_reminders'`,
        [],
      ).catch(() => [] as { column_name: string }[]);
      const colSet = new Set(cols.map((c) => String(c.column_name)));
      const extraCols: string[] = [];
      const extraVals: unknown[] = [];
      const titleText = `Live session: ${String(session.title || "Session")}`;
      if (colSet.has("title")) { extraCols.push("title"); extraVals.push(titleText); }
      if (colSet.has("message")) { extraCols.push("message"); extraVals.push(titleText); }
      if (colSet.has("related_id")) { extraCols.push("related_id"); extraVals.push(sessionId); }
      if (colSet.has("session_id")) { extraCols.push("session_id"); extraVals.push(sessionId); }
      const colList = ["tenant_id", "user_id", "reminder_type", "scheduled_for", ...extraCols].join(", ");
      const placeholders = extraVals.map((_, i) => `$${i + 4}`).join(", ");
      await pgQuery(
        `INSERT INTO lms.learner_reminders (${colList})
         VALUES ($1::uuid, $2, 'live_session', $3${placeholders ? `, ${placeholders}` : ""})`,
        [TENANT_ID(), userId, remindAt.toISOString(), ...extraVals],
      );
      return noStore({ ok: true, already: false, remindAt: remindAt.toISOString() });
    }

    // ---- Share actions (§6.16.14): create a share link for a
    // resource the learner owns (token returned ONCE, here — it is
    // never listed back), create a study group, and invite a real
    // contact into a group the learner belongs to. The public
    // resolver at /shared/[token] is what makes a link real.
    if (reqSection === "share") {
      if (action === "create_link") {
        const resourceType = String(body.resourceType || "");
        const resourceId = String(body.resourceId || "");
        const expiresDaysRaw = Number(body.expiresDays);
        const expiresDays = [7, 30, 90].includes(expiresDaysRaw) ? expiresDaysRaw : null;
        if (!MSG_UUID_RE.test(resourceId)) {
          return noStore({ error: "resource_not_found" }, 404);
        }
        const ownership: Record<string, string> = {
          note: `SELECT 1 AS ok FROM lms.learner_notes WHERE id = $1::uuid AND learner_user_id = $2`,
          reading_list: `SELECT 1 AS ok FROM lms.reading_lists WHERE id = $1::uuid AND created_by = $2`,
          notebook_page: `SELECT 1 AS ok FROM lms.notebook_pages WHERE id = $1::uuid AND user_id = $2`,
        };
        const ownerSql = ownership[resourceType];
        if (!ownerSql) return noStore({ error: "unknown_resource" }, 400);
        const owned = await pgQuery<{ ok: number }>(ownerSql, [resourceId, userId]);
        if (!owned.length) return noStore({ error: "resource_not_found" }, 404);
        const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.shared_links
             (tenant_id, resource_type, resource_id, access_level, expires_at,
              share_token, created_by, is_active, current_views, share_url)
           VALUES ($1::uuid, $2, $3::uuid, 'view',
                   CASE WHEN $4::int IS NULL THEN NULL
                        ELSE now() + ($4::int || ' days')::interval END,
                   $5, $6, true, 0, $7)
           RETURNING id, expires_at`,
          [TENANT_ID(), resourceType, resourceId, expiresDays, token, userId, `/shared/${token}`],
        );
        const row = inserted[0];
        if (!row?.id) return noStore({ error: "Failed to create the link" }, 500);
        return noStore({
          ok: true,
          linkId: String(row.id),
          token,
          url: `/shared/${token}`,
          expiresAt: iso(row.expires_at),
        });
      }
      if (action === "create_group") {
        const name = String(body.name || "").trim().slice(0, 120);
        const description = String(body.description || "").trim().slice(0, 500);
        if (!name) return noStore({ error: "group_name_required" }, 400);
        const cols = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = 'peer_study_groups'`,
          [],
        ).catch(() => [] as { column_name: string }[]);
        const colSet = new Set(cols.map((c) => String(c.column_name)));
        const groupCols = ["tenant_id", "group_name", "description"];
        const groupVals: unknown[] = [TENANT_ID(), name, description || null];
        if (colSet.has("created_by")) { groupCols.push("created_by"); groupVals.push(userId); }
        if (colSet.has("is_active")) { groupCols.push("is_active"); groupVals.push(true); }
        const placeholders = groupVals.map((_, i) => `$${i + 1}`).join(", ");
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.peer_study_groups (${groupCols.join(", ")})
           VALUES (${placeholders})
           RETURNING id`,
          groupVals,
        );
        const groupId = inserted[0]?.id ? String(inserted[0].id) : null;
        if (!groupId) return noStore({ error: "Failed to create the group" }, 500);
        await pgQuery(
          `INSERT INTO lms.peer_study_group_members (tenant_id, group_id, learner_user_id, role, is_active)
           VALUES ($1::uuid, $2::uuid, $3, 'facilitator', true)`,
          [TENANT_ID(), groupId, userId],
        );
        return noStore({ ok: true, groupId });
      }
      if (action === "invite") {
        const groupId = String(body.groupId || "");
        const inviteeUserId = String(body.inviteeUserId || "");
        if (!MSG_UUID_RE.test(groupId) || !MSG_UUID_RE.test(inviteeUserId)) {
          return noStore({ error: "unknown_invite" }, 400);
        }
        if (inviteeUserId === userId) return noStore({ error: "cannot_invite_self" }, 400);
        const mine = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok FROM lms.peer_study_group_members
            WHERE group_id = $1::uuid AND learner_user_id = $2 AND is_active LIMIT 1`,
          [groupId, userId],
        );
        if (!mine.length) return noStore({ error: "not_a_member" }, 403);
        // The invitee must be one of the learner's real contacts
        // (same contact gate as message compose).
        const contact = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok WHERE
             EXISTS (SELECT 1 FROM lms.cohort_members mine
                       JOIN lms.cohort_members peer ON peer.cohort_id = mine.cohort_id
                      WHERE mine.learner_user_id = $2 AND peer.learner_user_id = $1
                        AND peer.status NOT IN ('dropped', 'withdrawn', 'removed'))
             OR EXISTS (SELECT 1 FROM lms.conversation_participants p
                          JOIN lms.conversation_participants m2
                            ON m2.conversation_id = p.conversation_id
                         WHERE p.user_id = $1 AND m2.user_id = $2
                           AND p.left_at IS NULL AND m2.left_at IS NULL)
           LIMIT 1`,
          [inviteeUserId, userId],
        );
        if (!contact.length) return noStore({ error: "not_a_contact" }, 403);
        const existing = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok FROM lms.peer_study_group_members
            WHERE group_id = $1::uuid AND learner_user_id = $2 AND is_active LIMIT 1`,
          [groupId, inviteeUserId],
        );
        if (existing.length) return noStore({ ok: true, already: true });
        await pgQuery(
          `INSERT INTO lms.peer_study_group_members (tenant_id, group_id, learner_user_id, role, is_active)
           VALUES ($1::uuid, $2::uuid, $3, 'member', true)`,
          [TENANT_ID(), groupId, inviteeUserId],
        );
        // §6.16.14.3 — the invite also goes out by email: the invitee
        // hears about the group outside the portal too. Best-effort
        // by design (the membership above is the record); a mail
        // failure is logged, never a failed invite.
        try {
          const groupRows = await pgQuery<{ group_name: string }>(
            `SELECT group_name FROM lms.peer_study_groups WHERE id = $1::uuid LIMIT 1`,
            [groupId],
          ).catch(() => [] as { group_name: string }[]);
          const { getSupabaseAdmin } = await import("@/lib/pawz-auth");
          const admin = getSupabaseAdmin() as any;
          const { data: invitee } = await admin.auth.admin.getUserById(inviteeUserId);
          const inviteeEmail = invitee?.user?.email as string | undefined;
          if (inviteeEmail) {
            const { sendEmail } = await import("@/lib/email");
            const groupName = groupRows[0]?.group_name || "a study group";
            await sendEmail({
              to: inviteeEmail,
              template: "learn_group_invite",
              subject: `You've been added to ${groupName} in the Learning Center`,
              html: `<p>Hi,</p><p>You've been added to <strong>${groupName}</strong> in the All About Pawz Learning Center. Open your Learning Center and look under Share / Study Groups to find it.</p><p>— All About Pawz</p>`,
            });
          }
        } catch (e) {
          console.error("[learn/sections] group invite email failed (membership saved):", e);
        }
        return noStore({ ok: true, already: false });
      }
      return noStore({ error: "unknown_action" }, 400);
    }

    // ---- Notebook actions (§6.16.11.2): create a notebook
    // (section), add a page to one of the learner's sections, and
    // star/unstar a page — all on the learner's own
    // lms.notebook_sections / lms.notebook_pages rows.
    if (reqSection === "notebook") {
      if (action === "create_section") {
        // §6.16.11.2.2 — creating from a template applies it: the
        // section takes the template's type, and its content seeds
        // the first page. (Before this, only the name carried over.)
        let template: Record<string, any> | null = null;
        const templateId = String(body.templateId || "");
        if (MSG_UUID_RE.test(templateId)) {
          const tRows = await pgQuery<Record<string, any>>(
            `SELECT id, name, template_type, content FROM lms.notebook_templates
              WHERE id = $1::uuid AND (user_id IS NULL OR user_id = $2 OR is_shared)
              LIMIT 1`,
            [templateId, userId],
          ).catch(() => [] as Record<string, any>[]);
          template = tRows[0] ?? null;
        }
        const name = (String(body.name || "").trim() || (template ? str(template.name) : "") || "").slice(0, 120);
        if (!name) return noStore({ error: "name_required" }, 400);
        const orderRows = await pgQuery<{ next_order: number }>(
          `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order
             FROM lms.notebook_sections WHERE user_id = $1`,
          [userId],
        );
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.notebook_sections (tenant_id, user_id, name, section_type, sort_order)
           VALUES ($1::uuid, $2, $3, $4, $5)
           RETURNING id`,
          [TENANT_ID(), userId, name, template ? (str(template.template_type) ?? "general") : "general", num(orderRows[0]?.next_order) || 1],
        );
        const sectionId = inserted[0]?.id ? String(inserted[0].id) : null;
        if (!sectionId) return noStore({ error: "Failed to create the notebook" }, 500);
        const templateContent = template ? str(template.content) : null;
        if (template && templateContent) {
          await pgQuery(
            `INSERT INTO lms.notebook_pages (tenant_id, user_id, section_id, title, content, content_text, page_type)
             VALUES ($1::uuid, $2, $3::uuid, $4, $5, $5, 'note')`,
            [TENANT_ID(), userId, sectionId, name, templateContent],
          ).catch(() => []);
        }
        return noStore({ ok: true, sectionId });
      }
      if (action === "ai_draft_page") {
        // §6.16.11.2.2 — the AI creation mode: the tutor drafts a
        // notebook page from the learner's prompt, saved as a real
        // page in their section.
        const sectionId = String(body.sectionId || "");
        const prompt = String(body.prompt || "").trim().slice(0, 500);
        if (!MSG_UUID_RE.test(sectionId)) {
          return noStore({ error: "section_not_found" }, 404);
        }
        if (!prompt) return noStore({ error: "prompt_required" }, 400);
        const owned = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok FROM lms.notebook_sections
            WHERE id = $1::uuid AND user_id = $2 AND NOT is_archived LIMIT 1`,
          [sectionId, userId],
        );
        if (!owned.length) return noStore({ error: "section_not_found" }, 404);
        const { gatewayChat } = await import("@/lib/ai/gateway");
        const draft = (
          await gatewayChat(
            [
              {
                role: "system",
                content:
                  "You draft a study notebook page for a learner. Write clear, organized notes in plain markdown: a short title line starting with '# ', then sections with bullet points. No preamble, no meta commentary.",
              },
              { role: "user", content: prompt },
            ],
            { maxTokens: 900, feature: "lms_notebook_ai_draft" },
          )
        )?.trim();
        if (!draft) return noStore({ error: "ai_unavailable" }, 502);
        const firstLine = draft.split("\n")[0].replace(/^#+\s*/, "").trim();
        const title = (firstLine || prompt).slice(0, 200);
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.notebook_pages (tenant_id, user_id, section_id, title, content, content_text, page_type)
           VALUES ($1::uuid, $2, $3::uuid, $4, $5, $5, 'note')
           RETURNING id`,
          [TENANT_ID(), userId, sectionId, title, draft],
        );
        const pageId = inserted[0]?.id ? String(inserted[0].id) : null;
        if (!pageId) return noStore({ error: "Failed to save the draft" }, 500);
        return noStore({ ok: true, pageId });
      }
      if (action === "create_page") {
        const sectionId = String(body.sectionId || "");
        const title = String(body.title || "").trim().slice(0, 200);
        if (!MSG_UUID_RE.test(sectionId)) {
          return noStore({ error: "section_not_found" }, 404);
        }
        if (!title) return noStore({ error: "title_required" }, 400);
        const owned = await pgQuery<{ ok: number }>(
          `SELECT 1 AS ok FROM lms.notebook_sections
            WHERE id = $1::uuid AND user_id = $2 AND NOT is_archived LIMIT 1`,
          [sectionId, userId],
        );
        if (!owned.length) return noStore({ error: "section_not_found" }, 404);
        const inserted = await pgQuery<Record<string, any>>(
          `INSERT INTO lms.notebook_pages (tenant_id, user_id, section_id, title, page_type)
           VALUES ($1::uuid, $2, $3::uuid, $4, 'note')
           RETURNING id`,
          [TENANT_ID(), userId, sectionId, title],
        );
        const pageId = inserted[0]?.id ? String(inserted[0].id) : null;
        if (!pageId) return noStore({ error: "Failed to create the page" }, 500);
        return noStore({ ok: true, pageId });
      }
      if (action === "star_page") {
        const pageId = String(body.pageId || "");
        if (!MSG_UUID_RE.test(pageId)) return noStore({ error: "page_not_found" }, 404);
        const updated = await pgQuery<Record<string, any>>(
          `UPDATE lms.notebook_pages SET is_starred = $3, updated_at = now()
            WHERE id = $1::uuid AND user_id = $2
            RETURNING id`,
          [pageId, userId, Boolean(body.starred)],
        );
        if (!updated.length) return noStore({ error: "page_not_found" }, 404);
        return noStore({ ok: true, pageId, starred: Boolean(body.starred) });
      }
      return noStore({ error: "unknown_action" }, 400);
    }

    if (reqSection !== "messages") {
      return noStore({ error: "unknown_section" }, 400);
    }

    const isParticipant = async (conversationId: string): Promise<boolean> => {
      const rows = await pgQuery<{ ok: number }>(
        `SELECT 1 AS ok FROM lms.conversation_participants
          WHERE conversation_id = $1::uuid AND user_id = $2 AND left_at IS NULL
          LIMIT 1`,
        [conversationId, userId],
      );
      return rows.length > 0;
    };

    if (action === "mark_read") {
      const conversationId = String(body.conversationId || "");
      if (!MSG_UUID_RE.test(conversationId)) {
        return noStore({ error: "conversation_not_found" }, 404);
      }
      if (!(await isParticipant(conversationId))) {
        return noStore({ error: "not_a_participant" }, 403);
      }
      await pgQuery(
        `UPDATE lms.conversation_participants
            SET last_read_at = now()
          WHERE conversation_id = $1::uuid AND user_id = $2`,
        [conversationId, userId],
      );
      return noStore({ ok: true });
    }

    if (action === "reply") {
      const conversationId = String(body.conversationId || "");
      const text = String(body.body || "").trim();
      if (!MSG_UUID_RE.test(conversationId)) {
        return noStore({ error: "conversation_not_found" }, 404);
      }
      if (!text) return noStore({ error: "empty_message" }, 400);
      if (text.length > 4000) return noStore({ error: "message_too_long" }, 400);
      if (!(await isParticipant(conversationId))) {
        return noStore({ error: "not_a_participant" }, 403);
      }
      const inserted = await pgQuery<Record<string, any>>(
        `INSERT INTO lms.conversation_messages (tenant_id, conversation_id, sender_id, body)
         VALUES ($1::uuid, $2::uuid, $3, $4)
         RETURNING id, created_at`,
        [TENANT_ID(), conversationId, userId, text],
      );
      await pgQuery(
        `UPDATE lms.conversations SET last_message_at = now() WHERE id = $1::uuid`,
        [conversationId],
      );
      await pgQuery(
        `UPDATE lms.conversation_participants
            SET last_read_at = now()
          WHERE conversation_id = $1::uuid AND user_id = $2`,
        [conversationId, userId],
      );
      const row = inserted[0] ?? {};
      return noStore({
        ok: true,
        message: {
          id: row.id ? String(row.id) : null,
          body: text,
          isSelf: true,
          createdAt: iso(row.created_at),
        },
      });
    }

    if (action === "compose") {
      const recipientUserId = String(body.recipientUserId || "");
      const subject = String(body.subject || "").trim().slice(0, 200);
      const text = String(body.body || "").trim();
      if (!MSG_UUID_RE.test(recipientUserId) || recipientUserId === userId) {
        return noStore({ error: "unknown_recipient" }, 400);
      }
      if (!text) return noStore({ error: "empty_message" }, 400);
      if (text.length > 4000) return noStore({ error: "message_too_long" }, 400);
      // Contact gate: the recipient must be reachable through the same
      // real relationships the contacts list is built from.
      const enrollmentRows = await pgQuery<{ course_id: string }>(
        `SELECT DISTINCT course_id FROM lms.enrollments
          WHERE learner_user_id = $1 AND status NOT IN ('dropped', 'withdrawn', 'cancelled')`,
        [userId],
      );
      const courseIds = enrollmentRows.map((r) => String(r.course_id));
      const contactRows = await pgQuery<{ ok: number }>(
        `SELECT 1 AS ok WHERE
           EXISTS (SELECT 1 FROM lms.course_instructors ci
                    WHERE ci.instructor_user_id = $1 AND ci.is_active
                      AND ci.course_id = ANY($2::uuid[]))
           OR EXISTS (SELECT 1 FROM lms.cohort_members mine
                        JOIN lms.cohort_members peer ON peer.cohort_id = mine.cohort_id
                       WHERE mine.learner_user_id = $3 AND peer.learner_user_id = $1
                         AND peer.status NOT IN ('dropped', 'withdrawn', 'removed'))
           OR EXISTS (SELECT 1 FROM lms.conversation_participants p
                        JOIN lms.conversation_participants mine
                          ON mine.conversation_id = p.conversation_id
                       WHERE p.user_id = $1 AND mine.user_id = $3
                         AND p.left_at IS NULL AND mine.left_at IS NULL)
         LIMIT 1`,
        [recipientUserId, courseIds, userId],
      );
      if (!contactRows.length) {
        return noStore({ error: "not_a_contact" }, 403);
      }
      const convo = await pgQuery<Record<string, any>>(
        `INSERT INTO lms.conversations (tenant_id, title, conversation_type, created_by)
         VALUES ($1::uuid, $2, 'direct', $3)
         RETURNING id`,
        [TENANT_ID(), subject || "Conversation", userId],
      );
      const conversationId = convo[0]?.id ? String(convo[0].id) : null;
      if (!conversationId) {
        return noStore({ error: "Failed to start the conversation" }, 500);
      }
      await pgQuery(
        `INSERT INTO lms.conversation_participants (tenant_id, conversation_id, user_id, role)
         VALUES ($1::uuid, $2::uuid, $3, 'member'), ($1::uuid, $2::uuid, $4, 'member')`,
        [TENANT_ID(), conversationId, userId, recipientUserId],
      );
      await pgQuery(
        `INSERT INTO lms.conversation_messages (tenant_id, conversation_id, sender_id, body)
         VALUES ($1::uuid, $2::uuid, $3, $4)`,
        [TENANT_ID(), conversationId, userId, text],
      );
      await pgQuery(
        `UPDATE lms.conversations SET last_message_at = now() WHERE id = $1::uuid`,
        [conversationId],
      );
      return noStore({ ok: true, conversationId });
    }

    return noStore({ error: "unknown_action" }, 400);
  } catch (err) {
    console.error("[POST /api/customer/learn/sections]", err);
    return noStore({ error: "Failed to save your message" }, 500);
  }
}
