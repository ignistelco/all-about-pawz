import { NextResponse } from "next/server"
import type pg from "pg"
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
// not_configured door. A configured session in its live window reaches
// the production mint seam: live Zoom/Meet minting is production-side
// (it uses the tenant's plugged credentials server-side), so in this
// build the seam's refusal is surfaced as 503 video_mint_production_side
// rather than a fabricated meeting or link.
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

  try {
    // The seam intentionally throws in this build: no live provider
    // call is made here, and no meeting is recorded without the
    // provider's real production-side response.
    await mintSessionVideoLive(null as unknown as pg.Client, {
      tenantId: MASTER_TENANT(),
      sessionId: id,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : ""
    if (message.startsWith("video_mint_production_side")) {
      return NextResponse.json(
        {
          ok: false,
          error: "video_mint_production_side",
          message:
            "Live meeting creation runs server-side in production with this tenant’s plugged provider credentials.",
          video: door,
        },
        { status: 503 },
      )
    }
    throw err
  }
  return NextResponse.json(
    { ok: false, error: "video_mint_unavailable", video: door },
    { status: 503 },
  )
}
