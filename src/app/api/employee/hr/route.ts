import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/hr — the employee HR surface (A.11.3):
//   GET   → profile (own crm_staff contact fields), documents
//           (SA-134, crm_staff_documents, signed when a file is stored),
//           training (SA-137, crm_staff_training_records), and performance
//           (SA-135: this month's completed appointments, clocked hours,
//           and commission totals — all from the real tables).
//   PATCH → SA-136 Edit Profile: the employee updates their OWN phone and
//           bio only. Pay fields, role, and identity stay manager-owned.
// ============================================================================

async function resolveStaff(client: any, tenant: string, userId: string | null, staffId: string | null) {
  if (staffId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id, display_name, email, phone, bio, role, is_groomer, hire_date::text AS hire_date
         FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, staffId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id, display_name, email, phone, bio, role, is_groomer, hire_date::text AS hire_date
         FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  return null;
}

// Staff document files: a storage_path that is already a URL is returned
// as-is. Bucket-relative paths have no established bucket convention yet,
// so they surface as null (the document's name/type/status still show) —
// never a fabricated link.
function staffDocUrl(path: string): string | null {
  if (/^https?:\/\//.test(path)) return path;
  return null;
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
      if (!staff) {
        return NextResponse.json({ profile: null, documents: [], training: [], performance: null });
      }

      const docs = await client.query(
        `SELECT id::text AS id, document_type, name, storage_path, status,
                uploaded_at::text AS uploaded_at, expires_at::text AS expires_at
           FROM public.crm_staff_documents
          WHERE tenant_id = $1 AND staff_id = $2::uuid
          ORDER BY uploaded_at DESC NULLS LAST, created_at DESC`,
        [tenant, staff.id],
      );
      const documents = docs.rows.map((d: any) => ({
        id: d.id,
        type: d.document_type,
        name: d.name,
        status: d.status,
        uploadedAt: d.uploaded_at,
        expiresAt: d.expires_at,
        url: d.storage_path ? staffDocUrl(String(d.storage_path)) : null,
      }));

      const training = await client.query(
        `SELECT id::text AS id, training_name, status,
                completed_at::text AS completed_at, expires_at::text AS expires_at,
                certificate_uri
           FROM public.crm_staff_training_records
          WHERE tenant_id = $1 AND staff_id = $2::uuid
          ORDER BY completed_at DESC NULLS LAST, created_at DESC`,
        [tenant, staff.id],
      );

      const perf = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_month,
           COUNT(*)::int AS total_month,
           COUNT(*) FILTER (WHERE status = 'in_service')::int AS in_service_now
         FROM public.crm_appointments
        WHERE tenant_id = $1 AND assigned_groomer_id = $2::uuid
          AND starts_at >= date_trunc('month', now())
          AND starts_at < date_trunc('month', now()) + interval '1 month'
          AND status NOT IN ('cancelled', 'no_show')`,
        [tenant, staff.id],
      );
      const hours = await client.query(
        `SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(clock_out, now()) - clock_in)) / 3600.0), 0)::numeric AS hours_month
           FROM public.crm_staff_time_clock_entries
          WHERE tenant_id = $1 AND staff_id = $2::uuid
            AND clock_in >= date_trunc('month', now())
            AND clock_in < date_trunc('month', now()) + interval '1 month'`,
        [tenant, staff.id],
      );
      const comm = await client.query(
        `SELECT
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'pending'), 0)::numeric AS pending_total,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'paid'), 0)::numeric AS paid_total
         FROM public.crm_commission_entries
        WHERE tenant_id = $1 AND staff_id = $2::uuid
          AND entry_type = 'earned' AND status <> 'void'
          AND earned_on >= date_trunc('month', CURRENT_DATE)::date
          AND earned_on < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date`,
        [tenant, staff.id],
      );

      return NextResponse.json({
        profile: {
          id: staff.id,
          name: staff.display_name,
          email: staff.email,
          phone: staff.phone,
          bio: staff.bio,
          role: staff.role,
          isGroomer: !!staff.is_groomer,
          hireDate: staff.hire_date,
        },
        documents,
        training: training.rows.map((t: any) => ({
          id: t.id,
          name: t.training_name,
          status: t.status,
          completedAt: t.completed_at,
          expiresAt: t.expires_at,
          certificateUri: t.certificate_uri,
        })),
        performance: {
          completedThisMonth: perf.rows[0]?.completed_month ?? 0,
          appointmentsThisMonth: perf.rows[0]?.total_month ?? 0,
          inServiceNow: perf.rows[0]?.in_service_now ?? 0,
          hoursThisMonth: Math.round(Number(hours.rows[0]?.hours_month || 0) * 10) / 10,
          commissionPending: Number(comm.rows[0]?.pending_total || 0),
          commissionPaid: Number(comm.rows[0]?.paid_total || 0),
        },
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load HR data" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);
  const staffParam = body?.staff_id ? String(body.staff_id) : null;
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  const phone = body?.phone !== undefined ? String(body.phone).slice(0, 40) : undefined;
  const bio = body?.bio !== undefined ? String(body.bio).slice(0, 1000) : undefined;
  if (phone === undefined && bio === undefined) {
    return NextResponse.json({ error: "Nothing to update — phone or bio expected" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });
      const upd = await client.query(
        `UPDATE public.crm_staff
            SET phone = COALESCE($3, phone),
                bio = COALESCE($4, bio),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING phone, bio`,
        [tenant, staff.id, phone ?? null, bio ?? null],
      );
      return NextResponse.json({ ok: true, profile: { phone: upd.rows[0]?.phone ?? null, bio: upd.rows[0]?.bio ?? null } });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update profile" }, { status: 500 });
  }
}
