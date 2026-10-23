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
//   directDeposit — the employee's OWN bank state from the same staff
//             record (crm_staff.bank_*), MASKED to last-4 in this
//             response — full numbers never leave the server.
//   PATCH   — set/replace the caller's OWN direct deposit (BL-12,
//             §6.3): routing (9 digits), account (4–17 digits),
//             type (checking|savings), validated, written to the
//             caller's staff row only (resolved from the session
//             user, tenant-predicated) — the row the admin payroll
//             ACH export reads.
//   clockToday — today's time-clock entries (tenant timezone), if any.
//   period  — this calendar month's commission totals by ledger status.
//   lines   — this month's commission ledger lines (per appointment/service)
//             from crm_commission_entries.
//   payStubs — the employee's lines in real payroll runs
//             (public.payroll_run_items ⋈ public.payroll_runs, the store
//             the payroll engine writes): run number, period, pay date,
//             run status, hours, gross, tax withheld, commission, net —
//             the recorded figures, never recomputed here.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));

  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let resolvedStaffId: string | null = null;
      if (userId) {
        const s = await client.query(
          `SELECT id::text FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId],
        );
        resolvedStaffId = s.rows[0]?.id || null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ staff: null, clockToday: [], period: null, lines: [], payStubs: [] });
      }

      const prof = await client.query(
        `SELECT id::text AS id, display_name, role, is_groomer,
                pay_type, hourly_rate::numeric AS hourly_rate,
                salary_amount::numeric AS salary_amount, salary_period,
                commission_rate::numeric AS commission_rate,
                bank_routing_number, bank_account_number, bank_account_type
           FROM public.crm_staff
          WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, resolvedStaffId],
      );
      const staff = prof.rows[0];
      if (!staff) {
        return NextResponse.json({ staff: null, clockToday: [], period: null, lines: [], payStubs: [] });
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

      // Pay stubs: this employee's items in payroll runs (fail-soft —
      // an unavailable runs store reads as no stubs, never an error).
      const stubs = await client.query(
        `SELECT i.id::text AS id, r.number AS run_number, r.status AS run_status,
                r.pay_period_start::text AS period_start, r.pay_period_end::text AS period_end,
                r.pay_date::text AS pay_date,
                i.hours_regular::numeric AS hours_regular, i.hours_overtime::numeric AS hours_overtime,
                i.gross_wages::numeric AS gross_wages, i.tax_withheld::numeric AS tax_withheld,
                i.commission_amount::numeric AS commission_amount, i.net_paid::numeric AS net_paid
           FROM public.payroll_run_items i
           JOIN public.payroll_runs r ON r.id = i.payroll_run_id AND r.tenant_id = $1
          WHERE i.employee_id = $2::uuid
          ORDER BY r.pay_date DESC, r.created_at DESC
          LIMIT 24`,
        [tenant, resolvedStaffId],
      ).catch(() => ({ rows: [] as any[] }));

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
        directDeposit: {
          configured: Boolean(staff.bank_routing_number && staff.bank_account_number),
          routingLast4: staff.bank_routing_number
            ? String(staff.bank_routing_number).slice(-4)
            : null,
          accountLast4: staff.bank_account_number
            ? String(staff.bank_account_number).slice(-4)
            : null,
          accountType: staff.bank_account_type || null,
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
        payStubs: stubs.rows.map((s: any) => ({
          id: s.id,
          runNumber: s.run_number,
          runStatus: s.run_status,
          periodStart: s.period_start,
          periodEnd: s.period_end,
          payDate: s.pay_date,
          hoursRegular: Number(s.hours_regular || 0),
          hoursOvertime: Number(s.hours_overtime || 0),
          grossWages: Number(s.gross_wages || 0),
          taxWithheld: Number(s.tax_withheld || 0),
          commissionAmount: Number(s.commission_amount || 0),
          netPaid: Number(s.net_paid || 0),
        })),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/pay]", e.message);
    return NextResponse.json({ error: e.message || "Failed to fetch pay" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// PATCH — set or replace the caller's OWN direct deposit (BL-12 §6.3).
// The staff row is resolved from the session user exactly as GET
// resolves it, and the UPDATE is predicated on tenant + staff id +
// user_id, so the only row this can ever touch is the caller's own.
// Full numbers are stored on the staff record (the admin payroll ACH
// export reads them there); the response echoes last-4 only.
// ---------------------------------------------------------------------------
export async function PATCH(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  const userId = await employeeUserId(payload?.user_id);
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  // `clear: true` removes direct deposit (capability carried over from the
  // retired /api/employee/bank endpoint, BL-3 — one endpoint owns this leg).
  const clear = payload?.clear === true;
  const routing = String(payload?.routing_number || "").replace(/[\s-]/g, "");
  const account = String(payload?.account_number || "").replace(/[\s-]/g, "");
  const accountType = String(payload?.account_type || "").trim().toLowerCase();
  if (!clear) {
    if (!/^\d{9}$/.test(routing)) {
      return NextResponse.json(
        { error: "The routing number must be exactly 9 digits." },
        { status: 400 },
      );
    }
    if (!/^\d{4,17}$/.test(account)) {
      return NextResponse.json(
        { error: "The account number must be 4 to 17 digits." },
        { status: 400 },
      );
    }
    if (accountType !== "checking" && accountType !== "savings") {
      return NextResponse.json(
        { error: "Account type must be checking or savings." },
        { status: 400 },
      );
    }
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const upd = await client.query(
        `UPDATE public.crm_staff
            SET bank_routing_number = $3,
                bank_account_number = $4,
                bank_account_type = $5,
                updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2::uuid
          RETURNING bank_routing_number, bank_account_number, bank_account_type`,
        [tenant, userId, clear ? null : routing, clear ? null : account, clear ? null : accountType],
      );
      const row = upd.rows[0] as any;
      if (!row) {
        return NextResponse.json(
          { error: "No staff record is linked to your sign-in, so there is nowhere to save direct deposit." },
          { status: 404 },
        );
      }
      return NextResponse.json({
        ok: true,
        directDeposit: {
          configured: !clear,
          routingLast4: row.bank_routing_number ? String(row.bank_routing_number).slice(-4) : null,
          accountLast4: row.bank_account_number ? String(row.bank_account_number).slice(-4) : null,
          accountType: row.bank_account_type || null,
        },
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/pay PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to save direct deposit" }, { status: 500 });
  }
}
