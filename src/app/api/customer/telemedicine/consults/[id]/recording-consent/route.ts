import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { setRecordingConsent } from "@/lib/telemedicine/consent"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST /api/customer/telemedicine/consults/[id]/recording-consent —
// Telemedicine §10.3: the client records (or withdraws) consent to
// record their own consult. Body: { granted: boolean }.
// consultation_sessions.consent_recording existed with NO writer
// before this route. Only while the consult is upcoming or live —
// a closed consult's consent record is history. Every real change
// is ID-tagged in telemed_audit_log (consent.recording_granted /
// consent.recording_revoked, written inside the lib).
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json(
      {
        error:
          "We couldn't find a customer record for your account, so consent can't be recorded yet. Please contact the salon so your record is on file.",
        code: "NO_CUSTOMER_RECORD",
      },
      { status: 422 },
    )
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "That consult id isn't valid." },
      { status: 400 },
    )
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }
  if (typeof body?.granted !== "boolean") {
    return NextResponse.json(
      { error: "Say whether you consent to recording: granted must be true or false." },
      { status: 400 },
    )
  }
  const result = await withPg((client) =>
    setRecordingConsent(client, identity, user?.authUserId ?? null, req, id, body.granted),
  )
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (!result.ok) {
    if (result.error === "consult_closed") {
      return NextResponse.json(
        {
          error:
            "That consult is closed, so its consent record stands as history and can't be changed.",
          code: "CONSULT_CLOSED",
          status: result.status,
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: "That consult isn't on your account." }, { status: 404 })
  }
  return NextResponse.json({ entry: result.entry, changed: result.changed })
}
