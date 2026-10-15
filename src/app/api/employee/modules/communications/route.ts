import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/communications — §7.11 Communications, the
// EMPLOYEE scoped surface's inbox (Sunny, 2026-10-14: employees get
// scoped surfaces in their own portal — they do not get into the admin
// doors, so this route never calls an admin route; it applies the
// platform gate's semantics on the employee side via
// src/lib/employee/module-gate.ts).
//
// §7.11 carries the M1 ↔ M9 shared contract — "Portal sync: same
// record, two views." The record is the customer conversation store
// (crm_conversations / crm_messages): the customer reads and writes it
// from their portal (SA-154, /api/customer/messages), the admin reads
// it on the customer profile's Communications tab, and THIS surface is
// the assigned employee's working face of the same threads — an inbox
// of the customers who have conversation activity, newest first. It is
// NOT the Support Desk: tickets, SLAs and regulated cases live behind
// the 'support' assignment (§7's support door); this is the salon's
// customer correspondence.
//
//   GET — one row per CRM customer with message activity in the
//         resolved tenant: name, email, message count, last activity,
//         the last message's direction / channel / preview, whether the
//         last word was the customer's (awaiting a reply), and the open
//         conversation's ticket ref when one is open.
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement
// = a 'communications' grant at read or above ('owner' staff = full).
// No staff row or no grant → 403 and NO inbox data.
//
// FIELD SET (employee-appropriate): customer name + email and message
// facts only. Internal notes are structurally absent — they are
// crm_messages rows with customer_id NULL (the desk's convention), so
// a read keyed on the customer can never surface one. No balances, no
// pets, no addresses, no audit internals.
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement — the inbox is never listed whole and filtered in memory.
// ============================================================================

const MODULE_CODE = "communications";

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Communications area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

function previewOf(body: string | null | undefined, max = 140): string {
  const text = String(body || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p})`;
      }

      const r = await client.query(
        `SELECT c.id::text AS customer_id,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS name,
                c.email,
                COUNT(m.id)::int AS message_count,
                MAX(COALESCE(m.sent_at, m.created_at))::text AS last_at,
                lm.direction AS last_direction,
                lm.channel AS last_channel,
                lm.body AS last_body,
                lm.subject AS last_subject,
                (SELECT t.ticket_ref FROM public.support_tickets t
                  WHERE t.tenant_id = c.tenant_id AND t.requester_customer_id = c.id
                    AND t.status IN ('open','pending')
                  ORDER BY t.created_at ASC LIMIT 1) AS open_ticket_ref
           FROM public.crm_customers c
           JOIN public.crm_messages m
             ON m.tenant_id = c.tenant_id AND m.customer_id = c.id
           LEFT JOIN LATERAL (
             SELECT m2.direction, m2.channel, m2.body, m2.subject
               FROM public.crm_messages m2
              WHERE m2.tenant_id = c.tenant_id AND m2.customer_id = c.id
              ORDER BY COALESCE(m2.sent_at, m2.created_at) DESC, m2.created_at DESC
              LIMIT 1
           ) lm ON true
          WHERE c.tenant_id = $1
            ${searchSql}
          GROUP BY c.id, lm.direction, lm.channel, lm.body, lm.subject
          ORDER BY last_at DESC
          LIMIT 100`,
        params,
      );

      const threads = r.rows.map((row: any) => ({
        customerId: row.customer_id,
        name: row.name,
        email: row.email ?? null,
        messageCount: row.message_count,
        lastAt: row.last_at,
        lastDirection: row.last_direction ?? null,
        lastChannel: row.last_channel ?? null,
        lastPreview: previewOf(row.last_body) || row.last_subject || "",
        awaitingReply: row.last_direction === "inbound",
        openTicketRef: row.open_ticket_ref ?? null,
      }));

      return NextResponse.json({
        threads,
        total: threads.length,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/communications GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load communications" }, { status: 500 });
  }
}
