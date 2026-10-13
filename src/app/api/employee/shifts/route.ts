import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// GET /api/employee/shifts — SA-128's roster half: the signed-in employee's
// own shifts from crm_staff_shifts (the same rows Admin → Staff scheduling
// writes via SA-126/127). Returns the recent past week plus everything
// upcoming, oldest first, with the shift's location name from crm_locations
// (the table shift location_id points at). Read-only — shift changes are
// a manager action. No shifts is an honest empty list, never invented rows.
// ============================================================================

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let staffId: string | null = staffParam;
      if (staffId) {
        const s = await client.query(
          `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, staffId],
        );
        staffId = s.rows[0]?.id || null;
      } else if (userId) {
        const s = await client.query(
          `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId],
        );
        staffId = s.rows[0]?.id || null;
      }
      if (!staffId) return NextResponse.json({ shifts: [] });

      const tzRow = await client.query(
        `SELECT COALESCE(
           (SELECT timezone FROM public.tenant_locations
             WHERE tenant_id = $1 AND timezone IS NOT NULL
             ORDER BY is_primary DESC LIMIT 1),
           'America/Chicago') AS tz`,
        [tenant],
      );
      const tz = tzRow.rows[0]?.tz || "America/Chicago";

      const r = await client.query(
        `SELECT sh.id::text AS id, sh.shift_date::text AS shift_date,
                sh.starts_at::text AS starts_at, sh.ends_at::text AS ends_at,
                sh.status, sh.role, sh.break_minutes, sh.notes,
                loc.name AS location_name
           FROM public.crm_staff_shifts sh
           LEFT JOIN public.crm_locations loc ON loc.id = sh.location_id AND loc.tenant_id = sh.tenant_id
          WHERE sh.tenant_id = $1 AND sh.staff_id = $2::uuid
            AND sh.shift_date >= ((now() AT TIME ZONE $3)::date - 7)
          ORDER BY sh.starts_at ASC
          LIMIT 100`,
        [tenant, staffId, tz],
      );
      return NextResponse.json({ shifts: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/shifts GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load shifts" }, { status: 500 });
  }
}
