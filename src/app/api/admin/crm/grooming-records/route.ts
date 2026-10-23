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

// ============================================================================
// GET /api/admin/crm/grooming-records — the grooming record archive.
//
// A completed appointment IS the grooming record (the same source the
// dashboard widgets read): pet, breed, groomer, services, amount and
// payment state all live on the appointment graph (crm_appointments +
// crm_appointment_pets + crm_appointment_services). The clinical detail
// (coat/skin, behavior, service summary, photos) lives on the optional
// crm_grooming_records row for that appointment — created by the employee
// photos flow or the [id] PATCH find-or-create — and is LEFT JOINed in.
//
// (This route previously read ONLY crm_grooming_records, which holds no
// rows until a photo/note flow creates one, so the archive was empty
// forever despite completed appointments existing.)
// ============================================================================
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("customers", "read"); if (gate) return gate;
  const { searchParams } = new URL(req.url);
  const customerId = searchParams.get("customerId") || "";
  const limit = Math.min(parseInt(searchParams.get("limit") || "200") || 200, 500);
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const where = ["a.tenant_id = $1", "a.status = 'completed'"]; const params: any[] = [tenant]; let pi = 2;
    if (customerId) { where.push(`a.customer_id = $${pi}::uuid`); params.push(customerId); pi++; }
    const r = await client.query(
      `SELECT a.id::text AS id, a.starts_at, a.started_at AS appt_started_at, a.completed_at AS appt_completed_at,
              a.total, a.amount_paid, a.outstanding_amount, a.internal_notes,
              g.id::text AS gr_id, g.notes AS gr_notes, g.services_summary,
              g.coat_condition, g.skin_condition, g.pet_behavior_notes, g.customer_visible_notes,
              g.duration_minutes, g.recommend_next_visit, g.recommended_next_visit_date,
              g.started_at AS gr_started_at, g.completed_at AS gr_completed_at,
              (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id) AS pet_names,
              (SELECT p.breed FROM public.crm_appointment_pets ap
                 JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                WHERE ap.appointment_id = a.id ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_breed,
              (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                WHERE ap.appointment_id = a.id ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_id,
              (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                 JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                WHERE aps.appointment_id = a.id) AS service_names,
              (SELECT COALESCE(NULLIF(s.display_name, ''), NULLIF(trim(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')), ''))
                 FROM public.crm_staff s
                WHERE s.id = COALESCE(g.groomer_id, a.assigned_groomer_id) AND s.tenant_id = a.tenant_id) AS groomer_name,
              c.first_name AS customer_first_name, c.last_name AS customer_last_name,
              ns.name AS next_service_name
         FROM public.crm_appointments a
         LEFT JOIN public.crm_grooming_records g ON g.appointment_id = a.id AND g.tenant_id = a.tenant_id
         LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
         LEFT JOIN public.crm_services ns ON ns.id = g.recommended_next_service_id
        WHERE ${where.join(" AND ")}
        ORDER BY a.starts_at DESC
        LIMIT $${pi}`,
      [...params, limit],
    );

    // Real photos for these records (crm_grooming_photos hang off the
    // clinical crm_grooming_records row when one exists), signed.
    const recordIds = r.rows.map((row: any) => row.gr_id).filter(Boolean).map(String);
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
      const photos = row.gr_id ? photosByRecord.get(String(row.gr_id)) || [] : [];
      const completedAt = row.gr_completed_at || row.appt_completed_at || row.starts_at;
      // Duration (audit §1.3.4h): the clinical row's recorded minutes
      // when present; otherwise derived from the real started/completed
      // stamps — the clinical row's own stamps first, then the
      // appointment's (started_at is stamped at in_service). Only a
      // positive span is a duration; anything else stays "—".
      let durationMinutes: number | null = row.duration_minutes ?? null;
      if (durationMinutes == null) {
        const start = row.gr_started_at || row.appt_started_at || row.starts_at;
        const end = row.gr_completed_at || row.appt_completed_at;
        if (start && end) {
          const mins = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
          durationMinutes = mins > 0 ? mins : null;
        }
      }
      const outstanding = num(row.outstanding_amount ?? 0);
      const paid = num(row.amount_paid ?? 0);
      return {
        id: String(row.id),
        petId: row.pet_id ? String(row.pet_id) : null,
        petName: row.pet_names ?? "—",
        breed: row.pet_breed ?? "—",
        date: row.starts_at ? new Date(row.starts_at).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}) : "—",
        completedAt: completedAt ? new Date(completedAt).toISOString() : null,
        serviceName: row.service_names ?? "Grooming",
        servicesSummary: row.services_summary || "",
        groomer: row.groomer_name ?? "Unassigned",
        amount: num(row.total ?? 0),
        status: outstanding > 0 ? "Pending" : paid > 0 ? "Paid" : "Pending",
        cutDetails: row.services_summary || row.gr_notes || row.service_names || "",
        notes: row.gr_notes || row.internal_notes || "",
        durationMinutes,
        duration: durationLabel(durationMinutes),
        coatCondition: row.coat_condition || null,
        skinCondition: row.skin_condition || null,
        behaviorNotes: row.pet_behavior_notes || null,
        customerVisibleNotes: row.customer_visible_notes || null,
        recommendNextVisit: !!row.recommend_next_visit,
        recommendedNextVisitDate: row.recommended_next_visit_date ? String(row.recommended_next_visit_date).slice(0, 10) : null,
        recommendedNextService: row.next_service_name ?? null,
        photos,
        photosCount: photos.length,
        customerName: [row.customer_first_name,row.customer_last_name].filter(Boolean).join(" ").trim()||"—",
      };
    }), total: r.rows.length });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
