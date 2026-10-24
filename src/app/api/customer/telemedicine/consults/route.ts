import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  activeVcprFor,
  bookConsult,
  ensureCrmPetForDog,
  getMyConsult,
  getVcprRule,
  linkTriageSessionToConsult,
  listMyConsults,
  listTelemedVets,
  MASTER_TENANT,
  ownedCrmPet,
  ShiftBookingError,
} from "@/lib/telemedicine/customer"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"
import { telemedSession } from "@/lib/telemedicine/session"
import { routeConsult } from "@/lib/telemedicine/sessions"
import {
  notifyConsultAssigned,
  notifyConsultUnassigned,
} from "@/lib/telemedicine/notifications"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/consults — the customer's own telemedicine
// consults + requests (consultation_sessions, client-scoped in SQL).
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const consults = await withPg((client) => listMyConsults(client, identity))
  return NextResponse.json({ consults: consults ?? [] })
}

const URGENCIES = ["ROUTINE", "URGENT", "EMERGENCY", "INFO"] as const

// POST /api/customer/telemedicine/consults — §19's two doors, one record:
//   { mode: "book",    vetId }  → consultation_sessions with the chosen vet
//   { mode: "request" }         → the SAME record, vet_id NULL (unassigned —
//                                 the platform matches a vet; migration
//                                 20261051 made exactly this writable)
// The write is gated by the patient's state VCPR rule (state_vcpr_rules):
// where a virtual VCPR may not be established, a NEW consult is refused
// with the rule in the response — unless the pet already holds an active
// VCPR (virtual_vcprs), in which case the consult rides that relationship
// and vcpr_id is stamped on the record. No availability is promised and no
// fee is charged here: the fee on the returned record is the admin-set
// consult fee (telemedicine/pricing.ts) stamped onto
// gross_consult_fee_cents at booking, and payment is a later, separate leg.
export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json(
      {
        error:
          "We couldn't find a customer record for your account, so a consult can't be filed yet. Please contact the salon so your record is on file.",
        code: "NO_CUSTOMER_RECORD",
      },
      { status: 422 },
    )
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  const mode = body?.mode === "book" ? "book" : body?.mode === "request" ? "request" : null
  if (!mode) {
    return NextResponse.json(
      { error: "Choose “Book a doctor” or “Request a doc”." },
      { status: 400 },
    )
  }
  const chiefComplaint = String(body?.chiefComplaint || "").trim()
  if (chiefComplaint.length < 3) {
    return NextResponse.json(
      { error: "Tell the vet what’s going on (a few words about your pet)." },
      { status: 400 },
    )
  }
  const patientState = String(body?.patientState || "").toUpperCase()
  if (!/^[A-Z]{2}$/.test(patientState)) {
    return NextResponse.json(
      { error: "The state your pet will be in during the consult is required." },
      { status: 400 },
    )
  }
  const urgencyLevel = URGENCIES.includes(body?.urgencyLevel)
    ? body.urgencyLevel
    : "ROUTINE"
  // §2.1 handoff (optional): the Pawzsly tele-triage session this
  // consult originates from — Pawzsly's "Book a Dr" carries it in. The
  // symptoms pass to the vet by LINKING that session to the consult
  // record (triage_sessions.consultation_id), never by copying text
  // into the complaint. Uuid-shaped only; possession of the id is the
  // credential (the session-token model the triage store runs on).
  const triageSessionId =
    typeof body?.triageSessionId === "string" &&
    /^[0-9a-f-]{36}$/i.test(body.triageSessionId)
      ? body.triageSessionId
      : null
  // Journey L20 handoff (optional): the public /book/vet intake this
  // consult grows out of — the stepper filed it as a clinical.vet_leads
  // row and its step-8 door carried the id through sign-in. The lead is
  // claimed for this record only when its owner_email matches the
  // caller's account email (the L8 identity stitch); an intake filed
  // under a different email is never claimed by a session that cannot
  // prove it is theirs.
  const leadId =
    typeof body?.leadId === "string" && /^[0-9a-f-]{36}$/i.test(body.leadId)
      ? body.leadId
      : null
  if (body?.consent !== true) {
    return NextResponse.json(
      { error: "Telemedicine consent is required to book a consult." },
      { status: 400 },
    )
  }
  let scheduledAt: string | null = null
  if (body?.scheduledAt) {
    const d = new Date(String(body.scheduledAt))
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: "That date/time isn’t valid." }, { status: 400 })
    }
    scheduledAt = d.toISOString()
  }

  // §2.3 routing outcome, threaded out of the write transaction so the
  // notification legs fire AFTER the consult has landed (never inside
  // the booking write, never able to break it).
  let assignedVetId: string | null = null
  let createdConsultId: string | null = null
  let leadLinked = false

  const result = await withPg(async (client) => {
    // --- Pet: must be the customer's own (crm_pets direct, or a shop dog
    // whose crm_pets twin is created on the spot — the designed link).
    let petId: string | null = null
    if (body?.crmPetId) {
      const pet = await ownedCrmPet(client, identity, String(body.crmPetId))
      if (!pet) return { error: "That pet isn’t on your account.", status: 404 }
      petId = pet.id
    } else if (body?.dogId) {
      petId = await ensureCrmPetForDog(client, identity, String(body.dogId))
      if (!petId) return { error: "That pet isn’t on your account.", status: 404 }
    } else {
      return { error: "Pick the pet this consult is for.", status: 400 }
    }

    // --- Vet (book mode): must be a real roster row.
    let vetId: string | null = null
    if (mode === "book") {
      const vets = await listTelemedVets(client)
      const vet = vets.find((v) => v.id === String(body?.vetId || ""))
      if (!vet) {
        return {
          error:
            "That vet isn’t on the telemedicine roster. Pick another vet, or request a doc and we’ll match you.",
          status: 404,
        }
      }
      vetId = vet.id
    }

    // --- VCPR gate: the patient's state law, from state_vcpr_rules.
    const rule = await getVcprRule(client, patientState)
    if (!rule) {
      return {
        error: `No VCPR rule is on file for ${patientState}, so a telemedicine consult can’t be booked for that state yet.`,
        status: 422,
      }
    }
    let vcprId: string | null = null
    if (!rule.virtualVcprAllowed) {
      const existing = await activeVcprFor(client, identity, petId)
      if (!existing) {
        return {
          error: `${rule.stateName} doesn’t allow a new veterinarian-client-patient relationship (VCPR) to be established by video/phone${rule.notes ? ` — ${rule.notes}` : ""}. A telemedicine consult can’t be booked for a pet in ${patientState} until a VCPR is established in person; the vet directory lists practices near you.`,
          status: 422,
          code: "VCPR_NOT_ALLOWED_IN_STATE",
          rule,
        }
      }
      vcprId = existing.id
      // A follow-up under an established VCPR is with that VCPR's vet.
      if (!vetId) vetId = existing.vetId
    }

    let consult: Awaited<ReturnType<typeof bookConsult>>
    try {
      consult = await bookConsult(client, identity, {
        vetId,
        petId,
        patientState,
        chiefComplaint: chiefComplaint.slice(0, 2000),
        urgencyLevel,
        scheduledAt,
        vcprId,
      })
    } catch (e) {
      // Slot refusals are honest booking outcomes, not server errors:
      // off-window → 422, double-booked / just-claimed window → 409.
      if (e instanceof ShiftBookingError) {
        return {
          error: e.message,
          status: e.code === "shift_not_found" ? 422 : 409,
          code: e.code,
        }
      }
      throw e
    }
    if (!consult) return { error: "The consult couldn’t be saved.", status: 500 }
    createdConsultId = consult.id
    assignedVetId = consult.vetId
    // §2.3 ROUTING — a request-mode consult (no chosen vet, no VCPR vet)
    // attempts immediate assignment to an eligible onboarded vet
    // instead of always landing unassigned. Fail-soft: any routing
    // failure leaves the consult in the claim queue exactly as before.
    if (!consult.vetId) {
      try {
        const routing = await routeConsult(
          client,
          { actorId: user?.authUserId ?? null, req },
          consult.id,
        )
        if (routing.routed) {
          assignedVetId = routing.vet.id
          // Re-read so the response carries the assignment, not the
          // pre-routing snapshot.
          consult = (await getMyConsult(client, identity, consult.id)) ?? consult
        }
      } catch {
        /* routing is an enhancement — the queue is the fallback */
      }
    }
    // L20 link: claim the public intake for this consult when it is
    // the caller's own (the lead's owner_email against the session
    // email). The association rides the consult's audit row
    // (details.vetLeadId below) — the trail every reader of this
    // booking already trusts — and leadLinked reports what actually
    // happened. A mismatch simply leaves the consult unlinked; the
    // booking itself never depends on the claim.
    if (leadId && user?.email) {
      try {
        const leadRows = await client.query(
          `SELECT owner_email FROM clinical.vet_leads WHERE id = $1::uuid LIMIT 1`,
          [leadId],
        )
        const ownerEmail = String(leadRows.rows[0]?.owner_email || "")
          .trim()
          .toLowerCase()
        leadLinked =
          ownerEmail !== "" &&
          ownerEmail === String(user.email).trim().toLowerCase()
      } catch {
        leadLinked = false
      }
    }
    // HIPAA-standard audit trail: the creation is tagged with the new
    // consult's own id (fail-soft — telemedicine/audit.ts).
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: user?.authUserId ?? null,
      actorType: "pet_owner",
      action: "consult.created",
      consultationSessionId: consult.id,
      patientRef: consult.petId,
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
      details: {
        mode,
        vetId: consult.vetId,
        urgencyLevel,
        ...(leadLinked && leadId ? { vetLeadId: leadId } : {}),
      },
    })
    // §2.1 handoff: link the originating triage session so its intake
    // rides this record to the vet. A link that doesn't land never
    // blocks the consult — triageLinked reports what actually happened,
    // and the response re-reads the record so a landed link is visible
    // in triageIntake immediately.
    let triageLinked = false
    if (triageSessionId) {
      triageLinked = await linkTriageSessionToConsult(
        client,
        triageSessionId,
        consult.id,
      )
      if (triageLinked) {
        const refreshed = await getMyConsult(client, identity, consult.id)
        return { consult: refreshed ?? consult, triageLinked, leadLinked }
      }
    }
    return { consult, triageLinked, leadLinked }
  })

  if (!result) {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  }
  if ("error" in result) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
        ...(result.rule ? { rule: result.rule } : {}),
      },
      { status: result.status },
    )
  }
  // §20.1 notifications — fired after the write, fail-soft by design
  // (every sender catches everything): (a) assigned/routed → the vet;
  // (b) still unassigned → platform ops via the salon alert inbox.
  // A failed send never changes the booking outcome above.
  if (createdConsultId) {
    const consultId = createdConsultId
    const vetId = assignedVetId
    try {
      await withPg(async (client) => {
        if (vetId) await notifyConsultAssigned(client, consultId)
        else await notifyConsultUnassigned(client, consultId)
      })
    } catch {
      /* notifications are a leg, never the booking itself */
    }
  }
  return NextResponse.json(
    { consult: result.consult, triageLinked: result.triageLinked, leadLinked: result.leadLinked },
    { status: 201 },
  )
}
