import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForPortal } from "@/lib/portal-session-scope";

// ============================================================================
// /api/customer/learn/submissions — the assignment turn-in endpoint
// (Customer Portal Tree §6.16.4.6). Until now the assignments page told
// learners to submit "inside your classroom" — a destination that does
// not exist — and lms.artifact_submissions had no writer from the
// portal at all.
//
//   POST { assignmentId, textContent?, fileUrl? }
//     → writes the learner's submission into lms.artifact_submissions:
//       text work in text_content, a hosted file link in file_urls.
//       The learner must hold an active enrollment in the assignment's
//       course; the assignment must be published. Lateness is computed
//       server-side against the assignment's due_date (is_late), and a
//       past-due assignment that does not allow late submissions is
//       refused. A draft or returned submission is updated in place
//       (returned work comes back as "resubmitted"); work already
//       submitted / under review / graded cannot be overwritten.
//
// File bytes are not uploaded through this route: there is no LMS
// storage bucket wired for learner uploads anywhere in the codebase
// (the only signed-upload pattern is the telemedicine cabinet, a
// clinical bucket). File-type assignments therefore take a link to the
// hosted file, stored in file_urls — the same field the admin
// submissions surface reads.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const body = (await req.json().catch(() => null)) as {
      assignmentId?: unknown;
      textContent?: unknown;
      fileUrl?: unknown;
    } | null;
    const assignmentId = String(body?.assignmentId || "");
    if (!UUID_RE.test(assignmentId)) return noStore({ error: "assignment_not_found" }, 404);

    const textContent =
      body?.textContent != null ? String(body.textContent).trim().slice(0, 50000) : "";
    const fileUrl = body?.fileUrl != null ? String(body.fileUrl).trim().slice(0, 2000) : "";
    if (fileUrl && !/^https?:\/\/\S+$/i.test(fileUrl)) {
      return noStore({ error: "invalid_file_url" }, 422);
    }
    if (!textContent && !fileUrl) {
      return noStore({ error: "empty_submission" }, 422);
    }

    const userId = user.authUserId;

    const assignmentRows = await pgQuery<Record<string, any>>(
      `SELECT a.id, a.tenant_id, a.course_id, a.due_date,
              a.late_submission_allowed, a.is_published
         FROM lms.assignments a
        WHERE a.id = $1
        LIMIT 1`,
      [assignmentId],
    );
    const assignment = assignmentRows[0];
    if (!assignment || !assignment.is_published) {
      return noStore({ error: "assignment_not_found" }, 404);
    }

    const enrollmentRows = await pgQuery<Record<string, any>>(
      `SELECT id FROM lms.enrollments
        WHERE learner_user_id = $1 AND course_id = $2
          AND status NOT IN ('dropped', 'withdrawn', 'cancelled')
        ORDER BY enrolled_at ASC
        LIMIT 1`,
      [userId, String(assignment.course_id)],
    );
    const enrollment = enrollmentRows[0];
    if (!enrollment) return noStore({ error: "not_enrolled" }, 403);

    const now = new Date();
    // A date-only due date (midnight) means the END of that day, not
    // its first instant — an assignment "due Oct 20" accepts work
    // through Oct 20. A due value carrying a real time keeps it.
    const dueDate = assignment.due_date ? new Date(assignment.due_date as any) : null;
    const dueDeadline =
      dueDate == null
        ? null
        : dueDate.getUTCHours() === 0 &&
            dueDate.getUTCMinutes() === 0 &&
            dueDate.getUTCSeconds() === 0 &&
            dueDate.getUTCMilliseconds() === 0
          ? dueDate.getTime() + 24 * 60 * 60 * 1000 - 1
          : dueDate.getTime();
    const isLate = dueDeadline != null && now.getTime() > dueDeadline;
    if (isLate && !assignment.late_submission_allowed) {
      return noStore({ error: "late_submissions_closed" }, 409);
    }

    const existingRows = await pgQuery<Record<string, any>>(
      `SELECT id, status FROM lms.artifact_submissions
        WHERE assignment_id = $1 AND learner_user_id = $2
        ORDER BY created_at DESC
        LIMIT 1`,
      [assignmentId, userId],
    );
    const existing = existingRows[0];
    const fileUrls = fileUrl ? [fileUrl] : [];

    if (existing) {
      const status = String(existing.status);
      if (status !== "draft" && status !== "returned") {
        return noStore({ error: "already_submitted" }, 409);
      }
      const nextStatus = status === "returned" ? "resubmitted" : "submitted";
      const updated = await pgQuery<Record<string, any>>(
        `UPDATE lms.artifact_submissions
            SET status = $1, text_content = $2, file_urls = $3,
                submitted_at = now(), is_late = $4, updated_at = now()
          WHERE id = $5
          RETURNING id, status, submitted_at, is_late`,
        [nextStatus, textContent || null, fileUrls, isLate, String(existing.id)],
      );
      const row = updated[0];
      return noStore({
        submission: {
          id: String(row.id),
          status: String(row.status),
          submittedAt: new Date(row.submitted_at as any).toISOString(),
          isLate: Boolean(row.is_late),
        },
      });
    }

    const inserted = await pgQuery<Record<string, any>>(
      `INSERT INTO lms.artifact_submissions
         (tenant_id, assignment_id, learner_user_id, enrollment_id,
          text_content, file_urls, submitted_at, is_late, status)
       VALUES ($1, $2, $3, $4, $5, $6, now(), $7, 'submitted')
       RETURNING id, status, submitted_at, is_late`,
      [
        String(assignment.tenant_id),
        assignmentId,
        userId,
        String(enrollment.id),
        textContent || null,
        fileUrls,
        isLate,
      ],
    );
    const row = inserted[0];
    return noStore(
      {
        submission: {
          id: String(row.id),
          status: String(row.status),
          submittedAt: new Date(row.submitted_at as any).toISOString(),
          isLate: Boolean(row.is_late),
        },
      },
      201,
    );
  } catch (err) {
    console.error("[POST /api/customer/learn/submissions]", err);
    return noStore({ error: "Failed to turn in your work" }, 500);
  }
}
