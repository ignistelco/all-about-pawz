import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import { deliverLeadQuietly } from "@/lib/telemedicine/referral-delivery"

// POST /api/book/vet-intake — the public /book/vet/book stepper's submit
// (the booking intake the stepper's Review step collects). One write, the
// same store every public vet door writes: clinical.vet_leads, consent a
// hard gate recorded as data, then delivery to the state's ACTIVE
// referral partners (referral-delivery.ts) — fail-soft, delivery never
// fails the intake.
//
// The VCPR gate fires HERE, server-side, off clinical.state_vcpr_rules —
// the same table the §19 consult POST enforces (api/customer/telemedicine
// /consults) and never hard-coded. When the requested service is
// telemedicine and the patient's state bars establishing a VCPR virtually
// (or has no rule on file), the request routes in_person and the response
// carries the consult door's own refusal language, so the stepper shows
// the law of the state instead of a promise it can't keep. The lead is
// filed either way: in-person is a referral, not a rejection.

export const runtime = "nodejs"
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

const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")

interface VcprRuleRow {
  state_code: string
  state_name: string
  virtual_vcpr_allowed: boolean
  notes: string | null
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(ip)) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const ownerName = s(b.ownerName, 120)
  const ownerEmail = s(b.ownerEmail, 200)
  const ownerPhone = s(b.ownerPhone, 40)
  const stateName = s(b.state, 60)
  const service = s(b.service, 40)
  const concern = s(b.concern, 2000)
  if (!ownerName || (!ownerEmail && !ownerPhone)) {
    return NextResponse.json({ error: "Name and an email or phone are required." }, { status: 400 })
  }
  if (ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }
  if (b.consent !== true) {
    return NextResponse.json({ error: "Please agree to be contacted by a veterinarian." }, { status: 400 })
  }
  if (!stateName) {
    return NextResponse.json({ error: "Select your state." }, { status: 400 })
  }

  // The structured workup rides the lead's symptoms summary — the same
  // text the care team reads in the vet inbox.
  const parts: string[] = []
  const reason = s(b.reasonLabel, 60) || s(b.reason, 40)
  if (reason) parts.push(`Reason: ${reason}`)
  const serviceLabel = s(b.serviceLabel, 60)
  if (service) parts.push(`Service requested: ${serviceLabel || service}`)
  const petName = s(b.petName, 80)
  const petAge = s(b.petAge, 40)
  if (petName || petAge) parts.push(`Pet: ${[petName, petAge].filter(Boolean).join(", ")}`)
  if (concern) parts.push(`Concern: ${concern}`)
  const duration = s(b.duration, 60)
  if (duration) parts.push(`Duration: ${duration}`)
  const location = s(b.location, 120)
  if (location) parts.push(`Location: ${location}, ${stateName}`)
  const symptoms = parts.join(". ").slice(0, 2000) || concern

  try {
    // --- VCPR gate: the patient's state rule, read by state name (the
    // stepper collects the name; the table keys on the code it returns).
    const rules = await pgQueryStrict<VcprRuleRow>(
      `SELECT state_code, state_name, virtual_vcpr_allowed, notes
         FROM clinical.state_vcpr_rules
        WHERE UPPER(state_name) = $1
        LIMIT 1`,
      [stateName.toUpperCase()],
    )
    const rule = rules[0] ?? null

    let route: "telemedicine" | "in_person" | "referral" = "referral"
    let vcprMessage: string | null = null
    if (service === "telemedicine") {
      if (rule && rule.virtual_vcpr_allowed) {
        route = "telemedicine"
      } else if (rule) {
        route = "in_person"
        // The §19 consult door's refusal language, verbatim in substance:
        // the state bars a virtual VCPR, so the path is in person.
        vcprMessage = `${rule.state_name} doesn’t allow a new veterinarian-client-patient relationship (VCPR) to be established by video/phone${rule.notes ? ` — ${rule.notes}` : ""}. A telemedicine consult can’t be booked for a pet in ${rule.state_code} until a VCPR is established in person; the vet directory lists practices near you.`
      } else {
        route = "in_person"
        vcprMessage = `No VCPR rule is on file for ${stateName}, so a telemedicine consult can’t be booked for that state yet.`
      }
    }

    const zip = /^\d{5}/.test(location) ? location.slice(0, 10) : null
    const r = await pgQueryStrict<{ id: string }>(
      `insert into clinical.vet_leads (owner_name, owner_phone, owner_email, owner_zip, pet_name, pet_species, pet_breed,
         urgency, symptoms_summary, consent_to_contact, consent_at, triage_session_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,now(),$10) returning id`,
      [
        ownerName,
        ownerPhone || null,
        ownerEmail || null,
        zip,
        petName || null,
        s(b.petSpecies, 40) || null,
        null,
        "ROUTINE",
        symptoms,
        null,
      ],
    )
    const leadId = r[0]?.id ?? null
    if (leadId) {
      await withPg(async (client) => {
        await deliverLeadQuietly(client, leadId, { actorType: "system" })
      }).catch(() => null)
    }
    return NextResponse.json({
      ok: true,
      id: leadId,
      route,
      stateCode: rule?.state_code ?? null,
      vcprMessage,
    })
  } catch (e) {
    console.error("[book/vet-intake]", e)
    return NextResponse.json({ error: "Could not submit right now. Please call (901) 722-1114." }, { status: 500 })
  }
}
