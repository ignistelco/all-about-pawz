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
// GET /api/employee/modules/appointments — §7.2 Appointments, the EMPLOYEE
// scoped surface's day book (Sunny, 2026-10-14: employees get scoped
// surfaces in their own portal — they never enter the admin doors, so this
// route never calls an admin route; it applies the platform gate's
// semantics on the employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: front-desk staff who hold the 'appointments' assignment
// but are NOT the appointment's assigned groomer. The native §4 pipeline
// (/api/employee/appointments) is the groomer's own-assigned view and is
// untouched — different surface, different gate. This is the whole
// location's book for the chosen window, the way the admin appointments
// face reads it, minus internals.
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement =
// an 'appointments' grant at read or above ('owner' staff = full, as in
// requireModuleApi). No staff row or no grant → 403 and NO book data.
//
// FIELD SET (the admin enriched list is the reference): time, status, the
// appointment's own money (deposit / subtotal / tax / total / paid /
// outstanding), customer name + contact, pets, services, the assigned
// groomer's NAME, location name, and the front-desk milestone stamps.
// Deliberately NOT carried: any staff id, created_by, source ids, lost
// reasons, booking outcome internals, and every audit internal.
//
// WINDOW: a date (America/Chicago) + a day span (1 = the day book,
// 7 = the week book). Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "appointments";

const APPOINTMENT_STATUSES = [
  "precheck", "deposit_paid", "scheduled", "assigned", "waiting_checkin",
  "confirmed", "checked_in", "in_service", "hold", "completed",
  "no_show", "cancelled", "rescheduled",
] as const;

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Appointments area is not assigned to you. Management sets the areas in each person's role.",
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

  const dateParam = (searchParams.get("date") || "").trim();
  if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  const days = searchParams.get("days") === "7" ? 7 : 1;
  const statusFilter = (searchParams.get("status") || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => (APPOINTMENT_STATUSES as readonly string[]).includes(s));
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      // Window bounds are computed in SQL in the shop's timezone: the
      // day starts at midnight America/Chicago on the chosen date
      // (default: today there).
      const params: unknown[] = [tenant, dateParam || null, days];
      let searchSql = "";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        searchSql = `AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p}
                      OR EXISTS (SELECT 1 FROM public.crm_appointment_pets ap
                                  JOIN public.crm_pets pt ON pt.id = ap.pet_id AND pt.tenant_id = a.tenant_id
                                 WHERE ap.appointment_id = a.id AND pt.name ILIKE ${p}))`;
      }
      const windowSql = `a.tenant_id = $1
        AND a.starts_at >= ((COALESCE($2::date, (now() AT TIME ZONE 'America/Chicago')::date))::timestamp AT TIME ZONE 'America/Chicago')
        AND a.starts_at <  ((COALESCE($2::date, (now() AT TIME ZONE 'America/Chicago')::date) + $3::int)::timestamp AT TIME ZONE 'America/Chicago')`;

      const counts = await client.query(
        `SELECT a.status, COUNT(*)::int AS n
           FROM public.crm_appointments a
           LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
          WHERE ${windowSql} ${searchSql}
          GROUP BY a.status`,
        params,
      );
      const byStatus: Record<string, number> = {};
      for (const s of APPOINTMENT_STATUSES) byStatus[s] = 0;
      for (const row of counts.rows as any[]) byStatus[row.status] = row.n;

      const listParams = [...params];
      let statusSql = "";
      if (statusFilter.length) {
        listParams.push(statusFilter);
        statusSql = `AND a.status = ANY($${listParams.length}::text[])`;
      }

      const r = await client.query(
        `SELECT a.id::text AS id, a.appointment_number, a.starts_at, a.ends_at, a.status,
                a.deposit_amount::float8 AS deposit_amount, a.subtotal::float8 AS subtotal,
                a.tax_total::float8 AS tax_total, a.total::float8 AS total,
                a.amount_paid::float8 AS amount_paid, a.outstanding_amount::float8 AS outstanding_amount,
                a.customer_notes, a.cancellation_reason, a.no_show_reason,
                a.service_type_confirmed, a.payment_method_confirmed,
                a.checked_in_at, a.started_at, a.completed_at,
                a.pickup_notification_sent_at, a.thank_you_sent_at,
                a.customer_id::text AS customer_id,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email, COALESCE(c.phone, c.mobile_phone) AS customer_phone,
                (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id) AS pet_names,
                (SELECT string_agg(p.breed, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id AND p.breed IS NOT NULL) AS pet_breeds,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                   JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                  WHERE aps.appointment_id = a.id) AS service_names,
                (SELECT COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), ''))
                   FROM public.crm_staff s WHERE s.id = a.assigned_groomer_id) AS groomer_name,
                (SELECT l.name FROM public.crm_locations l WHERE l.id = a.location_id) AS location_name
           FROM public.crm_appointments a
           LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
          WHERE ${windowSql} ${searchSql} ${statusSql}
          ORDER BY a.starts_at ASC
          LIMIT 500`,
        listParams,
      );

      return NextResponse.json({
        appointments: r.rows,
        total: r.rows.length,
        counts: byStatus,
        window: { date: dateParam || null, days },
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/appointments GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load appointments" }, { status: 500 });
  }
}
