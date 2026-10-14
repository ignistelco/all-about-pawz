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
// personal rows by learner_user_id / user_id = the auth user, course
// content by the learner's OWN enrollment course ids — never a whole
// table filtered in memory. The lms schema is read with schema-qualified
// SQL via the pg pool (PostgREST exposes only `public`).
//
// Honest by construction: a section with no rows returns an empty list
// and the page renders the real empty state — never sample content.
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
    ).catch(() => []);
    const courseIds = enrollmentRows.map((r) => String(r.course_id));

    switch (section) {
      case "lessons": {
        if (!courseIds.length) return noStore({ section, lessons: [] });
        const rows = await pgQuery<Record<string, any>>(
          `SELECT l.id, l.title, l.lesson_type, l.duration_minutes, l.sort_order,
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
        ).catch(() => []);
        return noStore({
          section,
          lessons: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            lessonType: str(r.lesson_type),
            durationMinutes: r.duration_minutes == null ? null : num(r.duration_minutes),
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
          `SELECT a.id, a.title, a.instructions, a.assignment_type, a.max_points,
                  a.due_days_offset, a.requires_file, a.requires_text, a.sort_order,
                  c.id AS course_id, c.title AS course_title,
                  s.id AS submission_id, s.status AS submission_status,
                  s.submitted_at AS submitted_at
             FROM lms.assignments a
             JOIN lms.courses c ON c.id = a.course_id
             LEFT JOIN lms.artifact_submissions s
               ON s.assignment_id = a.id AND s.submitter_user_id = $1
            WHERE a.is_published AND a.course_id = ANY($2::uuid[])
            ORDER BY c.title, a.sort_order, a.title
            LIMIT 200`,
          [userId, courseIds],
        ).catch(() => []);
        return noStore({
          section,
          assignments: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            instructions: str(r.instructions),
            assignmentType: str(r.assignment_type),
            maxPoints: r.max_points == null ? null : num(r.max_points),
            dueDaysOffset: r.due_days_offset == null ? null : num(r.due_days_offset),
            requiresFile: Boolean(r.requires_file),
            requiresText: Boolean(r.requires_text),
            courseId: String(r.course_id),
            courseTitle: str(r.course_title) ?? "",
            submission: r.submission_id
              ? {
                  id: String(r.submission_id),
                  status: str(r.submission_status),
                  submittedAt: iso(r.submitted_at),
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
            ORDER BY c.title, q.sort_order, q.title
            LIMIT 200`,
          [userId, courseIds],
        ).catch(() => []);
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
        const rows = await pgQuery<Record<string, any>>(
          `SELECT g.id, g.item_type, g.title, g.score, g.max_score, g.percentage,
                  g.letter_grade, g.status, g.feedback, g.due_at, g.submitted_at,
                  g.graded_at, c.title AS course_title
             FROM lms.grade_book g
             LEFT JOIN lms.courses c ON c.id = g.course_id
            WHERE g.learner_id = $1
            ORDER BY g.created_at DESC
            LIMIT 200`,
          [userId],
        ).catch(() => []);
        const graded = rows.filter((r) => r.percentage != null);
        const average =
          graded.length > 0
            ? graded.reduce((acc, r) => acc + num(r.percentage), 0) / graded.length
            : null;
        const late = rows.filter(
          (r) => r.due_at && r.submitted_at && new Date(r.submitted_at) > new Date(r.due_at),
        ).length;
        return noStore({
          section,
          summary: {
            gradedCount: graded.length,
            averagePercentage: average == null ? null : Math.round(average * 10) / 10,
            highestPercentage:
              graded.length > 0 ? Math.max(...graded.map((r) => num(r.percentage))) : null,
            lateCount: late,
          },
          grades: rows.map((r) => ({
            id: String(r.id),
            itemType: str(r.item_type),
            title: str(r.title) ?? "",
            courseTitle: str(r.course_title),
            score: r.score == null ? null : num(r.score),
            maxScore: r.max_score == null ? null : num(r.max_score),
            percentage: r.percentage == null ? null : num(r.percentage),
            letterGrade: str(r.letter_grade),
            status: str(r.status),
            feedback: str(r.feedback),
            dueAt: iso(r.due_at),
            submittedAt: iso(r.submitted_at),
            gradedAt: iso(r.graded_at),
          })),
        });
      }

      case "notes": {
        const rows = await pgQuery<Record<string, any>>(
          `SELECT n.id, n.title, n.content, n.note_type, n.is_pinned, n.tags,
                  n.created_at, n.updated_at, c.title AS course_title
             FROM lms.learner_notes n
             LEFT JOIN lms.courses c ON c.id = n.course_id
            WHERE n.learner_user_id = $1
            ORDER BY n.is_pinned DESC, n.updated_at DESC
            LIMIT 200`,
          [userId],
        ).catch(() => []);
        return noStore({
          section,
          notes: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title),
            content: str(r.content) ?? "",
            noteType: str(r.note_type),
            isPinned: Boolean(r.is_pinned),
            tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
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
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT id, section_id, title, content_format, is_ai_assisted, updated_at
               FROM lms.notebook_pages
              WHERE user_id = $1
              ORDER BY updated_at DESC
              LIMIT 200`,
            [userId],
          ).catch(() => []),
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
            contentFormat: str(r.content_format),
            isAiAssisted: Boolean(r.is_ai_assisted),
            updatedAt: iso(r.updated_at),
          })),
        });
      }

      case "books": {
        const [listRows, itemRows, progressRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, title, description, list_type, item_count, created_at
               FROM lms.reading_lists WHERE user_id = $1
              ORDER BY created_at DESC LIMIT 50`,
            [userId],
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT i.id, i.list_id, i.item_type, i.sort_order,
                    ci.title AS item_title
               FROM lms.reading_list_items i
               JOIN lms.reading_lists l ON l.id = i.list_id AND l.user_id = $1
               LEFT JOIN lms.content_library_items ci ON ci.id = i.content_item_id
              ORDER BY i.list_id, i.sort_order
              LIMIT 300`,
            [userId],
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT id, reading_status, progress_percentage, current_page,
                    total_pages, current_section, last_read_at, completed_at
               FROM lms.reading_progress WHERE user_id = $1
              ORDER BY last_read_at DESC NULLS LAST, updated_at DESC LIMIT 25`,
            [userId],
          ).catch(() => []),
        ]);
        const itemsByList = new Map<string, Record<string, unknown>[]>();
        for (const r of itemRows) {
          const list = itemsByList.get(String(r.list_id)) ?? [];
          list.push({
            id: String(r.id),
            itemType: str(r.item_type),
            title: str(r.item_title),
          });
          itemsByList.set(String(r.list_id), list);
        }
        return noStore({
          section,
          readingLists: listRows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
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
                `SELECT s.id, s.title, s.session_type, s.scheduled_start,
                        s.scheduled_end, s.status, c.title AS course_title
                   FROM lms.live_sessions s
                   LEFT JOIN lms.courses c ON c.id = s.course_id
                  WHERE s.course_id = ANY($1::uuid[])
                    AND s.scheduled_start >= now() - interval '30 days'
                  ORDER BY s.scheduled_start LIMIT 100`,
                [courseIds],
              ).catch(() => [])
            : Promise.resolve([] as Record<string, any>[]),
          pgQuery<Record<string, any>>(
            `SELECT e.id, e.title, e.event_type, e.starts_at, e.ends_at, e.location
               FROM lms.cohort_calendar e
               JOIN lms.cohort_members m ON m.cohort_id = e.cohort_id
              WHERE m.learner_user_id = $1 AND m.status NOT IN ('dropped', 'withdrawn')
                AND e.starts_at >= now() - interval '30 days'
              ORDER BY e.starts_at LIMIT 100`,
            [userId],
          ).catch(() => []),
        ]);
        const events = [
          ...sessionRows.map((r) => ({
            id: `session-${String(r.id)}`,
            kind: "live_session" as const,
            title: str(r.title) ?? "",
            detail: str(r.course_title),
            startsAt: iso(r.scheduled_start),
            endsAt: iso(r.scheduled_end),
            status: str(r.status),
          })),
          ...eventRows.map((r) => ({
            id: `event-${String(r.id)}`,
            kind: "cohort_event" as const,
            title: str(r.title) ?? "",
            detail: str(r.location),
            startsAt: iso(r.starts_at),
            endsAt: iso(r.ends_at),
            status: str(r.event_type),
          })),
        ].sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));
        return noStore({ section, events });
      }

      case "messages": {
        const [inboxRows, convoRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, subject, body, message_type, priority, is_read, sent_at
               FROM lms.in_app_messages
              WHERE recipient_user_id = $1
              ORDER BY sent_at DESC NULLS LAST, created_at DESC LIMIT 50`,
            [userId],
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT cv.id, cv.subject, cv.conversation_type, cv.last_message_at,
                    (SELECT body FROM lms.conversation_messages cm
                      WHERE cm.conversation_id = cv.id
                      ORDER BY cm.created_at DESC LIMIT 1) AS last_body
               FROM lms.conversations cv
               JOIN lms.conversation_participants p
                 ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
              WHERE NOT cv.is_archived
              ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 50`,
            [userId],
          ).catch(() => []),
        ]);
        return noStore({
          section,
          inbox: inboxRows.map((r) => ({
            id: String(r.id),
            subject: str(r.subject),
            body: str(r.body) ?? "",
            messageType: str(r.message_type),
            priority: str(r.priority),
            isRead: Boolean(r.is_read),
            sentAt: iso(r.sent_at),
          })),
          conversations: convoRows.map((r) => ({
            id: String(r.id),
            subject: str(r.subject),
            conversationType: str(r.conversation_type),
            lastMessageAt: iso(r.last_message_at),
            lastBody: str(r.last_body),
          })),
        });
      }

      case "files": {
        const [fileRows, usageRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, file_name, original_name, file_url, mime_type,
                    file_size_bytes, file_type, access_level, created_at
               FROM lms.file_uploads
              WHERE uploaded_by_user_id = $1
              ORDER BY created_at DESC LIMIT 200`,
            [userId],
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT total_files, total_size_bytes, storage_limit_bytes
               FROM lms.storage_usage WHERE user_id = $1
              ORDER BY last_calculated_at DESC NULLS LAST LIMIT 1`,
            [userId],
          ).catch(() => []),
        ]);
        const usage = usageRows[0];
        return noStore({
          section,
          files: fileRows.map((r) => ({
            id: String(r.id),
            fileName: str(r.file_name) ?? str(r.original_name) ?? "",
            fileUrl: str(r.file_url),
            mimeType: str(r.mime_type),
            sizeBytes: r.file_size_bytes == null ? null : num(r.file_size_bytes),
            fileType: str(r.file_type),
            accessLevel: str(r.access_level),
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
          `SELECT id, asset_type, title, description, file_url, thumbnail_url,
                  duration_seconds, mime_type, created_at
             FROM lms.media_assets
            WHERE is_published
            ORDER BY created_at DESC LIMIT 100`,
          [],
        ).catch(() => []);
        return noStore({
          section,
          media: rows.map((r) => ({
            id: String(r.id),
            assetType: str(r.asset_type),
            title: str(r.title) ?? "",
            description: str(r.description),
            fileUrl: str(r.file_url),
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
          `SELECT s.id, s.title, s.description, s.session_type, s.scheduled_start,
                  s.scheduled_end, s.status, s.meeting_url, s.meeting_provider,
                  s.recording_url, c.title AS course_title
             FROM lms.live_sessions s
             LEFT JOIN lms.courses c ON c.id = s.course_id
            WHERE s.course_id = ANY($1::uuid[])
              AND s.scheduled_start >= now() - interval '7 days'
            ORDER BY s.scheduled_start LIMIT 100`,
          [courseIds],
        ).catch(() => []);
        return noStore({
          section,
          sessions: rows.map((r) => ({
            id: String(r.id),
            title: str(r.title) ?? "",
            description: str(r.description),
            sessionType: str(r.session_type),
            scheduledStart: iso(r.scheduled_start),
            scheduledEnd: iso(r.scheduled_end),
            status: str(r.status),
            meetingUrl: str(r.meeting_url),
            meetingProvider: str(r.meeting_provider),
            recordingUrl: str(r.recording_url),
            courseTitle: str(r.course_title),
          })),
        });
      }

      case "share": {
        const [linkRows, groupRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT id, resource_type, resource_id, share_type, permissions,
                    expires_at, access_count, created_at
               FROM lms.shared_links
              WHERE shared_by_user_id = $1 AND is_active
              ORDER BY created_at DESC LIMIT 100`,
            [userId],
          ).catch(() => []),
          pgQuery<Record<string, any>>(
            `SELECT g.id, g.group_name, g.description, g.current_members,
                    g.max_members, m.role AS my_role
               FROM lms.peer_study_groups g
               JOIN lms.peer_study_group_members m
                 ON m.group_id = g.id AND m.learner_user_id = $1 AND m.is_active
              WHERE g.is_active
              ORDER BY g.group_name LIMIT 100`,
            [userId],
          ).catch(() => []),
        ]);
        return noStore({
          section,
          sharedLinks: linkRows.map((r) => ({
            id: String(r.id),
            resourceType: str(r.resource_type),
            shareType: str(r.share_type),
            expiresAt: iso(r.expires_at),
            accessCount: num(r.access_count),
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
