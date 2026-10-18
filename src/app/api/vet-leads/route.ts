import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import { deliverLeadQuietly } from "@/lib/telemedicine/referral-delivery"

// POST /api/vet-leads — tele-vet intake. Writes a vet_leads row (status "new")
// that partner vets work from; consent is required before anyone is contacted.
// After the write, the lead is delivered to the state's ACTIVE referral
// partners (referral-delivery.ts) — fail-soft: delivery never fails intake.

export const dynamic = "force-dynamic"

const hits = new Map<string, { n: number; t: number }>()
function limited(ip: string): boolean {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || now - h.t > 600_000) {
    hits.set(ip, { n: 1, t: now })
    return false
  }
  return ++h.n > 5
}

const URGENCY = new Set(["EMERGENCY", "URGENT", "ROUTINE", "INFO"])
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(ip)) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const ownerName = s(b.ownerName, 120)
  const ownerEmail = s(b.ownerEmail, 200)
  const ownerPhone = s(b.ownerPhone, 40)
  const symptoms = s(b.symptoms, 2000)
  if (!ownerName || !symptoms || (!ownerEmail && !ownerPhone)) {
    return NextResponse.json({ error: "Name, symptoms and an email or phone are required." }, { status: 400 })
  }
  if (ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }
  if (b.consent !== true) {
    return NextResponse.json({ error: "Please agree to be contacted by a veterinarian." }, { status: 400 })
  }
  const urgency = URGENCY.has(String(b.urgency)) ? String(b.urgency) : "ROUTINE"
  const triageId = s(b.triageSessionId, 36)

  try {
    const r = await pgQueryStrict<{ id: string }>(
      `insert into clinical.vet_leads (owner_name, owner_phone, owner_email, owner_zip, pet_name, pet_species, pet_breed,
         urgency, symptoms_summary, consent_to_contact, consent_at, triage_session_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,now(),$10) returning id`,
      [
        ownerName,
        ownerPhone || null,
        ownerEmail || null,
        s(b.ownerZip, 10) || null,
        s(b.petName, 80) || null,
        s(b.petSpecies, 40) || null,
        s(b.petBreed, 80) || null,
        urgency,
        symptoms,
        /^[0-9a-f-]{36}$/i.test(triageId) ? triageId : null,
      ],
    )
    const leadId = r[0]?.id ?? null
    if (leadId) {
      await withPg(async (client) => {
        await deliverLeadQuietly(client, leadId, { actorType: "system" })
      }).catch(() => null)
    }
    return NextResponse.json({ ok: true, id: leadId })
  } catch (e) {
    console.error("[vet-leads]", e)
    return NextResponse.json({ error: "Could not submit right now. Please call (901) 722-1114." }, { status: 500 })
  }
}
