import { NextRequest, NextResponse } from "next/server";
import { pgQuery, pgQueryStrict } from "@/lib/pg";
import { sessionForPortal, sessionForSiteFlow } from "@/lib/portal-session-scope";
import { getCustomerByEmail } from "@/lib/enterprise/customer";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { appendTicketMessage, createTicket } from "@/lib/support/tickets";
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/customer/learn/home-actions — the Learn HOME stack's write actions
// (§6.16.2.3.2–2.3.4). Each action writes to a real receiving store:
//
//   raise_hand    — a row in lms.human_escalation_routing (status
//                   'pending', routed to role 'instructor', the store
//                   the admin Human Escalation Queue surface reads),
//                   plus, when the learner has an active AI teaching
//                   session, that session is stamped escalated in
//                   lms.ai_teaching_sessions and an 'escalation' turn
//                   is appended to lms.ai_tutor_messages.
//   request_human — a real public.support_tickets ticket through the
//                   support chain's own createTicket/appendTicketMessage
//                   spine (the same writers /customer/support uses via
//                   /api/customer/messages), subject "Learning Center:
//                   request for a human", so the Support Desk receives
//                   it. A second click while one is open appends to the
//                   open Learn ticket instead of minting a duplicate.
//   message       — a lms.conversation_messages row in the learner's
//                   most recent conversation thread (creating a
//                   'support' lms.conversations thread + participant
//                   row first when they have none), the store the
//                   admin Conversations surface reads.
//
// Identity is always the session's — never a client-sent id.
// ============================================================================

const LMS_TENANT = MASTER_TENANT_ID;

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

async function learnerTenant(userId: string): Promise<string> {
  const rows = await pgQuery<{ tenant_id: string }>(
    `SELECT tenant_id FROM lms.enrollments WHERE learner_user_id = $1
      ORDER BY enrolled_at DESC LIMIT 1`,
    [userId],
  ).catch(() => [] as { tenant_id: string }[]);
  return rows[0]?.tenant_id ? String(rows[0].tenant_id) : LMS_TENANT;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as
      | { action?: string; note?: string; message?: string; conversationId?: string }
      | null;
    const action = String(body?.action || "");
    if (!["raise_hand", "request_human", "message"].includes(action)) {
      return noStore({ error: "unknown_action" }, 400);
    }
    const note = String(body?.note || "").trim().slice(0, 1000);

    // ------------------------------------------------------------ raise hand
    if (action === "raise_hand") {
      const { user } = await sessionForSiteFlow();
      if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
      const userId = user.authUserId;
      const tenant = await learnerTenant(userId);

      const sessions = await pgQuery<{ id: string }>(
        `SELECT id FROM lms.ai_teaching_sessions
          WHERE tenant_id = $1 AND learner_user_id = $2 AND session_status = 'active'
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, userId],
      ).catch(() => [] as { id: string }[]);
      const sessionId = sessions[0]?.id ? String(sessions[0].id) : null;

      const inserted = await pgQueryStrict<{ id: string }>(
        `INSERT INTO lms.human_escalation_routing
           (tenant_id, session_id, learner_user_id, escalation_type, priority,
            assigned_role, status, escalation_context, metadata)
         VALUES ($1, $2::uuid, $3, 'confusion', 'normal',
                 'instructor', 'pending', $4::jsonb, $5::jsonb)
         RETURNING id`,
        [
          tenant,
          sessionId,
          userId,
          JSON.stringify({
            source: "learn_home_raise_hand",
            note: note || "Learner raised their hand from the Learn home page.",
          }),
          JSON.stringify({ source: "learn_home_raise_hand" }),
        ],
      );
      if (!inserted[0]) return noStore({ error: "raise_hand_failed" }, 500);

      if (sessionId) {
        await pgQuery(
          `UPDATE lms.ai_teaching_sessions
              SET escalation_triggered = true, escalation_reason = $2,
                  session_status = 'escalated', updated_at = now()
            WHERE id = $1::uuid`,
          [sessionId, note || "Learner raised their hand from the Learn home page."],
        ).catch(() => []);
        await pgQuery(
          `INSERT INTO lms.ai_tutor_messages
             (tenant_id, session_id, learner_user_id, message_role, message_content, message_type)
           VALUES ($1, $2::uuid, $3, 'learner', $4, 'escalation')`,
          [
            tenant,
            sessionId,
            userId,
            note || "I raised my hand — I need help from my instructor.",
          ],
        ).catch(() => []);
      }
      return noStore({ ok: true, routingId: String(inserted[0].id), sessionId }, 201);
    }

    // --------------------------------------------------------- request human
    if (action === "request_human") {
      const { user } = await sessionForPortal("customer");
      if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
      const crm = await getCustomerByEmail(String(user.email || ""));
      if (!crm) {
        return noStore(
          {
            error: "no_customer_record",
            message:
              "Support tickets are filed from a customer account — this sign-in has no customer record to file one under.",
          },
          404,
        );
      }
      const text =
        note || "I would like help from a human instructor instead of the AI tutor.";
      const out = await withPg(async (client) => {
        const tenant = resolveTenantId(req);
        const existing = await client.query(
          `SELECT id::text AS id, ticket_ref, conversation_id::text AS conversation_id
             FROM public.support_tickets
            WHERE tenant_id = $1 AND requester_customer_id = $2::uuid
              AND status IN ('open','pending') AND deleted_at IS NULL
              AND metadata->>'source' = 'learn_home_request_human'
            ORDER BY created_at ASC LIMIT 1`,
          [tenant, crm.id],
        );
        const name = [crm.firstName, crm.lastName].filter(Boolean).join(" ") || null;
        if (existing.rows[0]) {
          const t = existing.rows[0];
          const ticketLike = {
            id: String(t.id),
            ticketRef: String(t.ticket_ref),
            conversationId: String(t.conversation_id),
            subject: "Learning Center: request for a human",
          } as any;
          await appendTicketMessage(client, tenant, ticketLike, {
            customerId: crm.id,
            channel: "chat",
            direction: "inbound",
            status: "received",
            fromAddress: String(user.email || ""),
            body: text,
            metadata: { source: "learn_home_request_human" },
          });
          return noStore({ ok: true, ticketRef: ticketLike.ticketRef, reused: true }, 200);
        }
        const ticket = await createTicket(client, tenant, {
          requesterType: "customer",
          requesterCustomerId: crm.id,
          requesterName: name,
          requesterEmail: crm.email || String(user.email || "") || null,
          subject: "Learning Center: request for a human",
          category: "general",
          metadata: { source: "learn_home_request_human" },
        });
        await appendTicketMessage(client, tenant, ticket, {
          customerId: crm.id,
          channel: "chat",
          direction: "inbound",
          status: "received",
          fromAddress: String(user.email || ""),
          body: text,
          metadata: { source: "learn_home_request_human" },
        });
        return noStore({ ok: true, ticketRef: ticket.ticketRef, reused: false }, 201);
      });
      return out ?? noStore({ error: "Database unavailable" }, 500);
    }

    // ------------------------------------------------------- communication bar
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const userId = user.authUserId;
    const text = String(body?.message || "").trim().slice(0, 2000);
    if (!text) return noStore({ error: "message_required" }, 400);
    const tenant = await learnerTenant(userId);

    let conversationId = String(body?.conversationId || "");
    if (conversationId) {
      const okRows = await pgQuery<{ id: string }>(
        `SELECT c.id FROM lms.conversations c
           JOIN lms.conversation_participants p
             ON p.conversation_id = c.id AND p.user_id = $1 AND p.left_at IS NULL
          WHERE c.id = $2::uuid AND NOT c.is_archived LIMIT 1`,
        [userId, conversationId],
      ).catch(() => [] as { id: string }[]);
      if (!okRows[0]) return noStore({ error: "conversation_not_found" }, 404);
    } else {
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
          [tenant, userId, JSON.stringify({ source: "learn_home" })],
        );
        if (!created[0]) return noStore({ error: "conversation_create_failed" }, 500);
        conversationId = String(created[0].id);
        await pgQueryStrict(
          `INSERT INTO lms.conversation_participants
             (tenant_id, conversation_id, user_id, role)
           VALUES ($1, $2::uuid, $3, 'member')`,
          [tenant, conversationId, userId],
        );
      }
    }

    const inserted = await pgQueryStrict<{ id: string; created_at: string }>(
      `INSERT INTO lms.conversation_messages
         (tenant_id, conversation_id, sender_id, message_type, body)
       VALUES ($1, $2::uuid, $3, 'text', $4)
       RETURNING id, created_at`,
      [tenant, conversationId, userId, text],
    );
    if (!inserted[0]) return noStore({ error: "message_send_failed" }, 500);
    await pgQuery(
      `UPDATE lms.conversations SET last_message_at = now(), updated_at = now() WHERE id = $1::uuid`,
      [conversationId],
    ).catch(() => []);
    return noStore(
      {
        ok: true,
        conversationId,
        message: { id: String(inserted[0].id), body: text, createdAt: String(inserted[0].created_at) },
      },
      201,
    );
  } catch (err: any) {
    console.error("[POST /api/customer/learn/home-actions]", err);
    return NextResponse.json({ error: err?.message || "Action failed" }, { status: 500 });
  }
}
