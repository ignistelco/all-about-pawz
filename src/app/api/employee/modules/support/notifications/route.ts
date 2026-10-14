import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { SUPPORT_MODULE_CODE } from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/support/notifications — the staffer's OWN
// support_notifications (§20 §12: the single path for mentions,
// assignments, SLA warnings, escalations), read surface + mark-read.
//
// GATE: 'support' at read. Rows are predicated on the caller's tenant
// AND the caller's own staff id — a person reads only what was
// addressed to them. Mark-read touches only their own rows.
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

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10) || 50));

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const r = await c.query(
        `SELECT n.id::text AS id, n.kind, n.channel, n.ticket_id::text AS ticket_id,
                t.ticket_ref, n.ref, n.read_at::text AS read_at, n.created_at::text AS created_at
           FROM public.support_notifications n
           LEFT JOIN public.support_tickets t ON t.id = n.ticket_id AND t.tenant_id = n.tenant_id
          WHERE n.tenant_id = $1 AND n.recipient_staff_id = $2::uuid
          ORDER BY n.created_at DESC
          LIMIT $3`,
        [tenant, gate.staffId, limit],
      );
      const unread = r.rows.filter((n: any) => !n.read_at).length;
      return NextResponse.json({
        notifications: r.rows.map((n: any) => ({
          id: n.id, kind: n.kind, channel: n.channel,
          ticketId: n.ticket_id ?? null, ticketRef: n.ticket_ref ?? null,
          ref: n.ref ?? null, readAt: n.read_at ?? null, createdAt: n.created_at,
        })),
        unread,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/notifications GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load notifications" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const payload = await req.json().catch(() => null);
  const id = typeof payload?.id === "string" ? payload.id : null;
  const all = payload?.all === true;
  if (!id && !all) {
    return NextResponse.json({ ok: false, error: "id or all:true is required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const r = all
        ? await c.query(
            `UPDATE public.support_notifications
                SET read_at = now(), updated_at = now()
              WHERE tenant_id = $1 AND recipient_staff_id = $2::uuid AND read_at IS NULL
              RETURNING id::text AS id`,
            [tenant, gate.staffId],
          )
        : await c.query(
            `UPDATE public.support_notifications
                SET read_at = now(), updated_at = now()
              WHERE tenant_id = $1 AND recipient_staff_id = $2::uuid AND id = $3::uuid AND read_at IS NULL
              RETURNING id::text AS id`,
            [tenant, gate.staffId, id],
          );
      return NextResponse.json({ ok: true, marked: r.rows.length });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/notifications PATCH]", e.message);
    return NextResponse.json({ ok: false, error: e.message || "Failed to mark read" }, { status: 500 });
  }
}
