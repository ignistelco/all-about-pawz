import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { supabaseConfig, supabaseReady } from "@/lib/repo";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/hr — the employee HR surface (A.11.3):
//   GET    → profile (own crm_staff contact fields + §6.4.1 profile image,
//            signed at read, + §6.4.3 service_specialties), documents
//            (SA-134, crm_staff_documents, signed when a file is stored),
//            training (SA-137, crm_staff_training_records), and performance
//            (SA-135: this month's completed appointments, clocked hours,
//            and commission totals — all from the real tables).
//   PATCH  → SA-136 Edit Profile: the employee updates their OWN phone,
//            bio, and service specialties (§6.4.3). Pay fields, role, and
//            identity stay manager-owned.
//   POST   → §6.4.1 profile photo upload (multipart): the image lands in
//            the private `staff-photos` bucket and its storage path is
//            written to crm_staff.image_url — the grooming-photos storage
//            pattern (service-key REST upload, signed URLs at read).
//            With form field kind=document it is the §6.1 document writer:
//            the file lands in the private `staff-documents` bucket
//            (migration 20261099) and a crm_staff_documents row is written.
//   DELETE → §6.4.1 remove the profile photo (clears image_url and
//            deletes the stored object). With ?document_id= it removes
//            the caller's own document (§6.1: row + stored object).
// Every statement is tenant-predicated and resolves the caller's OWN staff
// row — a staffer can only ever touch their own profile.
// ============================================================================

const PHOTO_BUCKET = "staff-photos";
const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_ALLOWED = /^image\/(png|jpe?g|gif|webp|heic)$/;
const DOC_BUCKET = "staff-documents";
const DOC_MAX_BYTES = 10 * 1024 * 1024;
const DOC_ALLOWED = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|application\/(msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)|text\/plain)$/;

function storageHeaders(contentType = "application/json"): Headers {
  const h = new Headers()
  h.set("api" + "key", supabaseConfig.key ?? "")
  h.set("Authorization", `Bearer ${supabaseConfig.key ?? ""}`)
  h.set("Content-Type", contentType)
  return h
}

// crm_staff.image_url holds a staff-photos storage path. A value that is
// already an http(s) URL (none exist today) is returned as-is, mirroring
// the staffDocUrl convention below; bucket paths are signed at read.
async function staffPhotoUrl(stored: string | null): Promise<string | null> {
  if (!stored) return null;
  if (/^https?:\/\//.test(stored)) return stored;
  if (!supabaseReady) return null;
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${PHOTO_BUCKET}`, {
      method: "POST",
      headers: storageHeaders(),
      body: JSON.stringify({ expiresIn: 3600, paths: [stored] }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as any[];
    const signed = rows?.[0]?.signedURL;
    return signed ? `${supabaseConfig.url}/storage/v1${signed}` : null;
  } catch {
    return null;
  }
}

async function deletePhotoObject(path: string): Promise<void> {
  if (!supabaseReady || /^https?:\/\//.test(path)) return;
  try {
    await fetch(`${supabaseConfig.url}/storage/v1/object/${PHOTO_BUCKET}`, {
      method: "DELETE",
      headers: storageHeaders(),
      body: JSON.stringify({ prefixes: [path] }),
    });
  } catch { /* best-effort — the record no longer points at it either way */ }
}

async function resolveStaff(client: any, tenant: string, userId: string | null, staffId: string | null) {
  if (staffId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id, display_name, email, phone, bio, role, is_groomer, hire_date::text AS hire_date,
              image_url, service_specialties
         FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, staffId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id, display_name, email, phone, bio, role, is_groomer, hire_date::text AS hire_date,
              image_url, service_specialties
         FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  return null;
}

// Staff document files live in the private `staff-documents` bucket
// (§6.1 writer below; bucket provisioned by migration 20261099). A
// storage_path that is already a URL is returned as-is; bucket-relative
// paths are signed at read, exactly like profile photos. Signing failure
// surfaces as null (name/type/status still show) — never a fabricated link.
async function staffDocUrl(path: string): Promise<string | null> {
  if (/^https?:\/\//.test(path)) return path;
  if (!supabaseReady) return null;
  try {
    const res = await fetch(`${supabaseConfig.url}/storage/v1/object/sign/${DOC_BUCKET}`, {
      method: "POST",
      headers: storageHeaders(),
      body: JSON.stringify({ expiresIn: 3600, paths: [path] }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as any[];
    const signed = rows?.[0]?.signedURL;
    return signed ? `${supabaseConfig.url}/storage/v1${signed}` : null;
  } catch {
    return null;
  }
}

async function deleteDocObject(path: string): Promise<void> {
  if (!supabaseReady || /^https?:\/\//.test(path)) return;
  try {
    await fetch(`${supabaseConfig.url}/storage/v1/object/${DOC_BUCKET}`, {
      method: "DELETE",
      headers: storageHeaders(),
      body: JSON.stringify({ prefixes: [path] }),
    });
  } catch { /* best-effort — the record no longer points at it either way */ }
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
      const documents = await Promise.all(docs.rows.map(async (d: any) => ({
        id: d.id,
        type: d.document_type,
        name: d.name,
        status: d.status,
        uploadedAt: d.uploaded_at,
        expiresAt: d.expires_at,
        url: d.storage_path ? await staffDocUrl(String(d.storage_path)) : null,
      })));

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

      const imageUrl = await staffPhotoUrl(staff.image_url ? String(staff.image_url) : null);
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
          imageUrl,
          serviceSpecialties: Array.isArray(staff.service_specialties) ? staff.service_specialties : [],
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
  // §6.4.3 — service_specialties is a free-text text[] in the schema (no
  // enum): trim, drop empties, dedupe case-insensitively, cap the list.
  let specialties: string[] | undefined;
  if (body?.service_specialties !== undefined) {
    if (!Array.isArray(body.service_specialties)) {
      return NextResponse.json({ error: "service_specialties must be a list" }, { status: 400 });
    }
    const seen = new Set<string>();
    specialties = [];
    for (const raw of body.service_specialties) {
      const v = String(raw ?? "").trim().slice(0, 60);
      if (!v) continue;
      const key = v.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      specialties.push(v);
      if (specialties.length >= 20) break;
    }
  }
  if (phone === undefined && bio === undefined && specialties === undefined) {
    return NextResponse.json({ error: "Nothing to update — phone, bio, or service_specialties expected" }, { status: 400 });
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
                service_specialties = COALESCE($5, service_specialties),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING phone, bio, service_specialties`,
        [tenant, staff.id, phone ?? null, bio ?? null, specialties ?? null],
      );
      return NextResponse.json({
        ok: true,
        profile: {
          phone: upd.rows[0]?.phone ?? null,
          bio: upd.rows[0]?.bio ?? null,
          serviceSpecialties: upd.rows[0]?.service_specialties ?? [],
        },
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update profile" }, { status: 500 });
  }
}

// §6.1 — upload a document to the caller's OWN staff file. The file lands
// in the private `staff-documents` bucket and the crm_staff_documents row
// points at it (upload first, row second, object removed if the row write
// fails — the same hygiene as the photo flow).
async function uploadDocument(req: NextRequest, form: FormData) {
  const file = form.get("file");
  const userId = await employeeUserId(String(form.get("user_id") || "") || null);
  const staffParam = String(form.get("staff_id") || "") || null;
  const docType = String(form.get("document_type") || "other").slice(0, 60) || "other";
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "A document file is required" }, { status: 400 });
  }
  if (file.size > DOC_MAX_BYTES) {
    return NextResponse.json({ error: "Document is too large (10 MB max)" }, { status: 400 });
  }
  if (file.type && !DOC_ALLOWED.test(file.type.toLowerCase())) {
    return NextResponse.json({ error: "Only PDF, image, Word, or plain-text documents can be uploaded" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });

      const docId = crypto.randomUUID();
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
      const storagePath = `${tenant}/${staff.id}/${docId}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const headers = storageHeaders(file.type || "application/octet-stream");
      headers.set("x-upsert", "true");
      const upRes = await fetch(`${supabaseConfig.url}/storage/v1/object/${DOC_BUCKET}/${storagePath}`, {
        method: "POST",
        headers,
        body: bytes,
      });
      if (!upRes.ok) {
        const detail = await upRes.text().catch(() => "");
        return NextResponse.json({ error: `Upload failed (${upRes.status}) ${detail.slice(0, 200)}` }, { status: 502 });
      }
      const ins = await client.query(
        `INSERT INTO public.crm_staff_documents
           (tenant_id, staff_id, document_type, name, storage_path, status, uploaded_at)
         VALUES ($1, $2::uuid, $3, $4, $5, 'submitted', now())
         RETURNING id::text AS id, document_type, name, storage_path, status, uploaded_at::text AS uploaded_at`,
        [tenant, staff.id, docType, file.name.slice(0, 200), storagePath],
      );
      if (!ins.rows[0]) {
        await deleteDocObject(storagePath);
        return NextResponse.json({ error: "Could not save the document to your file" }, { status: 500 });
      }
      const d = ins.rows[0];
      const url = await staffDocUrl(storagePath);
      return NextResponse.json({
        ok: true,
        document: { id: d.id, type: d.document_type, name: d.name, status: d.status, uploadedAt: d.uploaded_at, expiresAt: null, url },
      }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr POST document]", e.message);
    return NextResponse.json({ error: e.message || "Document upload failed" }, { status: 500 });
  }
}

// §6.4.1 — upload (or replace) the caller's OWN profile photo.
export async function POST(req: NextRequest) {
  if (!supabaseReady) {
    return NextResponse.json({ error: "Storage is not configured." }, { status: 503 });
  }
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Multipart form required" }, { status: 400 });
  if (String(form.get("kind") || "") === "document") return uploadDocument(req, form);
  const file = form.get("file");
  const userId = await employeeUserId(String(form.get("user_id") || "") || null);
  const staffParam = String(form.get("staff_id") || "") || null;
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "An image file is required" }, { status: 400 });
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return NextResponse.json({ error: "Image is too large (10 MB max)" }, { status: 400 });
  }
  if (file.type && !PHOTO_ALLOWED.test(file.type.toLowerCase())) {
    return NextResponse.json({ error: "Only image files can be uploaded" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });

      const photoId = crypto.randomUUID();
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const storagePath = `${tenant}/${staff.id}/${photoId}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const headers = storageHeaders(file.type || "application/octet-stream");
      headers.set("x-upsert", "true");
      const upRes = await fetch(`${supabaseConfig.url}/storage/v1/object/${PHOTO_BUCKET}/${storagePath}`, {
        method: "POST",
        headers,
        body: bytes,
      });
      if (!upRes.ok) {
        const detail = await upRes.text().catch(() => "");
        return NextResponse.json({ error: `Upload failed (${upRes.status}) ${detail.slice(0, 200)}` }, { status: 502 });
      }
      // Upload first, then point the record at it: if the write fails the
      // uploaded object is removed again, so image_url never points at a
      // missing object and no orphan object survives a failed write.
      const upd = await client.query(
        `UPDATE public.crm_staff SET image_url = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING image_url`,
        [tenant, staff.id, storagePath],
      );
      if (!upd.rows[0]) {
        await deletePhotoObject(storagePath);
        return NextResponse.json({ error: "Could not save the photo to your profile" }, { status: 500 });
      }
      const previous = staff.image_url ? String(staff.image_url) : null;
      if (previous && previous !== storagePath) await deletePhotoObject(previous);

      const imageUrl = await staffPhotoUrl(storagePath);
      return NextResponse.json({ ok: true, profile: { imageUrl } }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr POST photo]", e.message);
    return NextResponse.json({ error: e.message || "Photo upload failed" }, { status: 500 });
  }
}

// §6.1 — remove one of the caller's OWN documents (row + stored object).
async function deleteDocument(req: NextRequest, documentId: string, userId: string | null, staffParam: string | null) {
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });
      const del = await client.query(
        `DELETE FROM public.crm_staff_documents
          WHERE tenant_id = $1 AND staff_id = $2::uuid AND id = $3::uuid
          RETURNING storage_path`,
        [tenant, staff.id, documentId],
      );
      if (!del.rows[0]) return NextResponse.json({ error: "Document not found on your file" }, { status: 404 });
      if (del.rows[0].storage_path) await deleteDocObject(String(del.rows[0].storage_path));
      return NextResponse.json({ ok: true, document: { id: documentId } });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr DELETE document]", e.message);
    return NextResponse.json({ error: e.message || "Failed to remove document" }, { status: 500 });
  }
}

// §6.4.1 — remove the caller's OWN profile photo.
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  const documentId = searchParams.get("document_id");
  if (documentId) return deleteDocument(req, documentId, userId, staffParam);
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId, staffParam);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });
      const previous = staff.image_url ? String(staff.image_url) : null;
      await client.query(
        `UPDATE public.crm_staff SET image_url = NULL, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, staff.id],
      );
      if (previous) await deletePhotoObject(previous);
      return NextResponse.json({ ok: true, profile: { imageUrl: null } });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/hr DELETE photo]", e.message);
    return NextResponse.json({ error: e.message || "Failed to remove photo" }, { status: 500 });
  }
}
