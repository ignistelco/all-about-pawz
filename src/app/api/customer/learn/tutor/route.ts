import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { gatewayChat } from "@/lib/ai/gateway";

// ============================================================================
// /api/customer/learn/tutor — the Learning Center's AI tutor, wired live.
//
// The lms schema designed this surface years ahead of its wiring:
// ai_consent_gates (a learner opts in before any AI instruction),
// ai_teaching_sessions (one active session per learner per course —
// course_id is NOT NULL by design; tutoring happens inside a course),
// ai_tutor_messages (both sides of the conversation, kept), and the RAG
// corpus (ai_rag_documents / ai_rag_chunks — learner-facing, processed
// documents only). Until now those tables had admin record shells and no
// live path. This route is the live path:
//
//   GET  — consent state, the learner's course picker (their enrollments
//          first, then the published catalog), and — with ?courseId —
//          the active session's message history for that course.
//   POST { action: "consent" } — record the learner's opt-in as a gate row.
//   POST { action: "revoke" }  — record revocation; active sessions end.
//   POST { action: "message", courseId, message } — one tutor turn:
//          consent enforced, the turn is grounded in retrieved chunks of
//          the real course material plus the course's own facts (title,
//          description, module list), answered through the shared AI
//          gateway, and both messages are persisted. When the gateway is
//          unreachable the reply falls back to the retrieved material
//          itself, quoted plainly — never an invented answer.
//
// Identity is the same door-free session as /api/customer/learn: any
// signed-in identity the app recognizes, reading and writing only its
// own rows (learner_user_id IS the auth user id). Guests are refused.
// ============================================================================

const LMS_TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd";

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

interface GateRow {
  id: string;
  consent_status: string;
  granted_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
}

async function latestGate(userId: string): Promise<GateRow | null> {
  const rows = await pgQuery<GateRow>(
    `SELECT id, consent_status, granted_at, revoked_at, expires_at
       FROM lms.ai_consent_gates
      WHERE tenant_id = $1 AND learner_user_id = $2
      ORDER BY created_at DESC LIMIT 1`,
    [LMS_TENANT, userId],
  ).catch(() => [] as GateRow[]);
  return rows[0] ?? null;
}

function gateGranted(gate: GateRow | null): boolean {
  if (!gate) return false;
  if (gate.consent_status !== "granted") return false;
  if (gate.revoked_at) return false;
  if (gate.expires_at && new Date(gate.expires_at).getTime() < Date.now()) return false;
  return true;
}

async function courseOptions(userId: string) {
  const enrolled = await pgQuery<{ id: string; title: string }>(
    `SELECT c.id, c.title
       FROM lms.enrollments e
       JOIN lms.courses c ON c.id = e.course_id
      WHERE e.learner_user_id = $1
      ORDER BY c.title`,
    [userId],
  ).catch(() => [] as { id: string; title: string }[]);
  const enrolledIds = new Set(enrolled.map((c) => c.id));
  const catalog = await pgQuery<{ id: string; title: string }>(
    `SELECT id, title FROM lms.courses WHERE is_published ORDER BY sort_order, title`,
    [],
  ).catch(() => [] as { id: string; title: string }[]);
  return [
    ...enrolled.map((c) => ({ id: c.id, title: c.title, enrolled: true })),
    ...catalog.filter((c) => !enrolledIds.has(c.id)).map((c) => ({ id: c.id, title: c.title, enrolled: false })),
  ];
}

export async function GET(req: NextRequest) {
  const { user } = await sessionForSiteFlow();
  if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
  const userId = user.authUserId;

  const gate = await latestGate(userId);
  const courses = await courseOptions(userId);
  const out: Record<string, unknown> = {
    consent: gateGranted(gate) ? "granted" : gate ? gate.consent_status : "not_offered",
    courses,
    session: null,
    messages: [],
  };

  const courseId = req.nextUrl.searchParams.get("courseId");
  if (courseId && gateGranted(gate)) {
    const sessions = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.ai_teaching_sessions
        WHERE tenant_id = $1 AND learner_user_id = $2 AND course_id = $3 AND session_status = 'active'
        ORDER BY created_at DESC LIMIT 1`,
      [LMS_TENANT, userId, courseId],
    ).catch(() => [] as { id: string }[]);
    if (sessions[0]) {
      out.session = { id: sessions[0].id, courseId };
      out.messages = await pgQuery(
        `SELECT CASE message_role WHEN 'ai' THEN 'assistant' ELSE 'user' END AS role, message_content AS content, created_at
           FROM lms.ai_tutor_messages
          WHERE session_id = $1
          ORDER BY created_at ASC LIMIT 60`,
        [sessions[0].id],
      ).catch(() => []);
    }
  }
  return noStore(out);
}

// Light per-learner rate limit (in-memory, same posture as the chat route).
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.t > 60_000) {
    hits.set(key, { n: 1, t: now });
    return false;
  }
  return ++h.n > 20;
}

const STOPWORDS = new Set([
  "what", "how", "when", "why", "who", "your", "yours", "with", "that", "this",
  "does", "should", "would", "could", "about", "from", "into", "have", "has",
  "the", "and", "are", "can", "for", "tell", "please", "explain", "mean", "means",
]);

function keywordsOf(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
    ),
  ].slice(0, 6);
}

interface ChunkRow {
  content: string;
  section_heading: string | null;
  doc_title: string;
  course_id: string | null;
}

async function retrieveChunks(message: string, courseId: string): Promise<ChunkRow[]> {
  const words = keywordsOf(message);
  let candidates: ChunkRow[] = [];
  if (words.length) {
    const patterns = words.map((w) => `%${w.replace(/[%_\\]/g, "")}%`);
    const clauses = patterns.map((_, i) => `ch.content ILIKE $${i + 1}`).join(" OR ");
    candidates = await pgQuery<ChunkRow>(
      `SELECT ch.content, ch.section_heading, d.title AS doc_title, ch.course_id
         FROM lms.ai_rag_chunks ch
         JOIN lms.ai_rag_documents d ON d.id = ch.document_id
        WHERE d.learner_facing AND d.processing_status = 'completed'
          AND (${clauses})
        LIMIT 14`,
      patterns,
    ).catch(() => [] as ChunkRow[]);
  }
  if (!candidates.length) {
    // No keyword hit: fall back to the course's own material, if any.
    candidates = await pgQuery<ChunkRow>(
      `SELECT ch.content, ch.section_heading, d.title AS doc_title, ch.course_id
         FROM lms.ai_rag_chunks ch
         JOIN lms.ai_rag_documents d ON d.id = ch.document_id
        WHERE d.learner_facing AND d.processing_status = 'completed'
          AND ch.course_id = $1
        ORDER BY ch.chunk_index ASC LIMIT 4`,
      [courseId],
    ).catch(() => [] as ChunkRow[]);
    return candidates;
  }
  const scored = candidates
    .map((ch) => {
      const body = ch.content.toLowerCase();
      let score = ch.course_id === courseId ? 3 : 0;
      for (const w of words) if (body.includes(w)) score += 1;
      return { ch, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 4).map((x) => x.ch);
}

export async function POST(req: NextRequest) {
  const { user } = await sessionForSiteFlow();
  if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
  const userId = user.authUserId;
  const body = (await req.json().catch(() => null)) as
    | { action?: string; courseId?: string; message?: string; fileId?: string }
    | null;
  if (!body?.action) return noStore({ error: "missing_action" }, 400);

  if (body.action === "consent") {
    const rows = await pgQuery<{ id: string }>(
      `INSERT INTO lms.ai_consent_gates
         (tenant_id, learner_user_id, consent_status, consent_scope, granted_at)
       VALUES ($1, $2, 'granted', 'teaching_only', now())
       RETURNING id`,
      [LMS_TENANT, userId],
    ).catch(() => [] as { id: string }[]);
    if (!rows[0]) return noStore({ error: "consent_write_failed" }, 500);
    return noStore({ consent: "granted" });
  }

  if (body.action === "revoke") {
    await pgQuery(
      `INSERT INTO lms.ai_consent_gates
         (tenant_id, learner_user_id, consent_status, consent_scope, revoked_at)
       VALUES ($1, $2, 'revoked', 'teaching_only', now())`,
      [LMS_TENANT, userId],
    ).catch(() => []);
    await pgQuery(
      `UPDATE lms.ai_teaching_sessions
          SET session_status = 'ended', ended_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND learner_user_id = $2 AND session_status = 'active'`,
      [LMS_TENANT, userId],
    ).catch(() => []);
    return noStore({ consent: "revoked" });
  }

  if (body.action !== "message") return noStore({ error: "unknown_action" }, 400);

  const gate = await latestGate(userId);
  if (!gateGranted(gate)) {
    return noStore({ error: "consent_required", code: "CONSENT_REQUIRED" }, 403);
  }
  const courseId = String(body.courseId || "");
  const message = String(body.message || "").trim().slice(0, 2000);
  if (!courseId || !message) return noStore({ error: "missing_fields" }, 400);
  if (limited(userId)) return noStore({ error: "rate_limited" }, 429);

  // The course must be real, and either published or the learner's own.
  const courseRows = await pgQuery<{
    id: string;
    title: string;
    description: string | null;
    enrolled: boolean;
  }>(
    `SELECT c.id, c.title, c.description,
            EXISTS (SELECT 1 FROM lms.enrollments e
                     WHERE e.course_id = c.id AND e.learner_user_id = $2) AS enrolled
       FROM lms.courses c
      WHERE c.id = $1 AND (c.is_published OR EXISTS (
              SELECT 1 FROM lms.enrollments e
               WHERE e.course_id = c.id AND e.learner_user_id = $2))`,
    [courseId, userId],
  ).catch(() => [] as { id: string; title: string; description: string | null; enrolled: boolean }[]);
  const course = courseRows[0];
  if (!course) return noStore({ error: "course_not_available" }, 404);

  // §6.16.11.4 — an attached learner file joins this turn's context:
  // the file must be the learner's own upload (lms.file_uploads);
  // text-like files stored at a URL are excerpted into the grounding,
  // anything else is attached by name/type so the tutor can say what
  // it can and cannot read. The persisted message carries the marker.
  let attachmentNote = "";
  let attachmentContext = "";
  if (typeof body.fileId === "string" && /^[0-9a-f-]{36}$/i.test(body.fileId)) {
    const fileRows = await pgQuery<{
      file_name: string;
      mime_type: string | null;
      file_type: string | null;
      storage_path: string | null;
    }>(
      `SELECT file_name, mime_type, file_type, storage_path
         FROM lms.file_uploads WHERE id = $1::uuid AND user_id = $2 LIMIT 1`,
      [body.fileId, userId],
    ).catch(() => [] as { file_name: string; mime_type: string | null; file_type: string | null; storage_path: string | null }[]);
    const f = fileRows[0];
    if (f) {
      attachmentNote = `\n[Attached file: ${f.file_name}]`;
      const textLike =
        (f.mime_type || "").startsWith("text/") ||
        ["application/json", "text/markdown"].includes(f.mime_type || "") ||
        /\.(txt|md|csv|json)$/i.test(f.file_name);
      if (textLike && f.storage_path && /^https?:\/\//i.test(f.storage_path)) {
        try {
          const res = await fetch(f.storage_path, { signal: AbortSignal.timeout(6000) });
          if (res.ok) {
            attachmentContext = (await res.text()).slice(0, 3000);
          }
        } catch {
          attachmentContext = "";
        }
      }
    }
  }

  // Get-or-create the active session for this learner + course. A session
  // idle for more than a day is closed and a fresh one opened.
  let sessionId: string | null = null;
  const sessions = await pgQuery<{ id: string; updated_at: string }>(
    `SELECT id, updated_at FROM lms.ai_teaching_sessions
      WHERE tenant_id = $1 AND learner_user_id = $2 AND course_id = $3 AND session_status = 'active'
      ORDER BY created_at DESC LIMIT 1`,
    [LMS_TENANT, userId, courseId],
  ).catch(() => [] as { id: string; updated_at: string }[]);
  if (sessions[0]) {
    const idleMs = Date.now() - new Date(sessions[0].updated_at).getTime();
    if (idleMs > 24 * 60 * 60 * 1000) {
      await pgQuery(
        `UPDATE lms.ai_teaching_sessions
            SET session_status = 'ended', ended_at = now(), updated_at = now()
          WHERE id = $1`,
        [sessions[0].id],
      ).catch(() => []);
    } else {
      sessionId = sessions[0].id;
    }
  }
  if (!sessionId) {
    const enrollment = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.enrollments WHERE course_id = $1 AND learner_user_id = $2 LIMIT 1`,
      [courseId, userId],
    ).catch(() => [] as { id: string }[]);
    const created = await pgQuery<{ id: string }>(
      `INSERT INTO lms.ai_teaching_sessions
         (tenant_id, learner_user_id, course_id, enrollment_id, consent_gate_id, session_status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       RETURNING id`,
      [LMS_TENANT, userId, courseId, enrollment[0]?.id ?? null, gate?.id ?? null],
    ).catch(() => [] as { id: string }[]);
    sessionId = created[0]?.id ?? null;
  }
  if (!sessionId) return noStore({ error: "session_create_failed" }, 500);

  // Prior turns for the prompt — read BEFORE this turn's message is
  // persisted, so the new question isn't fed to the model twice.
  const history = await pgQuery<{ role: string; content: string }>(
    `SELECT CASE message_role WHEN 'ai' THEN 'assistant' ELSE 'user' END AS role, message_content AS content
       FROM lms.ai_tutor_messages
      WHERE session_id = $1
      ORDER BY created_at DESC LIMIT 10`,
    [sessionId],
  ).catch(() => [] as { role: string; content: string }[]);

  await pgQuery(
    `INSERT INTO lms.ai_tutor_messages (tenant_id, session_id, learner_user_id, message_role, message_content)
     VALUES ($1, $2, $3, 'learner', $4)`,
    [LMS_TENANT, sessionId, userId, message + attachmentNote],
  ).catch(() => []);

  // Grounding: retrieved course material + the course's own facts.
  const chunks = await retrieveChunks(message, courseId);
  const moduleRows = await pgQuery<{ title: string }>(
    `SELECT title FROM lms.modules WHERE course_id = $1 ORDER BY sort_order LIMIT 40`,
    [courseId],
  ).catch(() => [] as { title: string }[]);
  const excerptText = chunks
    .map((ch) => `[From "${ch.doc_title}"${ch.section_heading ? ` — ${ch.section_heading}` : ""}]\n${ch.content}`)
    .join("\n\n")
    .slice(0, 4500);

  const system =
    `You are the AI tutor for the All About Pawz Learning Center, helping a learner inside the course "${course.title}". ` +
    (course.description ? `Course description: ${course.description} ` : "") +
    (moduleRows.length
      ? `The course's modules are: ${moduleRows.map((m) => m.title).join("; ")}. `
      : "") +
    (excerptText
      ? `Ground your answer in this course material — it is the only course content you may cite:\n${excerptText}\n`
      : "No course-material excerpts matched this question. Answer only from the course facts above; if the question needs material you don't have, say plainly that this part isn't covered in the course material you can access yet, and point to the closest module from the list. ") +
    (attachmentNote
      ? attachmentContext
        ? `The learner attached a file to this message. Its text begins:\n${attachmentContext}\nAnswer about the attachment from that text only.\n`
        : `The learner attached a file to this message (${attachmentNote.trim()}) whose contents you cannot read directly — say what you can from its name and the course material, and ask them to paste the relevant part if they need detail from inside it.\n`
      : "") +
    "Never invent lessons, facts, prices, schedules, or credentials. Keep answers practical and focused on the learner's question. You are not a veterinarian and must not diagnose; for anything urgent about an animal, tell them to contact a vet.";

  // §6.16.11.1.2 — the learner's saved model choice, honored as the
  // gateway's first try inside its configured rotation.
  const prefRows = await pgQuery<{ tutor_model: string | null }>(
    `SELECT tutor_model FROM lms.learner_ai_preferences WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
    [LMS_TENANT, userId],
  ).catch(() => [] as { tutor_model: string | null }[]);

  const reply =
    (await gatewayChat(
      [
        { role: "system", content: system },
        ...history.reverse().map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", content: h.content })),
        { role: "user", content: message },
      ],
      { maxTokens: 700, feature: "lms_ai_tutor", preferredModel: prefRows[0]?.tutor_model ?? null },
    )) ||
    (chunks.length
      ? `Here's what the course material says on that:\n\n${chunks[0].content.slice(0, 700)}${chunks[0].content.length > 700 ? "…" : ""}\n\n(My full tutoring answers are briefly unavailable — that excerpt is straight from "${chunks[0].doc_title}".)`
      : `I don't have course material I can cite for that yet in "${course.title}". Ask me about one of its topics${moduleRows.length ? ` — for example ${moduleRows.slice(0, 3).map((m) => m.title).join(", ")}` : ""} — and I'll work from the material itself.`);

  await pgQuery(
    `INSERT INTO lms.ai_tutor_messages (tenant_id, session_id, learner_user_id, message_role, message_content)
     VALUES ($1, $2, $3, 'ai', $4)`,
    [LMS_TENANT, sessionId, userId, reply],
  ).catch(() => []);
  await pgQuery(
    `UPDATE lms.ai_teaching_sessions
        SET total_turns = total_turns + 1, updated_at = now()
      WHERE id = $1`,
    [sessionId],
  ).catch(() => []);

  return noStore({ reply, sessionId });
}
