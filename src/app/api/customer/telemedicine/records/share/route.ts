import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getConsultPacket, MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"
import { buildRecordPacketHtml, esc } from "@/lib/telemedicine/record-packet"
import { sendEmail } from "@/lib/email"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/customer/telemedicine/records/share — §19.6 record sharing:
// email the consult record packet to an address the customer names (their
// regular vet, a family member) through the platform's real Resend path
// (sendEmail). The result is reported honestly from the send itself — a
// failed send is a 502 with the provider's error, never a claimed success.
export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }
  const sessionId = String(body?.sessionId || "")
  const to = String(body?.email || "").trim()
  if (!sessionId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json(
      { error: "A consult and a valid email address are required." },
      { status: 400 },
    )
  }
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
  const pet = packet.consult.petName || "your pet"
  const sent = await sendEmail({
    to,
    template: "telemedicine-record-share",
    subject: `Telemedicine consult record for ${pet} — All About Pawz`,
    html: `<p style="font-family:Arial,Helvetica,sans-serif;color:#1c1917">
             ${esc(identity.email)} shared this telemedicine consult record for
             <strong>${esc(pet)}</strong> from their All About Pawz account.
           </p>` + html,
  })
  if (!sent.ok) {
    return NextResponse.json(
      { error: sent.error || "The email couldn’t be sent." },
      { status: 502 },
    )
  }
  // HIPAA-standard audit trail: a successful send is a DISCLOSURE — it is
  // recorded with the recipient it went to (a failed send disclosed
  // nothing and writes no entry). Fail-soft (telemedicine/audit.ts).
  await writeTelemedAudit(null, {
    tenantId: MASTER_TENANT(),
    actorId: user?.authUserId ?? null,
    actorType: "pet_owner",
    action: "consult.record_shared",
    consultationSessionId: sessionId,
    patientRef: packet.consult.petId,
    reason: "record packet shared by pet_owner via email",
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
    details: { recipient: to, messageId: sent.messageId ?? null },
  })
  return NextResponse.json({ ok: true, messageId: sent.messageId ?? null })
}
