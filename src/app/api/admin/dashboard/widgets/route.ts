import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/admin/dashboard/widgets — Staff schedules, alerts, grooming records.
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("analytics", "read");
  if (gate) return gate;

  const tenant = resolveTenantId(req);
  const today = new Date().toISOString().slice(0, 10);

  const data = await withPg(async (client) => {
    // Staff schedules: staff + their today's appointment counts, their
    // profile commission rate, and commission accrued (pending) in the
    // real ledger — crm_commission_entries, written on appointment
    // completion at the profile rate.
    const { rows: staff } = await client.query(
      `SELECT s.id::text AS id, s.first_name, s.last_name, s.role, s.is_active,
              s.commission_rate,
              COUNT(a.id)::int AS today_appointments,
              COALESCE((
                SELECT SUM(e.commission_amount) FROM public.crm_commission_entries e
                 WHERE e.staff_id = s.id AND e.tenant_id = s.tenant_id
                   AND e.status = 'pending' AND e.entry_type = 'earned'
              ), 0)::numeric AS commission_accrued
       FROM public.crm_staff s
       LEFT JOIN public.crm_appointments a
         ON a.assigned_groomer_id = s.id
         AND a.tenant_id = s.tenant_id
         AND DATE(a.starts_at) = $2::date
       WHERE s.tenant_id = $1 AND s.is_active IS NOT FALSE
       GROUP BY s.id, s.first_name, s.last_name, s.role, s.is_active, s.commission_rate
       ORDER BY s.first_name`,
      [tenant, today]
    );

    // Alerts: low inventory, failed payments, unassigned appointments
    const alerts: Array<{ id: string; type: string; severity: string; message: string; link: string }> = [];

    // Low inventory: catalog items whose SKU carries stock (≥1 movement)
    // with net on-hand ≤ 5 — the same definition as /dashboard/kpis.
    // (The old query joined im.sku_id (uuid) to ci.sku (text) — Postgres
    // has no uuid=text operator, so it threw 42883 and 500'd this whole
    // endpoint, taking staff schedules and every alert down with it.
    // The join key is ci.sku_id, and unstocked dropship items with no
    // movement history are not "low stock" — they hold no local stock.)
    const { rows: lowStock } = await client.query(
      `SELECT COUNT(*)::int AS c
         FROM public.commerce_catalog_items ci
        WHERE ci.tenant_id = $1 AND ci.active IS TRUE
          AND EXISTS (
            SELECT 1 FROM public.erp_inventory_movements im
             WHERE im.sku_id = ci.sku_id AND im.tenant_id = ci.tenant_id
          )
          AND COALESCE((
            SELECT SUM(CASE WHEN im2.movement_type IN ('sale','damage','scrap','ship') THEN -im2.quantity ELSE im2.quantity END)
              FROM public.erp_inventory_movements im2
             WHERE im2.sku_id = ci.sku_id AND im2.tenant_id = ci.tenant_id
          ), 0) <= 5`,
      [tenant]
    );
    if (lowStock[0]?.c > 0) {
      alerts.push({
        id: "low-stock",
        type: "inventory",
        severity: "warning",
        message: `${lowStock[0].c} products are low on stock (≤5 units)`,
        link: "/admin/inventory",
      });
    }

    // Failed payments (last 7 days)
    const { rows: failed } = await client.query(
      `SELECT COUNT(*)::int AS c FROM public.commerce_payments
       WHERE tenant_id = $1 AND status = 'failed'
         AND created_at >= now() - interval '7 days'`,
      [tenant]
    );
    if (failed[0]?.c > 0) {
      alerts.push({
        id: "failed-payments",
        type: "payments",
        severity: "error",
        message: `${failed[0].c} failed payments in the last 7 days`,
        link: "/admin/payments",
      });
    }

    // Unassigned appointments (today + future)
    const { rows: unassigned } = await client.query(
      `SELECT COUNT(*)::int AS c FROM public.crm_appointments
       WHERE tenant_id = $1 AND assigned_groomer_id IS NULL
         AND starts_at >= now() AND status NOT IN ('cancelled', 'completed', 'no_show')`,
      [tenant]
    );
    if (unassigned[0]?.c > 0) {
      alerts.push({
        id: "unassigned-appts",
        type: "appointments",
        severity: "info",
        message: `${unassigned[0].c} upcoming appointments need a groomer assigned`,
        link: "/admin/appointments",
      });
    }

    // Grooming records: check if table exists and has data
    let groomingRecords: any[] = [];
    try {
      const { rows: gr } = await client.query(
        `SELECT id::text AS id, created_at::text AS created_at
         FROM public.grooming_records
         WHERE tenant_id = $1
         ORDER BY created_at DESC LIMIT 5`,
        [tenant]
      );
      groomingRecords = gr;
    } catch {
      // Table doesn't exist or no access — honest empty
      groomingRecords = [];
    }

    return {
      staffSchedules: staff.map((s: any) => ({
        id: s.id,
        name: [s.first_name, s.last_name].filter(Boolean).join(" ") || "—",
        role: s.role || "—",
        todayAppointments: s.today_appointments || 0,
        status: s.is_active ? "active" : "inactive",
        commissionRate: s.commission_rate != null ? Number(s.commission_rate) : null,
        commissionAccrued: Number(s.commission_accrued || 0),
      })),
      alerts,
      groomingRecords,
    };
  });

  return NextResponse.json(data);
}
