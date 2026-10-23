import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
  sendPrescriptionToPharmacy,
} from "@/lib/telemedicine/prescriptions"
import { vetActionAllowed } from "@/lib/telemedicine/action-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/prescriptions/[id]/send — "Send to Pharmacy" (§6.3).
// Transmits the vet's own written prescription to THE fulfillment partner
// (Sunny's single-partner model). §6.2's controlled-substance gate is
// enforced inside the lib: a controlled substance transmits only to a
// DEA-verified partner, and the refusal names the rule.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    // §6 gate: forwarding is a SEPARATE action permission from
    // issuing (vet.forward_prescription) — grant-required, per the
    // tree: a vet may not forward prescriptions unless granted.
    if (!(await vetActionAllowed(client, user.authUserId, "vet.forward_prescription"))) {
      return { kind: "forbidden" as const }
    }
    const sent = await sendPrescriptionToPharmacy(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
    )
    return { kind: "sent" as const, sent }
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
          "Your account doesn't have permission to forward prescriptions to a pharmacy. An admin can grant it in Settings → Users.",
      },
      { status: 403 },
    )
  }
  const { sent } = result
  if (!sent.ok) {
    switch (sent.error) {
      case "not_found":
        return NextResponse.json({ error: "That prescription isn't yours." }, { status: 404 })
      case "not_written":
        return NextResponse.json(
          { error: `Only a written prescription can be sent — this one is ${sent.status}.` },
          { status: 409 },
        )
      case "no_fulfillment_partner":
        return NextResponse.json(
          {
            error:
              "No fulfillment partner is configured yet — prescriptions can't be sent until the partner agreement is in place.",
          },
          { status: 409 },
        )
      case "controlled_substance_gate":
        return NextResponse.json(
          {
            error: `Controlled substances can only be sent to a DEA-verified pharmacy (${sent.rule}). The fulfillment partner "${sent.partnerName}" is not DEA-verified on file, so this prescription was not sent.`,
            rule: sent.rule,
          },
          { status: 422 },
        )
      case "controlled_barred_by_state":
        return NextResponse.json(
          {
            error: `The state this prescription was written under (${sent.stateCode}) does not allow controlled-substance prescribing under its VCPR rule, so it cannot be sent. If the state rule row is wrong, the correction seat is the admin regulatory surface.`,
            rule: sent.rule,
          },
          { status: 422 },
        )
    }
  }
  return NextResponse.json({ prescription: sent.prescription })
}
