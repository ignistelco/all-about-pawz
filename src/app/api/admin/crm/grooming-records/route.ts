import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

function num(v: any): number { return Math.round((parseFloat(String(v ?? "0")) || 0) * 100) / 100; }

// Grooming photos live in the private `grooming-photos` bucket
// (crm_grooming_photos.storage_path); reads resolve to 1h signed URLs,
// the same pattern as /api/employee/photos.
const PHOTO_BUCKET = "grooming-photos";

async function signPhotoPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!supabaseReady || paths.length === 0) return out;
  try {
    const h = new Headers();
    h.set("api" + "key", supabaseConfig.key ?? "");
    h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`);
    h.set("Content-Type", "application/json");
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${PHOTO_BUCKET}`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ expiresIn: 3600, paths }),
    });
    if (!res.ok) return out;
    const rows = (await res.json()) as any[];
    for (const r of rows || []) {
      if (r?.path && r?.signedURL) out.set(String(r.path), `${supabaseConfig.url}/storage/v1${r.signedURL}`);
    }
  } catch { /* signing is best-effort; photos without a URL are omitted */ }
  return out;
}

function durationLabel(mins: any): string {
  const m = Number(mins);
  if (!Number.isFinite(m) || m <= 0) return "—";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest > 0 ? `${h}h ${rest}m` : `${h} hr${h === 1 ? "" : "s"}`;
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("customers", "read"); if (gate) return gate;
  const { searchParams } = new URL(req.url);
  const customerId = searchParams.get("customerId") || "";
  const limit = Math.min(parseInt(searchParams.get("limit") || "200") || 200, 500);
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const where = ["g.tenant_id = $1"]; const params: any[] = [tenant]; let pi = 2;
    if (customerId) { where.push(`g.customer_id = $${pi}::uuid`); params.push(customerId); pi++; }
    const r = await client.query(
      `SELECT g.*, p.name AS pet_name, p.breed AS pet_breed, p.species AS pet_species, c.first_name AS customer_first_name, c.last_name AS customer_last_name, s.display_name AS groomer_name, sv.name AS service_name, a.total AS appointment_total, a.payment_method_confirmed AS appointment_payment_status
       FROM public.crm_grooming_records g
       LEFT JOIN public.crm_pets p ON p.id = g.pet_id AND p.tenant_id = g.tenant_id
       LEFT JOIN public.crm_customers c ON c.id = g.customer_id AND c.tenant_id = g.tenant_id
       LEFT JOIN public.crm_staff s ON s.id = g.groomer_id AND s.tenant_id = g.tenant_id
       LEFT JOIN public.crm_services sv ON sv.id = g.recommended_next_service_id
       LEFT JOIN public.crm_appointments a ON a.id = g.appointment_id AND a.tenant_id = g.tenant_id
       WHERE ${where.join(" AND ")} ORDER BY g.completed_at DESC NULLS LAST LIMIT $${pi}`,
      [...params, limit],
    );

    // Real photos for these records (crm_grooming_photos), signed.
    const recordIds = r.rows.map((row: any) => String(row.id));
    const photosByRecord = new Map<string, any[]>();
    if (recordIds.length > 0) {
      try {
        const ph = await client.query(
          `SELECT id::text AS id, grooming_record_id::text AS record_id, storage_path,
                  public_url, photo_type, caption, taken_at
             FROM public.crm_grooming_photos
            WHERE tenant_id = $1 AND grooming_record_id::text = ANY($2::text[])
            ORDER BY created_at ASC`,
          [tenant, recordIds],
        );
        const signed = await signPhotoPaths(ph.rows.map((p: any) => p.storage_path).filter((p: any) => p && !/^https?:\/\//.test(p)));
        for (const p of ph.rows as any[]) {
          const url = p.public_url || (p.storage_path ? (/^https?:\/\//.test(p.storage_path) ? p.storage_path : signed.get(p.storage_path) ?? null) : null);
          if (!url) continue;
          const arr = photosByRecord.get(p.record_id) || [];
          arr.push({
            id: String(p.id),
            url,
            photoType: p.photo_type || "other",
            caption: p.caption || null,
            takenAt: p.taken_at ? new Date(p.taken_at).toISOString() : null,
          });
          photosByRecord.set(p.record_id, arr);
        }
      } catch { /* photos are additive — records still return without them */ }
    }

    return NextResponse.json({ records: r.rows.map((row: any) => {
      const photos = photosByRecord.get(String(row.id)) || [];
      return {
        id: String(row.id),
        petId: row.pet_id ? String(row.pet_id) : null,
        petName: row.pet_name ?? "—",
        breed: row.pet_breed ?? "—",
        date: row.completed_at ? new Date(row.completed_at).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}) : "—",
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
        serviceName: row.service_name ?? "Grooming",
        servicesSummary: row.services_summary || "",
        groomer: row.groomer_name ?? "—",
        amount: num(row.appointment_total ?? 0),
        status: String(row.appointment_payment_status||"").toLowerCase()==="paid"?"Paid":"Pending",
        cutDetails: row.services_summary || row.notes || "",
        notes: row.notes || "",
        durationMinutes: row.duration_minutes ?? null,
        duration: durationLabel(row.duration_minutes),
        coatCondition: row.coat_condition || null,
        skinCondition: row.skin_condition || null,
        behaviorNotes: row.pet_behavior_notes || null,
        customerVisibleNotes: row.customer_visible_notes || null,
        recommendNextVisit: !!row.recommend_next_visit,
        recommendedNextVisitDate: row.recommended_next_visit_date ? String(row.recommended_next_visit_date).slice(0, 10) : null,
        recommendedNextService: row.service_name ?? null,
        photos,
        photosCount: photos.length,
        customerName: [row.customer_first_name,row.customer_last_name].filter(Boolean).join(" ").trim()||"—",
      };
    }), total: r.rows.length });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
