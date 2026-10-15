import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import {
  getTicketById, listTicketEvents, listTicketMessages, logTicketEvent,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority, type SupportTicketStatus,
} from "@/lib/support/tickets";
import { notifyTicketResolved } from "@/lib/support/notify";
import {
  SUPPORT_MODULE_CODE,
  holdsGatePermission,
  listAssignees,
  regulatedPermissionFor,
  staffIdentity,
  visibilitySql,
  withEngineFields,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/support/[id] — one ticket on the employee
// Support surface.
//   GET   → ticket + full conversation (staff side: internal notes the
//           desk dual-wrote are flagged in the thread) + the append-only
//           event timeline (internal notes live here, §20 §3) + the
//           ticket's escalation state as stored + any engine drafts
//           waiting on the ticket + its §6 regulated detail — the last
//           ONLY behind its §18 permission code (see below).
//   PATCH → { status?, priority?, category?, assignedStaffId? } — the
//           desk's lifecycle transitions, every change an event;
//           resolved/closed fire the thank-you email (best-effort).
//
// GATE: 'support' at read (GET) / write (PATCH) via the employee module
// gate. The ticket must sit in the caller's tenant AND within the
// caller's §18 visibility reach — anything else is a 404, exactly as if
// the ticket weren't theirs to see.
//
// §6 REGULATED DETAIL: categories dmca / privacy_request / chargeback /
// legal / law_enforcement / trust_safety carry a 1:1 detail store. It
// is read ONLY when the caller holds the store's §18 code —
// platform_has_permission semantics: the 'support' module at write or
// full (owner staff = full). Without it, the ticket shows WITHOUT its
// regulated detail and the response names the restriction
// (regulatedRestricted) — restricted, never silently hidden, never
// leaked.
// ============================================================================

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Support area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

const notFound = () => NextResponse.json({ error: "Ticket not found" }, { status: 404 });

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return id;
}

/** Tenant + visibility reach: the ticket as THIS caller may see it. */
async function visibleTicket(c: any, tenant: string, id: string, gate: any) {
  const params: unknown[] = [tenant];
  const vis = visibilitySql("t", params, gate);
  params.push(id);
  const r = await c.query(
    `SELECT t.id::text AS id FROM public.support_tickets t
      WHERE t.tenant_id = $1 AND ${vis} AND t.id = $${params.length}::uuid LIMIT 1`,
    params,
  );
  if (!r.rows[0]) return null;
  return getTicketById(c, tenant, id);
}

/** The ticket's §6 detail store, §18-gated. Returns the detail (or null
 * when the ticket has none on file) plus the restriction to name. */
async function regulatedDetail(c: any, tenant: string, ticket: any, gate: any) {
  const code = regulatedPermissionFor(ticket.category);
  if (!code) return { regulated: null, regulatedRestricted: null };
  if (!holdsGatePermission(gate)) return { regulated: null, regulatedRestricted: { code } };
  const store =
    ticket.category === "dmca"
      ? "dmca_details"
      : ticket.category === "privacy_request"
        ? "privacy_request_details"
        : ticket.category === "chargeback"
          ? "chargeback_details"
          : "support_case_details";
  const r = await c.query(
    `SELECT * FROM public.${store} WHERE tenant_id = $1 AND ticket_id = $2::uuid LIMIT 1`,
    [tenant, ticket.id],
  ).catch(() => ({ rows: [] as any[] }));
  return { regulated: r.rows[0] ?? null, regulatedRestricted: null };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();

      const messages = await listTicketMessages(c, ticket, { includeInternal: true });
      const events = await listTicketEvents(c, ticket.id);

      const rawRes = await c.query(
        `SELECT t.visibility_level, t.assigned_team_id::text AS assigned_team_id,
                tm.name AS team_name, t.sla_policy_id::text AS sla_policy_id,
                t.first_response_due_at::text AS first_response_due_at,
                t.next_reply_due_at::text AS next_reply_due_at,
                t.resolution_due_at::text AS resolution_due_at,
                t.first_response_breached_at::text AS first_response_breached_at,
                t.resolution_breached_at::text AS resolution_breached_at
           FROM public.support_tickets t
           LEFT JOIN public.support_teams tm ON tm.id = t.assigned_team_id
          WHERE t.tenant_id = $1 AND t.id = $2::uuid LIMIT 1`,
        [tenant, ticket.id],
      );
      const raw = rawRes.rows[0] ?? {};

      const draftsRes = await c.query(
        `SELECT id::text AS id, body, metadata, created_at::text AS created_at
           FROM public.support_drafts
          WHERE tenant_id = $1 AND ticket_id = $2::uuid
          ORDER BY created_at ASC`,
        [tenant, ticket.id],
      ).catch(() => ({ rows: [] as any[] }));

      const escalationEvents = events.filter((e) =>
        ["sla_warning", "sla_breached", "escalated", "escalated_to_master"].includes(e.type));
      const { regulated, regulatedRestricted } = await regulatedDetail(c, tenant, ticket, gate);
      const assignees = await listAssignees(c, tenant);

      return NextResponse.json({
        ticket: withEngineFields(ticket, raw),
        messages,
        events,
        escalation: {
          firstResponseBreachedAt: raw.first_response_breached_at ?? null,
          resolutionBreachedAt: raw.resolution_breached_at ?? null,
          warnings: escalationEvents.filter((e) => e.type === "sla_warning").length,
          breaches: escalationEvents.filter((e) => e.type === "sla_breached").length,
          escalations: escalationEvents.filter(
            (e) => e.type === "escalated" || e.type === "escalated_to_master",
          ).length,
          lastEvent: escalationEvents.length > 0 ? escalationEvents[escalationEvents.length - 1] : null,
        },
        drafts: draftsRes.rows.map((d: any) => ({
          id: d.id, body: d.body, metadata: d.metadata ?? {}, createdAt: d.created_at,
        })),
        regulated,
        regulatedRestricted,
        assignees,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/[id] GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load the ticket" }, { status: 500 });
  }
}

const STATUSES: SupportTicketStatus[] = ["open", "pending", "resolved", "closed"];
const PRIORITIES: SupportPriority[] = ["low", "normal", "high", "urgent"];

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);
  const payload = await req.json().catch(() => null);
  if (!payload) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 });

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();
      const me = await staffIdentity(c, tenant, gate.staffId);

      const sets: string[] = ["updated_at = now()"];
      const args: any[] = [ticket.id];
      const events: { type: string; detail: Record<string, unknown> }[] = [];
      let resolvedOutcome: "resolved" | "closed" | null = null;

      if (payload.status !== undefined) {
        if (!STATUSES.includes(payload.status)) {
          return NextResponse.json({ ok: false, error: `Unknown status "${payload.status}"` }, { status: 400 });
        }
        args.push(payload.status); sets.push(`status = $${args.length}`);
        if (payload.status === "resolved") sets.push("resolved_at = now()", "closed_at = NULL");
        else if (payload.status === "closed") sets.push("closed_at = now()", "resolved_at = COALESCE(resolved_at, now())");
        else sets.push("resolved_at = NULL", "closed_at = NULL");
        if (payload.status !== ticket.status) {
          events.push({ type: "status_changed", detail: { from: ticket.status, to: payload.status } });
          if (payload.status === "resolved" || payload.status === "closed") resolvedOutcome = payload.status;
        }
      }
      if (payload.priority !== undefined && payload.priority !== ticket.priority) {
        if (!PRIORITIES.includes(payload.priority)) {
          return NextResponse.json({ ok: false, error: `Unknown priority "${payload.priority}"` }, { status: 400 });
        }
        args.push(payload.priority); sets.push(`priority = $${args.length}`);
        events.push({ type: "priority_changed", detail: { from: ticket.priority, to: payload.priority } });
      }
      if (payload.category !== undefined && payload.category !== ticket.category) {
        if (!SUPPORT_CATEGORIES.includes(payload.category) && !["privacy_request", "trust_safety", "legal", "law_enforcement", "chargeback"].includes(payload.category)) {
          return NextResponse.json({ ok: false, error: `Unknown category "${payload.category}"` }, { status: 400 });
        }
        args.push(payload.category); sets.push(`category = $${args.length}`);
        events.push({ type: "category_changed", detail: { from: ticket.category, to: payload.category } });
      }
      if (payload.assignedStaffId !== undefined && payload.assignedStaffId !== ticket.assignedStaffId) {
        if (payload.assignedStaffId === null) {
          sets.push("assigned_staff_id = NULL");
          events.push({ type: "assigned", detail: { from: ticket.assignedStaffId, to: null } });
        } else {
          const chk = await c.query(
            `SELECT id, display_name FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2 AND is_active`,
            [payload.assignedStaffId, tenant],
          );
          if (chk.rows.length === 0) {
            return NextResponse.json({ ok: false, error: "Assignee is not an active staff member of this location" }, { status: 400 });
          }
          args.push(payload.assignedStaffId); sets.push(`assigned_staff_id = $${args.length}::uuid`);
          events.push({ type: "assigned", detail: { from: ticket.assignedStaffId, to: payload.assignedStaffId, toName: chk.rows[0].display_name } });
        }
      }

      await c.query(`UPDATE public.support_tickets SET ${sets.join(", ")} WHERE id = $1::uuid`, args);
      for (const e of events) {
        await logTicketEvent(c, tenant, ticket.id, {
          type: e.type, actorStaffId: gate.staffId, actorLabel: me.name, detail: e.detail,
        }).catch(() => {});
      }

      const updated = await getTicketById(c, tenant, id);
      // The thank-you leg fires on the resolved/closed transition only.
      const emailed = resolvedOutcome && updated ? await notifyTicketResolved(updated, resolvedOutcome) : false;
      return NextResponse.json({ ok: true, ticket: updated, emailed });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/[id] PATCH]", e.message);
    return NextResponse.json({ ok: false, error: e.message || "Failed to update the ticket" }, { status: 500 });
  }
}
