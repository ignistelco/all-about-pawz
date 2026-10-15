import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import {
  getSessionVideoDoor,
  mintSessionVideoLive,
  type SessionVideoDoor,
} from "@/lib/telemedicine/video"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/telemed/sessions/[id]/video — the VET side of §2.4.1's video door.
//
// GET reads the door for one of the vet's OWN sessions (ownership is
// enforced in SQL by getSessionVideoDoor). The host link is present
// only on this vet view; pet owners never receive it.
//
// POST is the start act. A meeting already recorded on the session is
// returned as-is. An unconfigured tenant returns the honest
// not_configured door. A configured session in its live window runs
// the live mint (mintSessionVideoLive): the tenant's plugged provider
// credentials create the meeting server-side and the provider's real
// response is recorded on the session — a provider failure answers an
// honest 503 with a human message, never a fabricated meeting or link.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type DoorResult =
  | { kind: "not_a_vet" }
  | { kind: "not_found" }
  | { kind: "door"; door: SessionVideoDoor }

async function readOwnDoor(
  sessionId: string,
  authUserId?: string | null,
): Promise<DoorResult | null> {
  return withPg(async (client) => {
    const vet = await resolveTelemedVet(client, authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const door = await getSessionVideoDoor(client, {
      tenantId: MASTER_TENANT(),
      sessionId,
      viewer: "vet",
      vetId: vet.id,
    })
    if (!door) return { kind: "not_found" as const }
    return { kind: "door" as const, door }
  })
}

function doorFailure(result: DoorResult) {
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  return NextResponse.json(
    { ok: false, error: "That consult isn't on your schedule." },
    { status: 404 },
  )
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "That consult id isn't valid." }, { status: 400 })
  }
  const result = await readOwnDoor(id, user.authUserId)
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind !== "door") return doorFailure(result)
  return NextResponse.json({ ok: true, video: result.door })
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "That consult id isn't valid." }, { status: 400 })
  }
  const result = await readOwnDoor(id, user.authUserId)
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind !== "door") return doorFailure(result)

  const door = result.door
  if (door.state === "recorded" || door.state === "not_configured") {
    return NextResponse.json({ ok: true, video: door })
  }
  if (door.sessionStatus !== "booked" && door.sessionStatus !== "in_progress") {
    return NextResponse.json(
      {
        ok: false,
        error: "consult_closed",
        message: "Video can only be started while the consult is booked or in progress.",
        video: door,
      },
      { status: 409 },
    )
  }

  const minted = await withPg((client) =>
    mintSessionVideoLive(client, {
      tenantId: MASTER_TENANT(),
      sessionId: id,
      actorId: user.authUserId ?? null,
      actorType: "vet",
      req,
    }),
  )
  if (!minted) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (minted.ok) {
    return NextResponse.json({ ok: true, video: minted.door })
  }
  if (minted.error === "already_recorded") {
    // A concurrent start won the race — the door now reads recorded.
    const again = await readOwnDoor(id, user.authUserId)
    if (again?.kind === "door") {
      return NextResponse.json({ ok: true, video: again.door })
    }
    return NextResponse.json({ ok: false, error: "That consult isn't on your schedule." }, { status: 404 })
  }
  if (minted.error === "consult_not_found") {
    return NextResponse.json({ ok: false, error: "That consult isn't on your schedule." }, { status: 404 })
  }
  if (minted.error === "consult_closed") {
    return NextResponse.json(
      {
        ok: false,
        error: "consult_closed",
        message: "Video can only be started while the consult is booked or in progress.",
        video: door,
      },
      { status: 409 },
    )
  }
  if (minted.error === "video_not_configured") {
    return NextResponse.json({ ok: true, video: { ...door, state: "not_configured" } })
  }
  // provider_request_failed / bad_provider_response: the provider
  // didn't produce a meeting. Human message only — the code-only
  // detail stays in the server log.
  return NextResponse.json(
    {
      ok: false,
      error: "video_provider_unavailable",
      message:
        "The video provider couldn't create the meeting just now. Nothing was recorded — please try starting video again in a moment.",
      video: door,
    },
    { status: 503 },
  )
}
