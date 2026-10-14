import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getConsultPacket, MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"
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
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { user, identity } = await telemedSession()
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
  // HIPAA-standard audit trail: this endpoint is the only place the full
  // packet (consult + finalized SOAP + prescriptions) is materialized for
  // the owner — the download event is the packet-view read (fail-soft).
  await writeTelemedAudit(null, {
    tenantId: MASTER_TENANT(),
    actorId: user?.authUserId ?? null,
    actorType: "pet_owner",
    action: "consult.record_downloaded",
    consultationSessionId: sessionId,
    patientRef: packet.consult.petId,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
    details: { format: "html" },
  })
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
