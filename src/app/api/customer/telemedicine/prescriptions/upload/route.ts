import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { MASTER_TENANT, ownedCrmPet } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  captureVetOfRecord,
  requestPrescriptionAuthorization,
  type UploadedPrescription,
} from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/telemedicine/prescriptions/upload — a customer
// uploads a prescription written by THEIR OWN vet (Sunny, 2026-10-28).
//
// One submission runs the whole logic:
//   1. the file lands in the private customer-documents bucket and the
//      prescription takes its place in the customer's inbox
//      (clinical.uploaded_prescriptions);
//   2. the vet named on it is notated — captureVetOfRecord find-or-creates
//      the external-vet registry row, matches them against the platform
//      roster, stamps the pet, and starts the warm welcome when the vet
//      is new and not on the platform;
//   3. the authorization request fires to that vet — an in-platform
//      notification when they are a platform vet, a tokenized email/SMS
//      when they are not.
//
// Form fields: file, petId, medicationName, vetName, and optionally
// vetClinic, vetEmail, vetPhone, notes. Vet fields left blank fall back
// to the pet's vet of record already on file.
// ============================================================================

const BUCKET = "customer-documents"
const MAX_BYTES = 15 * 1024 * 1024

function s(form: FormData, key: string): string {
  const v = form.get(key)
  return typeof v === "string" ? v.trim() : ""
}

export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity?.crmCustomerId || !user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!supabaseReady) {
    return NextResponse.json({ error: "Uploads aren’t available right now." }, { status: 503 })
  }
  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  const petId = form ? s(form, "petId") : ""
  const medicationName = form ? s(form, "medicationName") : ""
  if (!form || !(file instanceof File) || !petId || !medicationName) {
    return NextResponse.json(
      { error: "A prescription file, your pet, and the medication name are required." },
      { status: 400 },
    )
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is too large." }, { status: 413 })
  }

  const result = await withPg(async (client) => {
    const pet = await ownedCrmPet(client, identity, petId)
    if (!pet) return { kind: "no_pet" as const }

    // Vet details: the form wins; the pet's record fills the gaps.
    const onFile = await client.query(
      `SELECT veterinarian_name, veterinarian_phone, veterinarian_email
         FROM public.crm_pets WHERE id = $1`,
      [petId],
    )
    const vetName = s(form, "vetName") || onFile.rows[0]?.veterinarian_name || ""
    const vetPhone = s(form, "vetPhone") || onFile.rows[0]?.veterinarian_phone || ""
    const vetEmail = s(form, "vetEmail") || onFile.rows[0]?.veterinarian_email || ""
    if (!vetName) return { kind: "no_vet" as const }

    // Store the file (private bucket; the path is the only reference).
    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 120) || "prescription"
    const storagePath = `${MASTER_TENANT()}/rx-uploads/${identity.crmCustomerId}/${randomUUID()}-${safeName}`
    const bytes = Buffer.from(await file.arrayBuffer())
    const up = await fetch(`${supabaseConfig.url}/storage/v1/object/${BUCKET}/${storagePath}`, {
      method: "POST",
      headers: {
        apikey: supabaseConfig.key ?? "",
        Authorization: `Bearer ${supabaseConfig.key ?? ""}`,
        "Content-Type": file.type || "application/octet-stream",
      },
      body: bytes,
    }).catch(() => null)
    if (!up?.ok) return { kind: "storage_failed" as const }

    const customerName =
      (user as any)?.name || (user.email ? user.email.split("@")[0] : null) || "Your client"

    const capture = await captureVetOfRecord(client, {
      petId,
      customerName,
      petName: pet.name,
      vetName,
      clinicName: s(form, "vetClinic") || null,
      email: vetEmail || null,
      phone: vetPhone || null,
      source: "prescription_upload",
    })

    const ins = await client.query(
      `INSERT INTO clinical.uploaded_prescriptions
         (tenant_id, client_id, pet_id, pet_name, medication_name, notes,
          storage_bucket, storage_path, external_vet_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        MASTER_TENANT(),
        identity.crmCustomerId,
        petId,
        pet.name,
        medicationName,
        s(form, "notes") || null,
        BUCKET,
        storagePath,
        capture.vet.id,
      ],
    )
    const rxRow = ins.rows[0]
    const rx: UploadedPrescription = {
      id: String(rxRow.id),
      clientId: String(rxRow.client_id),
      petId: rxRow.pet_id ?? null,
      petName: rxRow.pet_name ?? null,
      medicationName: String(rxRow.medication_name),
      notes: rxRow.notes ?? null,
      storagePath: rxRow.storage_path ?? null,
      externalVetId: rxRow.external_vet_id ?? null,
      authorizationStatus: String(rxRow.authorization_status),
      pharmacyStatus: String(rxRow.pharmacy_status),
      pharmacyPartnerId: rxRow.pharmacy_partner_id ?? null,
      pharmacyPartnerName: rxRow.pharmacy_partner_name ?? null,
      createdAt: rxRow.created_at ? new Date(rxRow.created_at).toISOString() : "",
    }
    const authorization = await requestPrescriptionAuthorization(client, { uploadedRx: rx, customerName })
    return { kind: "ok" as const, rx, authorization, vetMatched: Boolean(capture.vet.matchedVeterinarianId), welcomed: capture.welcomed }
  })

  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (result.kind === "no_pet") return NextResponse.json({ error: "That pet isn’t on your account." }, { status: 404 })
  if (result.kind === "no_vet") {
    return NextResponse.json(
      { error: "Tell us which vet wrote this prescription — the authorization goes to them." },
      { status: 400 },
    )
  }
  if (result.kind === "storage_failed") {
    return NextResponse.json({ error: "The file couldn’t be stored. Please try again." }, { status: 502 })
  }
  const finalStatus =
    result.authorization.status === "sent" || result.authorization.status === "viewed"
      ? "pending"
      : result.authorization.status === "no_contact"
        ? "needs_vet_contact"
        : result.rx.authorizationStatus
  return NextResponse.json({
    prescription: { ...result.rx, authorizationStatus: finalStatus },
    authorization: result.authorization,
    vetOnPlatform: result.vetMatched,
  })
}
