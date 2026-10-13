import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// GET /api/employee/pay — the signed-in employee's own pay view.
// Resolves the staff record via crm_staff.user_id (same pattern as
// /api/employee/appointments). Returns:
//   staff   — the pay profile ON the staff record (read-only here):
//             pay_type, hourly_rate, salary_amount + salary_period,
//             commission_rate (percent of service price).
//   clockToday — today's time-clock entries (tenant timezone), if any.
//   period  — this calendar month's commission totals by ledger status.
//   lines   — this month's commission ledger lines (per appointment/service)
//             from crm_commission_entries.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staff_id");
  const userId = await employeeUserId(searchParams.get("user_id"));

  if (!staffId && !userId) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let resolvedStaffId: string | null = staffId;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId],
        );
        resolvedStaffId = s.rows[0]?.id || null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ staff: null, clockToday: [], period: null, lines: [] });
      }

      const prof = await client.query(
        `SELECT id::text AS id, display_name, role, is_groomer,
                pay_type, hourly_rate::numeric AS hourly_rate,
                salary_amount::numeric AS salary_amount, salary_period,
                commission_rate::numeric AS commission_rate
           FROM public.crm_staff
          WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, resolvedStaffId],
      );
      const staff = prof.rows[0];
      if (!staff) {
        return NextResponse.json({ staff: null, clockToday: [], period: null, lines: [] });
      }

      const tzRow = await client.query(
        `SELECT COALESCE(
           (SELECT timezone FROM public.tenant_locations
             WHERE tenant_id = $1 AND timezone IS NOT NULL
             ORDER BY is_primary DESC LIMIT 1),
           'America/Chicago') AS tz`,
        [tenant],
      );
      const tz = tzRow.rows[0]?.tz || "America/Chicago";

      const clock = await client.query(
        `SELECT id::text AS id, clock_in::text AS clock_in, clock_out::text AS clock_out, source
           FROM public.crm_staff_time_clock_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND (clock_in AT TIME ZONE $3)::date = (now() AT TIME ZONE $3)::date
          ORDER BY clock_in ASC`,
        [tenant, resolvedStaffId, tz],
      );

      const totals = await client.query(
        `SELECT
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'pending'), 0)::numeric AS pending_total,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'approved'), 0)::numeric AS approved_total,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'paid'), 0)::numeric AS paid_total,
           COALESCE(SUM(commission_amount), 0)::numeric AS month_total,
           COUNT(*)::int AS entry_count
         FROM public.crm_commission_entries
        WHERE tenant_id = $1 AND staff_id = $2::uuid
          AND entry_type = 'earned' AND status <> 'void'
          AND earned_on >= date_trunc('month', CURRENT_DATE)::date
          AND earned_on < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date`,
        [tenant, resolvedStaffId],
      );

      const lines = await client.query(
        `SELECT e.id::text AS id, e.earned_on::text AS earned_on,
                e.basis_amount::numeric AS basis_amount,
                e.rate_percent::numeric AS rate_percent,
                e.commission_amount::numeric AS commission_amount,
                e.status,
                a.appointment_number, a.starts_at::text AS appointment_starts_at,
                sv.name AS service_name
           FROM public.crm_commission_entries e
           LEFT JOIN public.crm_appointments a ON a.id = e.appointment_id
           LEFT JOIN public.crm_services sv ON sv.id = e.service_id
          WHERE e.tenant_id = $1 AND e.staff_id = $2::uuid
            AND e.entry_type = 'earned' AND e.status <> 'void'
            AND e.earned_on >= date_trunc('month', CURRENT_DATE)::date
            AND e.earned_on < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date
          ORDER BY e.earned_on DESC, e.created_at DESC
          LIMIT 100`,
        [tenant, resolvedStaffId],
      );

      const t = totals.rows[0] || {};
      return NextResponse.json({
        staff: {
          id: staff.id,
          name: staff.display_name,
          role: staff.role,
          isGroomer: !!staff.is_groomer,
          payType: staff.pay_type || "hourly",
          hourlyRate: staff.hourly_rate == null ? null : Number(staff.hourly_rate),
          salaryAmount: staff.salary_amount == null ? null : Number(staff.salary_amount),
          salaryPeriod: staff.salary_period || "annual",
          commissionRate: staff.commission_rate == null ? null : Number(staff.commission_rate),
        },
        clockToday: clock.rows.map((c: any) => ({
          id: c.id, clockIn: c.clock_in, clockOut: c.clock_out, source: c.source,
          open: c.clock_out == null,
        })),
        period: {
          pending: Number(t.pending_total || 0),
          approved: Number(t.approved_total || 0),
          paid: Number(t.paid_total || 0),
          total: Number(t.month_total || 0),
          entryCount: Number(t.entry_count || 0),
        },
        lines: lines.rows.map((l: any) => ({
          id: l.id,
          earnedOn: l.earned_on,
          appointmentNumber: l.appointment_number,
          appointmentStartsAt: l.appointment_starts_at,
          serviceName: l.service_name,
          basisAmount: Number(l.basis_amount || 0),
          ratePercent: l.rate_percent == null ? null : Number(l.rate_percent),
          commissionAmount: Number(l.commission_amount || 0),
          status: l.status,
        })),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/pay]", e.message);
    return NextResponse.json({ error: e.message || "Failed to fetch pay" }, { status: 500 });
  }
}
