import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §15.5 / §15.6 + the partner's event feed — the storefront's data face,
// phase 1 (manual path). Service area is the partner's own self-serve
// onboarding record (pharmacy_self_serve_profiles.ship_to_states — the
// states it declared it can ship to). The fulfillment record is
// computed from real fills and the audit trail: fills completed, and
// the median transmit-to-delivered time across them. §15.6 in the tree
// asks for ratings and SLA history; phase 1 shows the fulfillment
// RECORD, labelled as such — no star rating exists for pharmacies
// anywhere in the platform's data, and none is invented here. Recent
// events are the partner's own audit-trail transitions (the FSM's
// recorded events for its prescriptions).

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }

    const area = await client.query(
      `SELECT ship_to_states, license_state, pharmacy_name
         FROM public.pharmacy_self_serve_profiles
        WHERE tenant_id = $1 AND user_id = $2::uuid
        ORDER BY created_at DESC LIMIT 1`,
      [MASTER_TENANT(), user.authUserId],
    )

    const fills = await client.query(
      `SELECT count(*) AS fulfilled,
              count(*) FILTER (WHERE pharmacy_status = 'delivered') AS delivered
         FROM clinical.prescriptions
        WHERE tenant_id = $1 AND pharmacy_partner = $2 AND status = 'fulfilled'`,
      [MASTER_TENANT(), partner.pharmacyName],
    )

    const turnaround = await client.query(
      `SELECT percentile_cont(0.5) WITHIN GROUP (
                ORDER BY EXTRACT(EPOCH FROM (d.created_at - t.created_at)) / 3600.0
              ) AS median_hours
         FROM clinical.pharmacy_audit_log t
         JOIN clinical.pharmacy_audit_log d
           ON d.prescription_id = t.prescription_id
          AND d.action = 'prescription.fulfillment_delivered'
         JOIN clinical.prescriptions rx ON rx.id = t.prescription_id
        WHERE t.action = 'prescription.transmitted'
          AND rx.pharmacy_partner = $1 AND rx.tenant_id = $2`,
      [partner.pharmacyName, MASTER_TENANT()],
    )

    const events = await client.query(
      `SELECT l.action, l.created_at, l.reason,
              rx.medication_name, rx.strength
         FROM clinical.pharmacy_audit_log l
         JOIN clinical.prescriptions rx ON rx.id = l.prescription_id
        WHERE rx.tenant_id = $1 AND rx.pharmacy_partner = $2
        ORDER BY l.created_at DESC LIMIT 10`,
      [MASTER_TENANT(), partner.pharmacyName],
    )

    return {
      kind: "ok" as const,
      serviceArea: {
        shipToStates: area.rows[0]?.ship_to_states ?? [],
        licenseState: area.rows[0]?.license_state ?? null,
        onFile: area.rows.length > 0,
      },
      record: {
        fillsCompleted: Number(fills.rows[0].fulfilled),
        delivered: Number(fills.rows[0].delivered),
        medianTransmitToDeliveredHours:
          turnaround.rows[0].median_hours === null
            ? null
            : Math.round(Number(turnaround.rows[0].median_hours) * 10) / 10,
      },
      events: events.rows.map((r: any) => ({
        action: r.action,
        at: r.created_at,
        reason: r.reason,
        medicationName: r.medication_name,
        strength: r.strength,
      })),
    }
  })
  if (!result) {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "not_partner") {
    return NextResponse.json(
      { error: "This account is not the fulfillment partner pharmacy." },
      { status: 403 },
    )
  }
  return NextResponse.json({
    ok: true,
    serviceArea: result.serviceArea,
    record: result.record,
    events: result.events,
  })
}
