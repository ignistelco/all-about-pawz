import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/notifications — K3 · Notifications, the EMPLOYEE leg of
// the Admin Data Graph (K3 fans broadcasts out to Seller + Customer +
// Employee + Telemed; each audience reads its own store).
//
// STORE: public.employee_notifications (migration 20261052). The platform
// already carried the per-audience sibling for customers
// (customer_notifications) and sellers (seller_notifications) but no staff
// store existed in any schema — the support desk's support_notifications
// is a ticket-event log, not a staff broadcast store. 20261052 creates
// the missing sibling shaped on seller_notifications, keyed to crm_staff.
//
// SCOPING: every statement carries tenant_id AND the caller's own
// staff_id as predicates — an employee can only ever read or mark their
// own notifications. Staff resolution is the B.7 pattern (crm_staff row
// in the resolved tenant for the session-authoritative auth id).
//
// The admin broadcast WRITER is a separate K-layer surface that does not
// exist yet; until management sends a broadcast this list is honestly
// empty and the page says exactly that.
// ============================================================================

async function resolveStaff(
  client: { query: (sql: string, params: unknown[]) => Promise<{ rows: any[] }> },
  tenant: string,
  userId: string,
): Promise<string | null> {
  const s = await client.query(
    `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
    [tenant, userId],
  );
  return s.rows[0]?.id ?? null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaff(client, tenant, userId);
      if (!staffId) return NextResponse.json({ notifications: [], unread: 0 });

      const r = await client.query(
        `SELECT id::text AS id, notification_type, title, body, is_read, link, created_at
           FROM public.employee_notifications
          WHERE tenant_id = $1 AND staff_id = $2::uuid
          ORDER BY created_at DESC
          LIMIT 100`,
        [tenant, staffId],
      );
      const rows = r.rows as Record<string, unknown>[];
      return NextResponse.json({
        notifications: rows.map((n) => ({
          id: n.id,
          type: n.notification_type,
          title: n.title,
          body: n.body,
          isRead: Boolean(n.is_read),
          link: n.link,
          createdAt: n.created_at,
        })),
        unread: rows.filter((n) => !n.is_read).length,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/notifications GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load notifications" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { user_id?: string; id?: string; all?: boolean };
  const userId = await employeeUserId(body.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  if (!body.all && !body.id) {
    return NextResponse.json({ error: "id or all required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaff(client, tenant, userId);
      if (!staffId) return NextResponse.json({ updated: 0 });

      // Own rows only: tenant + staff are predicates in the UPDATE itself,
      // so a foreign id updates nothing.
      const r = body.all
        ? await client.query(
            `UPDATE public.employee_notifications
                SET is_read = true
              WHERE tenant_id = $1 AND staff_id = $2::uuid AND is_read = false`,
            [tenant, staffId],
          )
        : await client.query(
            `UPDATE public.employee_notifications
                SET is_read = true
              WHERE tenant_id = $1 AND staff_id = $2::uuid AND id = $3::uuid AND is_read = false`,
            [tenant, staffId, body.id],
          );
      return NextResponse.json({ updated: r.rowCount ?? 0 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/notifications PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update notifications" }, { status: 500 });
  }
}
