import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  authorPrescription,
  listVetPrescriptions,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { vetActionAllowed } from "@/lib/telemedicine/action-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine module 4 — the vet's prescription face (§4.1 records,
// §6.3 submission input). POST authors a prescription from one of the
// vet's own COMPLETED consults (the prescriptions store's first writer);
// GET lists the vet's own authored prescriptions. Identity: the pawz-auth
// session's auth user id → veterinarians.user_id (the roster record).

async function vetOrResponse(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse(req)
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const sessionId = String(body?.sessionId || "").trim()
  const medicationName = String(body?.medicationName || "").trim()
  const sigInstructions = String(body?.sigInstructions || "").trim()
  const quantity = Number(body?.quantity)
  const daysSupply = Number(body?.daysSupply)
  const refillsAllowed = body?.refillsAllowed == null ? 0 : Number(body.refillsAllowed)
  if (!sessionId) {
    return NextResponse.json({ error: "A consult session is required." }, { status: 400 })
  }
  if (medicationName.length < 2) {
    return NextResponse.json({ error: "Name the medication." }, { status: 400 })
  }
  if (sigInstructions.length < 2) {
    return NextResponse.json(
      { error: "Directions for use (sig) are required." },
      { status: 400 },
    )
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return NextResponse.json({ error: "Quantity must be a positive whole number." }, { status: 400 })
  }
  if (!Number.isInteger(daysSupply) || daysSupply <= 0) {
    return NextResponse.json({ error: "Days supply must be a positive whole number." }, { status: 400 })
  }
  if (!Number.isInteger(refillsAllowed) || refillsAllowed < 0) {
    return NextResponse.json({ error: "Refills allowed must be zero or more." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    // §6.3 gate: issuing is its own action permission
    // (vet.issue_prescription) — grant-required, per the tree.
    if (!(await vetActionAllowed(client, user?.authUserId, "vet.issue_prescription"))) {
      return { kind: "forbidden" as const }
    }
    const authored = await authorPrescription(client, vet, user?.authUserId ?? null, req, {
      sessionId,
      medicationName,
      strength: body?.strength ? String(body.strength).slice(0, 200) : null,
      productId: body?.productId ? String(body.productId).slice(0, 200) : null,
      quantity,
      refillsAllowed,
      daysSupply,
      sigInstructions,
      isControlledSubstance: body?.isControlledSubstance === true,
      isExtraLabelUse: body?.isExtraLabelUse === true,
      isCompounded: body?.isCompounded === true,
    })
    return { kind: "authored" as const, authored }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "forbidden") {
    return NextResponse.json(
      {
        error:
          "Your account doesn't have permission to issue prescriptions. An admin can grant it in Settings → Users.",
      },
      { status: 403 },
    )
  }
  const { authored } = result
  if (!authored.ok) {
    if (authored.error === "consult_not_completed") {
      return NextResponse.json(
        {
          error: `Prescriptions are written from a completed consult — this consult is ${authored.status}.`,
        },
        { status: 409 },
      )
    }
    if (authored.error === "compounding_barred_by_state") {
      return NextResponse.json(
        {
          error:
            "The state this consult was held in does not allow compounded medications under its VCPR rule, so this prescription cannot be written as compounded.",
        },
        { status: 422 },
      )
    }
    if (authored.error === "extra_label_barred_by_state") {
      return NextResponse.json(
        {
          error:
            "The state this consult was held in does not allow extra-label use under its VCPR rule, so this prescription cannot be written as extra-label.",
        },
        { status: 422 },
      )
    }
    return NextResponse.json({ error: "That consult isn't on your roster." }, { status: 404 })
  }
  return NextResponse.json({
    prescription: authored.prescription,
    gate: authored.gate,
  })
}

export async function GET(req: NextRequest) {
  const { user, response } = await vetOrResponse(req)
  if (response) return response
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const prescriptions = await listVetPrescriptions(client, vet, sessionId)
    return { kind: "ok" as const, prescriptions }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  return NextResponse.json({ prescriptions: result.prescriptions })
}
