import { NextRequest, NextResponse } from "next/server";
import { pgQuery, pgQueryStrict } from "@/lib/pg";
import { supabaseConfig, supabaseReady } from "@/lib/repo";
import {
  allWorkItems,
  assignmentStates,
  classroomLearner,
  iso,
  learnerTenant,
  loadCourseWork,
  num,
  resolveCourse,
  visibleCourses,
} from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/workspace — the canvas's desk, re-pointed from the island
// workspace tables to real lms stores for the signed-in learner:
//   notes       — lms.learner_notes (the customer notes routes' shape)
//   files       — lms.file_uploads (bytes in the customer-documents
//                 storage bucket under learn/<userId>/, the customer
//                 learn files route's storage_path convention)
//   assignments — states derived from lms.artifact_submissions +
//                 lms.quiz_attempts (same derivation as /api/school)
//   messages    — lms.conversations / conversation_messages the
//                 learner participates in
//   events      — [] : the platform has NO learner-writable event
//                 store (cohort_calendar is cohort-owned), so reads
//                 are honestly empty and save-event answers an honest
//                 error the canvas surfaces — never a silent drop.

const BUCKET = "customer-documents";
const MAX_BYTES = 10 * 1024 * 1024;

let noteColsCache: Set<string> | null = null;
async function noteColumns(): Promise<Set<string>> {
  if (noteColsCache) return noteColsCache;
  const cols = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = 'learner_notes'`,
    [],
  ).catch(() => [] as { column_name: string }[]);
  noteColsCache = new Set(cols.map((c) => String(c.column_name)));
  return noteColsCache;
}

async function hasStoragePathColumn(): Promise<boolean> {
  const cols = await pgQuery<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'lms' AND table_name = 'file_uploads'
        AND column_name = 'storage_path'`,
    [],
  ).catch(() => [] as { column_name: string }[]);
  return cols.length > 0;
}

function categoryFor(mime: string, name: string): string {
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m === "application/pdf" || m.includes("document") || m.includes("text")) return "document";
  if (m.includes("spreadsheet") || name.toLowerCase().endsWith(".csv")) return "spreadsheet";
  if (m.includes("presentation")) return "presentation";
  return "file";
}

async function snapshot(userId: string, learnerName: string) {
  const courses = await visibleCourses(userId);
  const numericByUuid = new Map(courses.map((c) => [c.uuid, c.numericId]));
  const cols = await noteColumns();
  const hasTitle = cols.has("title");

  const [noteRows, sharedNoteRows, fileRows, messageRows, statesResult] = await Promise.all([
    pgQuery<Record<string, any>>(
      `SELECT n.id, n.note_body, n.course_id, n.updated_at, n.visibility${hasTitle ? ", n.title" : ""}
         FROM lms.learner_notes n
        WHERE n.learner_user_id = $1
        ORDER BY n.updated_at DESC LIMIT 200`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    // §6.16.2.7.3 — cohort-shared notes: notes cohort-mates marked
    // 'cohort' on courses we share a cohort in.
    pgQuery<Record<string, any>>(
      `SELECT DISTINCT n.id, n.note_body, n.course_id, n.updated_at,
              n.learner_user_id,
              (SELECT lp.preferred_name FROM lms.learner_profiles lp
                WHERE lp.user_id = n.learner_user_id
                ORDER BY lp.created_at ASC LIMIT 1) AS author_name${hasTitle ? ", n.title" : ""}
         FROM lms.learner_notes n
         JOIN lms.cohort_members cm_peer
           ON cm_peer.learner_user_id = n.learner_user_id AND cm_peer.status NOT IN ('dropped', 'withdrawn', 'removed')
         JOIN lms.cohort_members cm_mine
           ON cm_mine.cohort_id = cm_peer.cohort_id AND cm_mine.learner_user_id = $1
         JOIN lms.cohorts co ON co.id = cm_peer.cohort_id AND co.course_id = n.course_id
        WHERE n.visibility = 'cohort' AND n.learner_user_id <> $1
        ORDER BY n.updated_at DESC LIMIT 100`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    pgQuery<Record<string, any>>(
      `SELECT id, file_name, file_type, mime_type, file_size_bytes, created_at
         FROM lms.file_uploads
        WHERE user_id = $1
        ORDER BY created_at DESC LIMIT 200`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    pgQuery<Record<string, any>>(
      `SELECT cm.id, cm.sender_id, cm.message_type, cm.body, cm.created_at, cv.title AS convo_title
         FROM lms.conversation_messages cm
         JOIN lms.conversations cv ON cv.id = cm.conversation_id
         JOIN lms.conversation_participants p
           ON p.conversation_id = cv.id AND p.user_id = $1 AND p.left_at IS NULL
        WHERE NOT cv.is_archived
        ORDER BY cm.created_at ASC
        LIMIT 50`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    assignmentStates(userId, courses),
  ]);

  const assignments: { courseId: number; assignmentKey: string; status: string }[] = [];
  for (const course of courses) {
    const states = statesResult.states.get(course.uuid);
    const work = await loadCourseWork(course.uuid);
    for (const item of allWorkItems(work)) {
      assignments.push({
        courseId: course.numericId,
        assignmentKey: item.key,
        status: states?.get(item.key) || "Not started",
      });
    }
  }

  return {
    notes: [
      ...noteRows.map((n) => ({
        id: String(n.id),
        courseId: n.course_id ? (numericByUuid.get(String(n.course_id)) ?? null) : null,
        title: hasTitle ? (n.title == null ? null : String(n.title)) : null,
        body: String(n.note_body || ""),
        updatedAt: iso(n.updated_at),
        mine: true,
        shared: false,
        visibility: String(n.visibility || "private"),
        authorName: null as string | null,
      })),
      ...sharedNoteRows.map((n) => ({
        id: String(n.id),
        courseId: n.course_id ? (numericByUuid.get(String(n.course_id)) ?? null) : null,
        title: hasTitle ? (n.title == null ? null : String(n.title)) : null,
        body: String(n.note_body || ""),
        updatedAt: iso(n.updated_at),
        mine: false,
        shared: true,
        visibility: "cohort",
        authorName: n.author_name ? String(n.author_name) : null,
      })),
    ],
    events: [] as any[],
    files: fileRows.map((f) => ({
      id: String(f.id),
      name: String(f.file_name || ""),
      mime: String(f.mime_type || f.file_type || "application/octet-stream"),
      size: f.file_size_bytes == null ? 0 : num(f.file_size_bytes),
      createdAt: iso(f.created_at),
    })),
    assignments,
    messages: messageRows.map((m) => {
      const isSelf =
        String(m.message_type || "") !== "system" &&
        m.sender_id != null &&
        String(m.sender_id) === userId;
      const other =
        String(m.message_type || "") === "system"
          ? "Professor"
          : String(m.convo_title || "Classroom");
      return {
        id: String(m.id),
        sender: isSelf ? learnerName : other,
        recipient: isSelf ? String(m.convo_title || "Classroom co-host") : learnerName,
        content: String(m.body || ""),
        createdAt: iso(m.created_at),
      };
    }),
    evidence: [] as any[],
  };
}

export async function GET() {
  try {
    const learner = await classroomLearner();
    if (!learner) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    return NextResponse.json(await snapshot(learner.userId, learner.name));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unauthorized" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const learner = await classroomLearner();
    if (!learner) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    const userId = learner.userId;
    const type = request.headers.get("content-type") || "";

    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Choose a file." }, { status: 400 });
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json({ error: "Files must be under 10 MB." }, { status: 400 });
      }
      // Same storage convention as /api/customer/learn/files: bytes in
      // the customer-documents bucket, path recorded in
      // lms.file_uploads.storage_path. Until that column exists the
      // upload answers honestly instead of dropping bytes.
      if (!supabaseReady) {
        return NextResponse.json({ error: "File storage is unavailable." }, { status: 501 });
      }
      if (!(await hasStoragePathColumn())) {
        return NextResponse.json(
          { error: "File uploads aren't enabled yet (storage record pending)." },
          { status: 501 },
        );
      }
      const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 120) || "upload";
      const path = `learn/${userId}/${crypto.randomUUID()}-${safeName}`;
      const uploadRes = await fetch(
        `${supabaseConfig.url}/storage/v1/object/${BUCKET}/${path}`,
        {
          method: "POST",
          headers: {
            apikey: supabaseConfig.key ?? "",
            Authorization: `Bearer ${supabaseConfig.key ?? ""}`,
            "Content-Type": file.type || "application/octet-stream",
          },
          body: await file.arrayBuffer(),
        },
      );
      if (!uploadRes.ok) {
        return NextResponse.json({ error: "Upload failed." }, { status: 502 });
      }
      const mime = file.type || "application/octet-stream";
      await pgQueryStrict(
        `INSERT INTO lms.file_uploads
           (user_id, file_name, file_type, mime_type, file_size_bytes, storage_path)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, file.name.slice(0, 255), categoryFor(mime, file.name), mime, file.size, path],
      );
      return NextResponse.json(await snapshot(userId, learner.name));
    }

    const body = (await request.json()) as any;

    if (body.action === "save-note") {
      const courseIdNum = Number(body.courseId);
      const course = Number.isInteger(courseIdNum)
        ? await resolveCourse(userId, courseIdNum)
        : null;
      const cols = await noteColumns();
      const text = String(body.body || "").slice(0, 12000);
      if (!text.trim()) {
        return NextResponse.json({ error: "Write the note first." }, { status: 400 });
      }
      if (cols.has("title")) {
        await pgQueryStrict(
          `INSERT INTO lms.learner_notes (learner_user_id, course_id, title, note_body, visibility)
           VALUES ($1, $2::uuid, $3, $4, $5)`,
          [
            userId,
            course?.uuid ?? null,
            String(body.title || "Note").slice(0, 200),
            text,
            body.visibility === "cohort" ? "cohort" : "private",
          ],
        );
      } else {
        await pgQueryStrict(
          `INSERT INTO lms.learner_notes (learner_user_id, course_id, note_body, visibility)
           VALUES ($1, $2::uuid, $3, $4)`,
          [userId, course?.uuid ?? null, text, body.visibility === "cohort" ? "cohort" : "private"],
        );
      }
    } else if (body.action === "delete-note") {
      await pgQuery(
        `DELETE FROM lms.learner_notes WHERE id = $1::uuid AND learner_user_id = $2`,
        [String(body.id || ""), userId],
      );
    } else if (body.action === "save-event" || body.action === "delete-event") {
      return NextResponse.json(
        {
          error:
            "Personal events can't be saved yet — the platform has no learner event store. Your courses and assignments are unaffected.",
        },
        { status: 501 },
      );
    } else if (body.action === "delete-file") {
      const rows = await pgQuery<{ storage_path: string | null }>(
        `SELECT storage_path FROM lms.file_uploads WHERE id = $1::uuid AND user_id = $2`,
        [String(body.id || ""), userId],
      ).catch(() => [] as { storage_path: string | null }[]);
      await pgQuery(
        `DELETE FROM lms.file_uploads WHERE id = $1::uuid AND user_id = $2`,
        [String(body.id || ""), userId],
      );
      const path = rows[0]?.storage_path;
      if (path && supabaseReady && !/^https?:\/\//i.test(path)) {
        await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}/${path}`, {
          method: "DELETE",
          headers: {
            apikey: supabaseConfig.key ?? "",
            Authorization: `Bearer ${supabaseConfig.key ?? ""}`,
          },
        }).catch(() => undefined);
      }
    } else if (body.action === "message") {
      // The platform message store: the learner's most recent active
      // conversation, or a new 'support' thread (the home-actions
      // pattern) — the admin Conversations surface reads the same rows.
      const content = String(body.content || "").trim().slice(0, 4000);
      if (!content) {
        return NextResponse.json({ error: "Write the message first." }, { status: 400 });
      }
      const tenant = await learnerTenant(userId);
      let conversationId: string | null = null;
      const recent = await pgQuery<{ id: string }>(
        `SELECT c.id FROM lms.conversations c
           JOIN lms.conversation_participants p
             ON p.conversation_id = c.id AND p.user_id = $1 AND p.left_at IS NULL
          WHERE NOT c.is_archived
          ORDER BY c.last_message_at DESC NULLS LAST LIMIT 1`,
        [userId],
      ).catch(() => [] as { id: string }[]);
      if (recent[0]) {
        conversationId = String(recent[0].id);
      } else {
        const created = await pgQueryStrict<{ id: string }>(
          `INSERT INTO lms.conversations
             (tenant_id, conversation_type, title, created_by, is_archived, last_message_at, metadata)
           VALUES ($1, 'support', 'Learning Center messages', $2, false, now(), $3::jsonb)
           RETURNING id`,
          [tenant, userId, JSON.stringify({ source: "classroom_canvas" })],
        );
        conversationId = created[0]?.id ? String(created[0].id) : null;
        if (conversationId) {
          await pgQueryStrict(
            `INSERT INTO lms.conversation_participants (tenant_id, conversation_id, user_id, role)
             VALUES ($1, $2::uuid, $3, 'member')`,
            [tenant, conversationId, userId],
          ).catch(() => undefined);
        }
      }
      if (!conversationId) {
        return NextResponse.json({ error: "Message could not be saved." }, { status: 500 });
      }
      await pgQueryStrict(
        `INSERT INTO lms.conversation_messages
           (tenant_id, conversation_id, sender_id, message_type, body)
         VALUES ($1, $2::uuid, $3, 'text', $4)`,
        [tenant, conversationId, userId, content],
      );
      await pgQuery(
        `UPDATE lms.conversations SET last_message_at = now(), updated_at = now()
          WHERE id = $1::uuid`,
        [conversationId],
      ).catch(() => []);
    } else {
      return NextResponse.json({ error: "Unknown workspace action." }, { status: 400 });
    }
    return NextResponse.json(await snapshot(userId, learner.name));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Workspace action failed." },
      { status: 500 },
    );
  }
}
