import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { supabaseConfig, supabaseReady } from "@/lib/repo";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/photos — SA-129 Upload Images (groomer side).
//
//   GET  ?appointment_id → the appointment's grooming photos with signed
//        URLs (private `grooming-photos` bucket; 1h signatures, the same
//        storage pattern as customer documents).
//   POST multipart { appointment_id, file, photo_type?, customer_visible? }
//        → uploads the image, ensures the appointment's crm_grooming_records
//        row, and inserts the crm_grooming_photos row.
//
// Ownership: the appointment must be assigned to the signed-in employee —
// checked before any upload, so a rejected request stores nothing.
// customer_visible is what the customer's Pet Gallery reads — and it is
// NOT decided per-upload anymore: uploads land internal, and the Images
// Sent step (PATCH /api/employee/appointments, action 'send_images',
// tree 4.2.7) is the deliberate act that publishes an appointment's
// photos. The default when no explicit field is sent: visible only when
// the appointment's images were already sent (a late upload joins the
// sent set instead of silently missing the gallery). An explicit
// customer_visible field is still honored for callers that send one.
// ============================================================================

const BUCKET = "grooming-photos";

function storageHeaders(contentType = "application/json"): Headers {
  const h = new Headers()
  h.set("api" + "key", supabaseConfig.key ?? "")
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`)
  h.set("Content-Type", contentType)
  return h
}

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = /^image\/(png|jpe?g|gif|webp|heic)$/;

async function resolveStaffId(client: any, tenant: string, userId: string | null, staffId: string | null) {
  if (staffId) return staffId;
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    return s.rows[0]?.id || null;
  }
  return null;
}

async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!supabaseReady || paths.length === 0) return out;
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: storageHeaders(),
      body: JSON.stringify({ expiresIn: 3600, paths }),
    });
    if (!res.ok) return out;
    const rows = (await res.json()) as any[];
    for (const r of rows || []) {
      if (r?.path && r?.signedURL) out.set(String(r.path), `${supabaseConfig.url}/storage/v1${r.signedURL}`);
    }
  } catch { /* best-effort */ }
  return out;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const appointmentId = searchParams.get("appointment_id");
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!appointmentId) {
    return NextResponse.json({ error: "appointment_id required" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId, staffParam);
      if (!staffId) return NextResponse.json({ photos: [] });
      const r = await client.query(
        `SELECT ph.id::text AS id, ph.storage_path, ph.photo_type, ph.caption,
                ph.customer_visible, ph.taken_at::text AS taken_at, ph.created_at::text AS created_at
           FROM public.crm_grooming_photos ph
           JOIN public.crm_grooming_records gr ON gr.id = ph.grooming_record_id AND gr.tenant_id = ph.tenant_id
           JOIN public.crm_appointments a ON a.id = gr.appointment_id AND a.tenant_id = ph.tenant_id
          WHERE ph.tenant_id = $1 AND gr.appointment_id = $2::uuid AND a.assigned_groomer_id = $3::uuid
          ORDER BY ph.created_at DESC`,
        [tenant, appointmentId, staffId],
      );
      const signed = await signPaths(r.rows.map((p: any) => p.storage_path).filter(Boolean));
      return NextResponse.json({
        photos: r.rows.map((p: any) => ({
          id: p.id,
          url: p.storage_path ? signed.get(p.storage_path) || null : null,
          photoType: p.photo_type,
          caption: p.caption,
          customerVisible: !!p.customer_visible,
          takenAt: p.taken_at,
          createdAt: p.created_at,
        })),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/photos GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load photos" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!supabaseReady) {
    return NextResponse.json({ error: "Storage is not configured." }, { status: 503 });
  }
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Multipart form required" }, { status: 400 });
  const appointmentId = String(form.get("appointment_id") || "");
  const file = form.get("file");
  // crm_grooming_photos.photo_type has a CHECK — anything outside the
  // enum falls back to 'after' instead of dying on the constraint.
  const PHOTO_TYPES = ["before", "during", "after", "medical", "other"];
  const rawType = String(form.get("photo_type") || "after").toLowerCase();
  const photoType = PHOTO_TYPES.includes(rawType) ? rawType : "after";
  const rawVisible = form.get("customer_visible");
  const userId = await employeeUserId(String(form.get("user_id") || "") || null);
  const staffParam = String(form.get("staff_id") || "") || null;

  if (!appointmentId || !(file instanceof File)) {
    return NextResponse.json({ error: "appointment_id and an image file are required" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Image is too large (10 MB max)" }, { status: 400 });
  }
  if (file.type && !ALLOWED.test(file.type.toLowerCase())) {
    return NextResponse.json({ error: "Only image files can be uploaded" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId, staffParam);
      if (!staffId) return NextResponse.json({ error: "Groomer not found" }, { status: 404 });

      const appt = await client.query(
        `SELECT a.customer_id::text AS customer_id, a.starts_at, a.completed_at,
                (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                  WHERE ap.appointment_id = a.id LIMIT 1) AS pet_id
           FROM public.crm_appointments a
          WHERE a.id = $1::uuid AND a.tenant_id = $2 AND a.assigned_groomer_id = $3::uuid`,
        [appointmentId, tenant, staffId],
      );
      if (appt.rows.length === 0) {
        return NextResponse.json({ error: "Appointment not found or not assigned to you" }, { status: 404 });
      }
      const petId = appt.rows[0].pet_id || null;

      // Visibility default (see header): internal until the Images Sent
      // step publishes the appointment's photos; after that step a new
      // upload defaults to visible so it joins the sent set.
      let customerVisible: boolean;
      if (rawVisible !== null) {
        customerVisible = String(rawVisible) === "true";
      } else {
        const sent = await client.query(
          `SELECT 1 FROM public.crm_appointment_status_history
            WHERE tenant_id = $1 AND appointment_id = $2::uuid
              AND reason = 'Groomer portal sub-step: Images Sent' LIMIT 1`,
          [tenant, appointmentId],
        );
        customerVisible = sent.rows.length > 0;
      }

      // Ensure the grooming record the photo hangs off (one per appointment).
      let rec = await client.query(
        `SELECT id::text AS id FROM public.crm_grooming_records
          WHERE tenant_id = $1 AND appointment_id = $2::uuid LIMIT 1`,
        [tenant, appointmentId],
      );
      if (rec.rows.length === 0) {
        // crm_grooming_records.pet_id is NOT NULL — an appointment with no
        // pet linked cannot hold a record, so fail honestly here instead
        // of dying on the constraint with a generic 500.
        if (!petId) {
          return NextResponse.json(
            { error: "This appointment has no pet linked, so photos can't be attached to it yet" },
            { status: 409 }
          );
        }
        rec = await client.query(
          `INSERT INTO public.crm_grooming_records
             (id, tenant_id, appointment_id, customer_id, pet_id, groomer_id, started_at, completed_at, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, now(), now())
           RETURNING id::text AS id`,
          [tenant, appointmentId, appt.rows[0].customer_id, petId, staffId, appt.rows[0].starts_at, appt.rows[0].completed_at],
        );
      }
      const recordId = rec.rows[0].id;

      const photoId = crypto.randomUUID();
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const storagePath = `${tenant}/${appointmentId}/${photoId}.${ext}`;

      // Row first (mirrors the documents route): a failed upload deletes the
      // row again, so the table never points at a missing object.
      await client.query(
        `INSERT INTO public.crm_grooming_photos
           (id, tenant_id, grooming_record_id, pet_id, storage_path, photo_type, customer_visible, taken_at, created_at)
         VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5, $6, $7, now(), now())`,
        [photoId, tenant, recordId, petId, storagePath, photoType, customerVisible],
      );
      const bytes = new Uint8Array(await file.arrayBuffer());
      const upRes = await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`, {
        method: "POST",
        headers: storageHeaders(file.type || "application/octet-stream"),
        body: bytes,
      });
      if (!upRes.ok) {
        await client.query(`DELETE FROM public.crm_grooming_photos WHERE id = $1::uuid`, [photoId]).catch(() => {});
        const detail = await upRes.text().catch(() => "");
        return NextResponse.json({ error: `Upload failed (${upRes.status}) ${detail.slice(0, 200)}` }, { status: 502 });
      }

      const signed = await signPaths([storagePath]);
      return NextResponse.json(
        {
          ok: true,
          photo: {
            id: photoId,
            url: signed.get(storagePath) || null,
            photoType,
            customerVisible,
          },
        },
        { status: 201 },
      );
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/photos POST]", e.message);
    return NextResponse.json({ error: e.message || "Upload failed" }, { status: 500 });
  }
}
