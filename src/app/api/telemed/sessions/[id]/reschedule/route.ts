import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { rescheduleConsult } from "@/lib/telemedicine/vet-consults"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST /api/telemed/sessions/[id]/reschedule { scheduledAt } — the vet
// moves their own booked consult. The slot rule runs first: the new
// time must sit inside the vet's declared windows and must not
// double-book (off-window → 422, double-booked → 409). Terminal
// states and finalized SOAP refuse, as on the customer PATCH.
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
  const body = await req.json().catch(() => ({}))
  const when = new Date(String(body?.scheduledAt || ""))
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
    return NextResponse.json(
      { ok: false, error: "Pick a future date and time for the new appointment." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const act = await rescheduleConsult(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
      when.toISOString(),
    )
    return { kind: "act" as const, act }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { act } = result
  if (act.ok) return NextResponse.json({ ok: true, consult: act.consult })
  return NextResponse.json(
    { ok: false, error: act.message },
    {
      status:
        act.error === "session_not_found"
          ? 404
          : act.error === "shift_not_found"
            ? 422
            : 409,
    },
  )
}
