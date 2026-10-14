import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getConsultPacket } from "@/lib/telemedicine/customer"
import { buildRecordPacketHtml } from "@/lib/telemedicine/record-packet"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/records/[sessionId] — §19.6 record
// download: the consult record packet as a self-contained HTML file
// (consult facts, the vet's finalized SOAP when present, prescriptions).
// Ownership is enforced in SQL — a session id that isn't the caller's own
// consult is a 404, never someone else's record.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { sessionId } = await params
  const packet = await withPg((client) =>
    getConsultPacket(client, identity, sessionId),
  )
  if (!packet) {
    return NextResponse.json(
      { error: "That consult record isn’t on your account." },
      { status: 404 },
    )
  }
  const html = buildRecordPacketHtml(packet)
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="consult-record-${sessionId.slice(0, 8)}.html"`,
      "Cache-Control": "no-store",
    },
  })
}
