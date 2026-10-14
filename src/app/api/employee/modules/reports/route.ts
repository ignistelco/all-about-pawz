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
// /api/employee/modules/reports — §7.12 Reports, the EMPLOYEE scoped
// surface (Sunny, 2026-10-14: employees get scoped surfaces in their own
// portal — they do not get into the admin doors, so this route never
// calls an admin route; it applies the platform gate's semantics on the
// employee side via src/lib/employee/module-gate.ts).
//
// §7.12 carries M7 — the same module whose ADMIN face is the platform
// analytics module (B.9: platform scope, revenue, P&L). This surface is
// NOT that face and does not widen into it. An employee's reports are
// about their own work and their shop's day:
//
//   mine  — the caller's own numbers over a chosen window (today / this
//           week / this month / a date range): their appointments on the
//           book by status, appointments they completed, hours clocked,
//           hours scheduled, and their commission ledger by status —
//           the windowed, by-status form of what §6.2 My Performance
//           and the Pay page each show for one fixed month.
//   today — the tenant's day in aggregate: today's appointments by
//           status, how many are in service now, how many were
//           completed today, how many sit unassigned, and who is on
//           shift today. Counts and the shift roster only — no customer
//           rows, no money beyond the caller's own commissions.
//
// READ-ONLY: every statement is a SELECT. There is nothing to write.
//
// NO EXPORT: the §7.12 leaf names no export for this surface, so none
// is built (named follow-on if the leaf ever names it).
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement
// = a 'reports' grant at read or above ('owner' staff = full). No
// staff row or no grant → 403 and NO report data.
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement; the personal blocks add staff_id = the caller's own staff
// row. Dates are tenant-local (the tenant's primary location timezone,
// 'America/Chicago' fallback — the Pay page's own resolution).
// ============================================================================

const MODULE_CODE = "reports";

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Reports area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const windowKind = (searchParams.get("window") || "month").toLowerCase();
  if (!["today", "week", "month", "range"].includes(windowKind)) {
    return NextResponse.json(
      { error: "window must be one of today | week | month | range" },
      { status: 400 },
    );
  }
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  if (
    windowKind === "range" &&
    (!fromParam || !toParam || !DATE_RE.test(fromParam) || !DATE_RE.test(toParam))
  ) {
    return NextResponse.json(
      { error: "window=range requires from and to as YYYY-MM-DD" },
      { status: 400 },
    );
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();
      const staffId = gate.staffId;

      const tzRow = await client.query(
        `SELECT COALESCE(
           (SELECT timezone FROM public.tenant_locations
             WHERE tenant_id = $1 AND timezone IS NOT NULL
             ORDER BY is_primary DESC LIMIT 1),
           'America/Chicago') AS tz`,
        [tenant],
      );
      const tz: string = tzRow.rows[0]?.tz || "America/Chicago";

      // Resolve the window to tenant-local dates [from, to] (inclusive).
      const win = await client.query(
        `SELECT (now() AT TIME ZONE $1)::date::text AS today,
                CASE $2
                  WHEN 'today' THEN (now() AT TIME ZONE $1)::date
                  WHEN 'week'  THEN date_trunc('week', (now() AT TIME ZONE $1))::date
                  WHEN 'month' THEN date_trunc('month', (now() AT TIME ZONE $1))::date
                  ELSE $3::date
                END::text AS from_date,
                CASE $2
                  WHEN 'today' THEN (now() AT TIME ZONE $1)::date
                  WHEN 'week'  THEN (date_trunc('week', (now() AT TIME ZONE $1)) + interval '6 days')::date
                  WHEN 'month' THEN (date_trunc('month', (now() AT TIME ZONE $1)) + interval '1 month - 1 day')::date
                  ELSE $4::date
                END::text AS to_date`,
        [tz, windowKind, fromParam, toParam],
      );
      const today = String(win.rows[0].today);
      const from = String(win.rows[0].from_date);
      const to = String(win.rows[0].to_date);
      if (from > to) {
        return NextResponse.json(
          { error: "from must be on or before to" },
          { status: 400 },
        );
      }

      // ---- MINE ------------------------------------------------------------
      const myBook = await client.query(
        `SELECT status, COUNT(*)::int AS n
           FROM public.crm_appointments
          WHERE tenant_id = $1 AND assigned_groomer_id = $2::uuid
            AND (starts_at AT TIME ZONE $3)::date BETWEEN $4::date AND $5::date
          GROUP BY status
          ORDER BY n DESC, status ASC`,
        [tenant, staffId, tz, from, to],
      );
      const myCompleted = await client.query(
        `SELECT COUNT(*)::int AS n
           FROM public.crm_appointments
          WHERE tenant_id = $1 AND assigned_groomer_id = $2::uuid
            AND status = 'completed'
            AND (completed_at AT TIME ZONE $3)::date BETWEEN $4::date AND $5::date`,
        [tenant, staffId, tz, from, to],
      );
      const myClock = await client.query(
        `SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(clock_out, now()) - clock_in)) / 3600.0), 0)::numeric AS hours,
                COUNT(*)::int AS entries,
                COUNT(*) FILTER (WHERE clock_out IS NULL)::int AS open_entries
           FROM public.crm_staff_time_clock_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND (clock_in AT TIME ZONE $3)::date BETWEEN $4::date AND $5::date`,
        [tenant, staffId, tz, from, to],
      );
      const myShifts = await client.query(
        `SELECT COUNT(*)::int AS shifts,
                COALESCE(SUM(EXTRACT(EPOCH FROM (ends_at - starts_at)) / 3600.0 - COALESCE(break_minutes, 0) / 60.0), 0)::numeric AS hours
           FROM public.crm_staff_shifts
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND shift_date BETWEEN $3::date AND $4::date`,
        [tenant, staffId, from, to],
      );
      const myComm = await client.query(
        `SELECT
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'pending'), 0)::numeric AS pending,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'approved'), 0)::numeric AS approved,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'paid'), 0)::numeric AS paid,
           COALESCE(SUM(commission_amount), 0)::numeric AS total,
           COUNT(*)::int AS lines
           FROM public.crm_commission_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND entry_type = 'earned' AND status <> 'void'
            AND earned_on BETWEEN $3::date AND $4::date`,
        [tenant, staffId, from, to],
      );

      // ---- TODAY AT THE SHOP ------------------------------------------------
      const dayBook = await client.query(
        `SELECT status, COUNT(*)::int AS n
           FROM public.crm_appointments
          WHERE tenant_id = $1
            AND (starts_at AT TIME ZONE $2)::date = $3::date
          GROUP BY status
          ORDER BY n DESC, status ASC`,
        [tenant, tz, today],
      );
      const dayFacts = await client.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'in_service')::int AS in_service_now,
                COUNT(*) FILTER (WHERE status = 'completed'
                  AND (completed_at AT TIME ZONE $2)::date = $3::date)::int AS completed_today,
                COUNT(*) FILTER (WHERE assigned_groomer_id IS NULL
                  AND status NOT IN ('cancelled', 'no_show', 'completed'))::int AS unassigned_open
           FROM public.crm_appointments
          WHERE tenant_id = $1
            AND ((starts_at AT TIME ZONE $2)::date = $3::date
                 OR status = 'in_service')`,
        [tenant, tz, today],
      );
      const roster = await client.query(
        `SELECT s.id::text AS staff_id, s.display_name AS name,
                sh.role, sh.status,
                sh.starts_at::text AS starts_at, sh.ends_at::text AS ends_at
           FROM public.crm_staff_shifts sh
           JOIN public.crm_staff s
             ON s.tenant_id = sh.tenant_id AND s.id = sh.staff_id
          WHERE sh.tenant_id = $1 AND sh.shift_date = $2::date
          ORDER BY sh.starts_at ASC, s.display_name ASC`,
        [tenant, today],
      );

      const byStatus = (rows: any[]) =>
        rows.map((r: any) => ({ status: String(r.status), count: Number(r.n) }));
      const mineBook = byStatus(myBook.rows);
      const shopBook = byStatus(dayBook.rows);
      const sumCounts = (rows: { count: number }[]) =>
        rows.reduce((a, r) => a + r.count, 0);
      const round1 = (n: number) => Math.round(n * 10) / 10;

      return NextResponse.json({
        accessLevel: gate.level,
        timezone: tz,
        window: { kind: windowKind, from, to },
        mine: {
          appointmentsByStatus: mineBook,
          appointmentsTotal: sumCounts(mineBook),
          completedInWindow: Number(myCompleted.rows[0]?.n ?? 0),
          clockedHours: round1(Number(myClock.rows[0]?.hours || 0)),
          clockEntries: Number(myClock.rows[0]?.entries ?? 0),
          openClockEntries: Number(myClock.rows[0]?.open_entries ?? 0),
          scheduledShifts: Number(myShifts.rows[0]?.shifts ?? 0),
          scheduledHours: round1(Number(myShifts.rows[0]?.hours || 0)),
          commissions: {
            pending: Number(myComm.rows[0]?.pending || 0),
            approved: Number(myComm.rows[0]?.approved || 0),
            paid: Number(myComm.rows[0]?.paid || 0),
            total: Number(myComm.rows[0]?.total || 0),
            lines: Number(myComm.rows[0]?.lines ?? 0),
          },
        },
        today: {
          date: today,
          appointmentsByStatus: shopBook,
          appointmentsTotal: sumCounts(shopBook),
          inServiceNow: Number(dayFacts.rows[0]?.in_service_now ?? 0),
          completedToday: Number(dayFacts.rows[0]?.completed_today ?? 0),
          unassignedOpen: Number(dayFacts.rows[0]?.unassigned_open ?? 0),
          roster: roster.rows.map((r: any) => ({
            staffId: r.staff_id,
            name: r.name,
            role: r.role ?? null,
            status: r.status,
            startsAt: r.starts_at,
            endsAt: r.ends_at,
          })),
        },
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/reports GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load reports" }, { status: 500 });
  }
}
