import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { mapTicket } from "@/lib/support/tickets";
import {
  SUPPORT_MODULE_CODE,
  listAssignees,
  visibilitySql,
  withEngineFields,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/support — the Support WORK queue, employee
// scoped surface (Sunny, 2026-10-14: support work lives in the employee
// portal for assigned staff). The same tickets the admin desk oversees,
// read through the employee side of the 'support' grant.
//
// GATE: a crm_staff row in the resolved tenant + a 'support' grant at
// read or above ('owner' staff = full). No grant → 403 and NO queue
// data — never an empty queue dressed as entitlement.
//
// SCOPE: franchise-scoped, always — the caller's tenant is a WHERE
// predicate in every statement and there is NO cross-tenant widening
// here (the desk's master scope=all is an oversight act, and oversight
// lives at the admin desk). Rows are further limited by each ticket's
// stored visibility_level (§18, see src/lib/employee/support.ts).
// SLA clocks render from the tickets' own stamped fields — an
// unstamped ticket shows no clock, never a computed one.
// ============================================================================

const SORTS: Record<string, string> = {
  recent: "COALESCE(t.last_message_at, t.created_at) DESC",
  oldest: "COALESCE(t.last_message_at, t.created_at) ASC",
  created_desc: "t.created_at DESC",
  created_asc: "t.created_at ASC",
  priority: "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC, COALESCE(t.last_message_at, t.created_at) DESC",
  sla: "COALESCE(t.resolution_due_at, t.first_response_due_at) ASC NULLS LAST, t.created_at ASC",
};

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Support area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  const status = searchParams.get("status") || "";
  const type = searchParams.get("type") || "";
  const category = searchParams.get("category") || "";
  const priority = searchParams.get("priority") || "";
  const assignee = searchParams.get("assignee") || "";
  const q = (searchParams.get("q") || "").trim();
  const sort = SORTS[searchParams.get("sort") || "recent"] || SORTS.recent;
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10) || 20));

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      // Shared facet filters (everything except status — status gets counts).
      const where: string[] = ["t.tenant_id = $1"];
      const args: any[] = [tenant];
      where.push(visibilitySql("t", args, gate));
      if (type) { args.push(type); where.push(`t.requester_type = $${args.length}`); }
      if (category) { args.push(category); where.push(`t.category = $${args.length}`); }
      if (priority) { args.push(priority); where.push(`t.priority = $${args.length}`); }
      if (assignee === "unassigned") where.push("t.assigned_staff_id IS NULL");
      else if (assignee === "me") { args.push(gate.staffId); where.push(`t.assigned_staff_id = $${args.length}::uuid`); }
      else if (assignee) { args.push(assignee); where.push(`t.assigned_staff_id = $${args.length}::uuid`); }
      if (q) {
        args.push(`%${q.replace(/[%_\\]/g, "\\$&")}%`);
        where.push(`(t.subject ILIKE $${args.length} OR t.ticket_ref ILIKE $${args.length} OR t.requester_name ILIKE $${args.length} OR t.requester_email ILIKE $${args.length})`);
      }
      const facetWhere = where.join(" AND ");

      const counts = await c.query(
        `SELECT status, COUNT(*)::int AS n FROM public.support_tickets t WHERE ${facetWhere} GROUP BY status`,
        args,
      );
      const byStatus: Record<string, number> = { open: 0, pending: 0, resolved: 0, closed: 0 };
      for (const r of counts.rows as any[]) byStatus[r.status] = r.n;

      const listWhere = status ? `${facetWhere} AND t.status = $${args.length + 1}` : facetWhere;
      const listArgs = status ? [...args, status] : args;
      const totalRes = await c.query(
        `SELECT COUNT(*)::int AS n FROM public.support_tickets t WHERE ${listWhere}`,
        listArgs,
      );
      const total = totalRes.rows[0]?.n ?? 0;

      const rows = await c.query(
        `SELECT t.id::text AS id, t.tenant_id::text AS tenant_id, t.ticket_ref, t.requester_type,
                t.requester_customer_id::text AS requester_customer_id,
                t.requester_staff_id::text AS requester_staff_id,
                t.requester_seller_id::text AS requester_seller_id,
                t.requester_user_id::text AS requester_user_id,
                t.requester_name, t.requester_email, t.subject, t.category,
                t.status, t.priority,
                t.assigned_staff_id::text AS assigned_staff_id,
                a.display_name AS assignee_name,
                t.visibility_level,
                t.assigned_team_id::text AS assigned_team_id,
                tm.name AS team_name,
                t.sla_policy_id::text AS sla_policy_id,
                t.first_response_due_at::text AS first_response_due_at,
                t.next_reply_due_at::text AS next_reply_due_at,
                t.resolution_due_at::text AS resolution_due_at,
                t.first_response_breached_at::text AS first_response_breached_at,
                t.resolution_breached_at::text AS resolution_breached_at,
                t.conversation_id::text AS conversation_id,
                t.first_public_reply_at::text AS first_public_reply_at,
                t.merged_into_id::text AS merged_into_id,
                t.last_message_at::text AS last_message_at,
                t.resolved_at::text AS resolved_at, t.closed_at::text AS closed_at,
                t.created_at::text AS created_at, t.updated_at::text AS updated_at,
                (SELECT COUNT(*)::int FROM public.crm_messages m WHERE m.conversation_id = t.conversation_id) AS message_count,
                (SELECT m.body FROM public.crm_messages m WHERE m.conversation_id = t.conversation_id
                  ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT 1) AS last_message_preview
           FROM public.support_tickets t
           LEFT JOIN public.crm_staff a ON a.id = t.assigned_staff_id
           LEFT JOIN public.support_teams tm ON tm.id = t.assigned_team_id
          WHERE ${listWhere}
          ORDER BY ${sort}
          LIMIT $${listArgs.length + 1} OFFSET $${listArgs.length + 2}`,
        [...listArgs, pageSize, (page - 1) * pageSize],
      );

      const assignees = await listAssignees(c, tenant);

      return NextResponse.json({
        tickets: rows.rows.map((r: any) => ({
          ...withEngineFields(mapTicket(r), r),
          assigneeName: r.assignee_name ?? null,
          messageCount: r.message_count ?? 0,
          lastMessagePreview: r.last_message_preview ?? null,
        })),
        total,
        page,
        pageSize,
        counts: byStatus,
        assignees,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load the support queue" }, { status: 500 });
  }
}
