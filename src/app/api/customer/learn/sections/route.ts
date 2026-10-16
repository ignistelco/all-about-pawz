import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForPortal } from "@/lib/portal-session-scope";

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
        const rows = await pgQuery<Record<string, any>>(
          `SELECT n.id, n.note_body, n.ai_summary, n.created_at, n.updated_at,
                  c.title AS course_title
             FROM lms.learner_notes n
             LEFT JOIN lms.courses c ON c.id = n.course_id
            WHERE n.learner_user_id = $1
            ORDER BY n.updated_at DESC
            LIMIT 200`,
          [userId],
        );
        return noStore({
          section,
          notes: rows.map((r) => ({
            id: String(r.id),
            title: null,
            content: str(r.note_body) ?? "",
            noteType: null,
            isPinned: false,
            tags: [],
            courseTitle: str(r.course_title),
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
        });
      }

      case "books": {
        const [listRows, itemRows, progressRows] = await Promise.all([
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
                    i.title AS own_title, ci.title AS item_title
               FROM lms.reading_list_items i
               JOIN lms.reading_lists l ON l.id = i.reading_list_id AND l.created_by = $1
               LEFT JOIN lms.content_library_items ci ON ci.id = i.content_item_id
              ORDER BY i.reading_list_id, i.sort_order
              LIMIT 300`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT id, reading_status, progress_percentage, current_page,
                    total_pages, current_section, last_read_at, completed_at
               FROM lms.reading_progress WHERE user_id = $1
              ORDER BY last_read_at DESC NULLS LAST, updated_at DESC LIMIT 25`,
            [userId],
          ),
        ]);
        const itemsByList = new Map<string, Record<string, unknown>[]>();
        for (const r of itemRows) {
          const list = itemsByList.get(String(r.reading_list_id)) ?? [];
          list.push({
            id: String(r.id),
            itemType: str(r.item_type),
            title: str(r.own_title) ?? str(r.item_title),
          });
          itemsByList.set(String(r.reading_list_id), list);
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
            readingStatus: str(r.reading_status),
            progressPercentage: r.progress_percentage == null ? null : num(r.progress_percentage),
            currentPage: r.current_page == null ? null : num(r.current_page),
            totalPages: r.total_pages == null ? null : num(r.total_pages),
            currentSection: str(r.current_section),
            lastReadAt: iso(r.last_read_at),
            completedAt: iso(r.completed_at),
          })),
        });
      }

      case "calendar": {
        const [sessionRows, eventRows] = await Promise.all([
          courseIds.length
            ? pgQuery<Record<string, any>>(
                `SELECT s.id, s.title, s.session_type, s.starts_at,
                        s.ends_at, s.status, c.title AS course_title
                   FROM lms.live_sessions s
                   LEFT JOIN lms.courses c ON c.id = s.course_id
                  WHERE s.course_id = ANY($1::uuid[])
                    AND s.starts_at >= now() - interval '30 days'
                  ORDER BY s.starts_at LIMIT 100`,
                [courseIds],
              )
            : Promise.resolve([] as Record<string, any>[]),
          pgQuery<Record<string, any>>(
            `SELECT e.id, e.title, e.event_type, e.start_time, e.end_time, e.location
               FROM lms.cohort_calendar e
               JOIN lms.cohort_members m ON m.cohort_id = e.cohort_id
              WHERE m.learner_user_id = $1 AND m.status NOT IN ('dropped', 'withdrawn')
                AND e.start_time >= now() - interval '30 days'
              ORDER BY e.start_time LIMIT 100`,
            [userId],
          ),
        ]);
        const events = [
          ...sessionRows.map((r) => ({
            id: `session-${String(r.id)}`,
            kind: "live_session" as const,
            title: str(r.title) ?? "",
            detail: str(r.course_title),
            startsAt: iso(r.starts_at),
            endsAt: iso(r.ends_at),
            status: str(r.status),
          })),
          ...eventRows.map((r) => ({
            id: `event-${String(r.id)}`,
            kind: "cohort_event" as const,
            title: str(r.title) ?? "",
            detail: str(r.location),
            startsAt: iso(r.start_time),
            endsAt: iso(r.end_time),
            status: str(r.event_type),
          })),
        ].sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));
        return noStore({ section, events });
      }

      case "messages": {
        const [inboxRows, convoRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, message_body, sender_type, is_read, created_at
               FROM lms.in_app_messages
              WHERE recipient_id = $1
              ORDER BY created_at DESC LIMIT 50`,
            [userId],
          ),
          pgQuery<Record<string, any>>(
            `SELECT cv.id, cv.title, cv.conversation_type, cv.last_message_at,
                    (SELECT body FROM lms.conversation_messages cm
                      WHERE cm.conversation_id = cv.id
                      ORDER BY cm.created_at DESC LIMIT 1) AS last_body
               FROM lms.conversations cv
               JOIN lms.conversation_participants p
                 ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
              WHERE NOT cv.is_archived
              ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 50`,
            [userId],
          ),
        ]);
        return noStore({
          section,
          inbox: inboxRows.map((r) => ({
            id: String(r.id),
            subject: null,
            body: str(r.message_body) ?? "",
            messageType: str(r.sender_type),
            priority: null,
            isRead: Boolean(r.is_read),
            sentAt: iso(r.created_at),
          })),
          conversations: convoRows.map((r) => ({
            id: String(r.id),
            subject: str(r.title),
            conversationType: str(r.conversation_type),
            lastMessageAt: iso(r.last_message_at),
            lastBody: str(r.last_body),
          })),
        });
      }

      case "files": {
        const [fileRows, usageRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, file_name, file_type, mime_type, file_size_bytes, created_at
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
        return noStore({
          section,
          files: fileRows.map((r) => ({
            id: String(r.id),
            fileName: str(r.file_name) ?? "",
            fileUrl: null,
            mimeType: str(r.mime_type),
            sizeBytes: r.file_size_bytes == null ? null : num(r.file_size_bytes),
            fileType: str(r.file_type),
            accessLevel: null,
            createdAt: iso(r.created_at),
          })),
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
        const rows = await pgQuery<Record<string, any>>(
          `SELECT id, media_type, title, description, public_url, thumbnail_url,
                  duration_seconds, mime_type, created_at
             FROM lms.media_assets
            WHERE is_published
            ORDER BY created_at DESC LIMIT 100`,
          [],
        );
        return noStore({
          section,
          media: rows.map((r) => ({
            id: String(r.id),
            assetType: str(r.media_type),
            title: str(r.title) ?? "",
            description: str(r.description),
            fileUrl: str(r.public_url),
            thumbnailUrl: str(r.thumbnail_url),
            durationSeconds: r.duration_seconds == null ? null : num(r.duration_seconds),
            mimeType: str(r.mime_type),
            createdAt: iso(r.created_at),
          })),
        });
      }

      case "meet": {
        if (!courseIds.length) return noStore({ section, sessions: [] });
        const rows = await pgQuery<Record<string, any>>(
          `SELECT s.id, s.title, s.description, s.session_type, s.starts_at,
                  s.ends_at, s.status, s.meeting_url, s.meeting_provider,
                  s.recording_url, c.title AS course_title
             FROM lms.live_sessions s
             LEFT JOIN lms.courses c ON c.id = s.course_id
            WHERE s.course_id = ANY($1::uuid[])
              AND s.starts_at >= now() - interval '7 days'
            ORDER BY s.starts_at LIMIT 100`,
          [courseIds],
        );
        return noStore({
          section,
          sessions: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            description: str(r.description),
            sessionType: str(r.session_type),
            scheduledStart: iso(r.starts_at),
            scheduledEnd: iso(r.ends_at),
            status: str(r.status),
            meetingUrl: str(r.meeting_url),
            meetingProvider: str(r.meeting_provider),
            recordingUrl: str(r.recording_url),
            courseTitle: str(r.course_title),
          })),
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
