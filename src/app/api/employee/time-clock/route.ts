import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/time-clock — SA-132 Clock In / SA-133 Clock Out.
//
//   GET  → today's entries for the signed-in employee + the open entry.
//   POST → { action: "in" | "out" } against crm_staff_time_clock_entries.
//
// One open entry per employee: clocking in twice is a 409, clocking out
// with nothing open is a 409 — the clock never invents a shift. Identity
// resolves session-first (employeeUserId), then crm_staff.user_id.
// ============================================================================

async function resolveStaff(client: any, tenant: string, userId: string | null, staffId: string | null) {
  if (staffId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, staffId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  return null;
}

async function tenantTz(client: any, tenant: string): Promise<string> {
  const r = await client.query(
    `SELECT COALESCE(
       (SELECT timezone FROM public.tenant_locations
         WHERE tenant_id = $1 AND timezone IS NOT NULL
         ORDER BY is_primary DESC LIMIT 1),
       'America/Chicago') AS tz`,
    [tenant],
  );
  return r.rows[0]?.tz || "America/Chicago";
}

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
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ entries: [], open: null });
      const tz = await tenantTz(client, tenant);
      const r = await client.query(
        `SELECT id::text AS id, clock_in::text AS clock_in, clock_out::text AS clock_out, source
           FROM public.crm_staff_time_clock_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND (clock_in AT TIME ZONE $3)::date = (now() AT TIME ZONE $3)::date
          ORDER BY clock_in ASC`,
        [tenant, staff.id, tz],
      );
      const entries = r.rows.map((c: any) => ({
        id: c.id, clockIn: c.clock_in, clockOut: c.clock_out, source: c.source, open: c.clock_out == null,
      }));
      return NextResponse.json({ entries, open: entries.find((e: any) => e.open) || null });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/time-clock GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load time clock" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const action = String(body?.action || "");
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);
  const staffParam = body?.staff_id ? String(body.staff_id) : null;
  if (action !== "in" && action !== "out") {
    return NextResponse.json({ error: 'action must be "in" or "out"' }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });

      const open = await client.query(
        `SELECT id::text AS id, clock_in::text AS clock_in
           FROM public.crm_staff_time_clock_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid AND clock_out IS NULL
          ORDER BY clock_in DESC LIMIT 1`,
        [tenant, staff.id],
      );
      const openRow = open.rows[0] || null;

      if (action === "in") {
        if (openRow) {
          return NextResponse.json(
            { error: "You are already clocked in", openSince: openRow.clock_in },
            { status: 409 },
          );
        }
        const ins = await client.query(
          `INSERT INTO public.crm_staff_time_clock_entries (id, tenant_id, staff_id, clock_in, source, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, now(), 'portal', now())
           RETURNING id::text AS id, clock_in::text AS clock_in`,
          [tenant, staff.id],
        );
        return NextResponse.json({ ok: true, action, entry: ins.rows[0] });
      }

      // action === "out"
      if (!openRow) {
        return NextResponse.json({ error: "You are not clocked in" }, { status: 409 });
      }
      const upd = await client.query(
        `UPDATE public.crm_staff_time_clock_entries
            SET clock_out = now()
          WHERE id = $1::uuid AND tenant_id = $2 AND clock_out IS NULL
          RETURNING id::text AS id, clock_in::text AS clock_in, clock_out::text AS clock_out`,
        [openRow.id, tenant],
      );
      if (upd.rows.length === 0) {
        return NextResponse.json({ error: "That shift was already closed" }, { status: 409 });
      }
      return NextResponse.json({ ok: true, action, entry: upd.rows[0] });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/time-clock POST]", e.message);
    return NextResponse.json({ error: e.message || "Time clock action failed" }, { status: 500 });
  }
}
