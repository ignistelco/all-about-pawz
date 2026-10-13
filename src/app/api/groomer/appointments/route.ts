import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";

// GET /api/groomer/appointments — appointments assigned to the logged-in groomer.
// Resolves the groomer via crm_staff.user_id matched to the session user.
// For now, accepts ?staff_id directly (the groomer portal passes it from session).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staff_id");
  const userId = searchParams.get("user_id");

  if (!staffId && !userId) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }

  try {
    return await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      // Resolve the staff ID: direct, or via the linked auth user.
      let resolvedStaffId: string | null = staffId;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId]
        );
        resolvedStaffId = s.rows[0]?.id || null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ appointments: [], total: 0 });
      }

      const r = await client.query(
        `SELECT a.id::text, a.appointment_number, a.starts_at, a.ends_at, a.status,
                a.deposit_amount, a.subtotal, a.total, a.amount_paid, a.customer_notes,
                c.id::text AS customer_id, c.first_name, c.last_name, c.phone, c.email
         FROM public.crm_appointments a
         LEFT JOIN public.crm_customers c ON c.id = a.customer_id
         WHERE a.tenant_id = $1 AND a.assigned_groomer_id = $2::uuid
           AND a.status NOT IN ('cancelled', 'no_show')
         ORDER BY a.starts_at ASC
         LIMIT 200`,
        [tenant, resolvedStaffId]
      );

      return NextResponse.json({
        appointments: r.rows,
        total: r.rows.length,
        staff_id: resolvedStaffId,
      });
    });
  } catch (e: any) {
    console.error("[groomer/appointments]", e.message);
    return NextResponse.json({ error: e.message || "Failed to fetch appointments" }, { status: 500 });
  }
}
