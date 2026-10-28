import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  createInvite,
  listMyInvites,
  resolveInviter,
  revokeInvite,
} from "@/lib/telemedicine/invites"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// §22.1 — partner invites (referral codes). The caller must resolve to
// a telemedicine partner actor (vet or pharmacy partner); the invite
// record is stamped from that actor, never from request input.
// GET lists the caller's invites; POST creates one (the invitee kind
// defaults to the opposite partner kind); DELETE revokes one of the
// caller's still-sent invites (?id=).
// ============================================================================

async function inviterOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "Sign in required." },
        { status: 401 },
      ),
    }
  }
  const inviter = await withPg((client) => resolveInviter(client, user.authUserId ?? ""))
  if (!inviter) {
    return {
      response: NextResponse.json(
        {
          error:
            "Invites are for telemedicine partners — this account is not a vet or pharmacy partner on the roster.",
        },
        { status: 403 },
      ),
    }
  }
  return { inviter }
}

export async function GET() {
  const gate = await inviterOrResponse()
  if ("response" in gate) return gate.response
  const invites = await withPg((client) =>
    listMyInvites(client, gate.inviter),
  )
  return NextResponse.json({ invites, inviterKind: gate.inviter.kind })
}

export async function POST(req: NextRequest) {
  const gate = await inviterOrResponse()
  if ("response" in gate) return gate.response
  const body = await req.json().catch(() => ({}))
  const inviteeKind =
    body?.inviteeKind === "vet" || body?.inviteeKind === "pharmacy"
      ? body.inviteeKind
      : gate.inviter.kind === "vet"
        ? "pharmacy"
        : "vet"
  const result = await withPg((client) =>
    createInvite(client, gate.inviter, {
      inviteeKind,
      inviteeName: typeof body?.inviteeName === "string" ? body.inviteeName : null,
      inviteeEmail:
        typeof body?.inviteeEmail === "string" ? body.inviteeEmail : null,
    }),
  )
  if (!result) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }
  return NextResponse.json({ invite: result.invite }, { status: 201 })
}

export async function DELETE(req: NextRequest) {
  const gate = await inviterOrResponse()
  if ("response" in gate) return gate.response
  const id = req.nextUrl.searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "Missing invite id." }, { status: 400 })
  }
  const revoked = await withPg((client) =>
    revokeInvite(client, gate.inviter, id),
  )
  if (!revoked) {
    return NextResponse.json(
      { error: "That invite can't be revoked." },
      { status: 404 },
    )
  }
  return NextResponse.json({ ok: true })
}
