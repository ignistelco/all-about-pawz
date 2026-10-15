import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  fileCustomerAdverseEvent,
  listCustomerAdverseEventsForRx,
} from "@/lib/telemedicine/fulfillment"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §16.7 adverse-event reports — the pet owner's door into the ONE
// incident store (telemed_incidents, reporter_type 'customer',
// incident_type 'adverse_event'), where §11's admin review lifecycle
// works them. POST files against the owner's own FULFILLED
// prescription (the medication was delivered); GET lists the owner's
// own reports on it. Ownership is enforced in SQL through the
// consult-session join: a customer only ever touches an Rx written
// under THEIR consults.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const result = await withPg(async (client) => {
    return fileCustomerAdverseEvent(
      client,
      identity,
      user?.authUserId ?? null,
      req,
      id,
      {
        severity: String(body?.severity || ""),
        description: String(body?.description || ""),
      },
    )
  })
  if (!result) {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  }
  if (!result.ok) {
    switch (result.error) {
      case "not_found":
        return NextResponse.json(
          { error: "That prescription isn’t on your account." },
          { status: 404 },
        )
      case "not_reportable":
        return NextResponse.json(
          {
            error:
              "Adverse events can be reported once the medication has been delivered.",
          },
          { status: 422 },
        )
      case "bad_severity":
        return NextResponse.json(
          { error: "Severity must be low, medium, high, or critical." },
          { status: 400 },
        )
      case "description_required":
        return NextResponse.json(
          { error: "Describe what happened." },
          { status: 400 },
        )
    }
  }
  return NextResponse.json({ incident: result.incident }, { status: 201 })
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const events = await listCustomerAdverseEventsForRx(client, identity, id)
    return { events }
  })
  if (!result) {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  }
  if (result.events === null) {
    return NextResponse.json(
      { error: "That prescription isn’t on your account." },
      { status: 404 },
    )
  }
  return NextResponse.json({ adverseEvents: result.events })
}
