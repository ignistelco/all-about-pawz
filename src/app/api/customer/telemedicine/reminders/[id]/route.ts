import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  CareStoreMissingError,
  deleteReminder,
  updateReminder,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §9.3 — update / delete one of the owner's own
// medication reminders. Owner scoping lives in the lib's SQL
// (client_id = the signed-in customer's CRM id); another owner's
// reminder is indistinguishable from a missing one (404).

function notProvisioned() {
  return NextResponse.json(
    {
      error:
        "Medication reminders aren't available yet — the reminder store hasn't been set up. Please check back soon.",
      code: "STORE_NOT_PROVISIONED",
    },
    { status: 503 },
  )
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() || null : undefined)
  const patch: Parameters<typeof updateReminder>[3] = {}
  if (typeof body.medicationName === "string" && body.medicationName.trim()) {
    patch.medicationName = body.medicationName.trim()
  }
  if ("dosage" in body) patch.dosage = str(body.dosage) ?? null
  if ("frequency" in body) patch.frequency = str(body.frequency) ?? null
  if ("notes" in body) patch.notes = str(body.notes) ?? null
  if ("startsOn" in body) patch.startsOn = str(body.startsOn) ?? null
  if ("endsOn" in body) patch.endsOn = str(body.endsOn) ?? null
  if (Array.isArray(body.timesOfDay)) {
    patch.timesOfDay = body.timesOfDay.filter(
      (t): t is string => typeof t === "string" && /^\d{2}:\d{2}$/.test(t),
    )
  }
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive

  try {
    const reminder = await withPg((client) =>
      updateReminder(client, identity.crmCustomerId!, id, patch),
    )
    if (reminder === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!reminder) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 })
    }
    return NextResponse.json({ reminder })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  try {
    const deleted = await withPg((client) =>
      deleteReminder(client, identity.crmCustomerId!, id),
    )
    if (deleted === undefined) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (!deleted) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}
