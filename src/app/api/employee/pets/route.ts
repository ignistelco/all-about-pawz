import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// GET /api/employee/pets — the pets THIS employee actually serves: distinct
// crm_pets drawn from their own assigned appointments (crm_appointment_pets),
// with the customer, handling notes / permanent alerts from the pet record,
// and first/last visit dates. Read-only; a pet appears here only because
// the signed-in employee has (or had) an appointment with it.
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
      if (!staffId && userId) {
        const s = await client.query(
          `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId],
        );
        staffId = s.rows[0]?.id || null;
      }
      if (!staffId) return NextResponse.json({ pets: [] });

      const r = await client.query(
        `SELECT p.id::text AS id, p.name, p.species, p.breed, p.coat_type, p.weight, p.weight_unit,
                p.handling_notes, p.permanent_alert, p.medical_alert, p.medical_notes, p.special_handling,
                p.nervous, p.aggressive, p.senior, p.puppy,
                c.first_name, c.last_name,
                COUNT(DISTINCT a.id)::int AS visits,
                MIN(a.starts_at)::text AS first_visit,
                MAX(a.starts_at)::text AS last_visit
           FROM public.crm_appointments a
           JOIN public.crm_appointment_pets ap ON ap.appointment_id = a.id AND ap.tenant_id = a.tenant_id
           JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
           LEFT JOIN public.crm_customers c ON c.id = a.customer_id
          WHERE a.tenant_id = $1 AND a.assigned_groomer_id = $2::uuid
            AND a.status NOT IN ('cancelled', 'no_show')
          GROUP BY p.id, p.name, p.species, p.breed, p.coat_type, p.weight, p.weight_unit,
                   p.handling_notes, p.permanent_alert, p.medical_alert, p.medical_notes, p.special_handling,
                   p.nervous, p.aggressive, p.senior, p.puppy, c.first_name, c.last_name
          ORDER BY MAX(a.starts_at) DESC
          LIMIT 200`,
        [tenant, staffId],
      );
      return NextResponse.json({ pets: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/pets]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load pets" }, { status: 500 });
  }
}
