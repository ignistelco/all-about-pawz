import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §17 — pharmacy payouts, phase 1 (manual reconciliation, per the
// 2026-10-25 decision sweep). The partner's economics are contract
// terms under the single-partner model — billing.ts states it plainly:
// no pharmacy margin is recorded anywhere in the platform. Phase 1
// therefore records the manual act itself: a batch of fulfilled
// prescriptions reconciled at the contract's per-Rx dispensing fee,
// with the external payment reference. Money never moves through this
// surface — the payment is executed outside the platform and recorded
// here. A prescription may sit in at most one batch (unique index on
// pharmacy_payout_batch_items.prescription_id), so a fill can never
// be paid twice.

const NOT_PARTNER = () =>
  NextResponse.json(
    { error: "This account is not the fulfillment partner pharmacy." },
    { status: 403 },
  )

const UNAVAILABLE = () =>
  NextResponse.json({ error: "Database unavailable." }, { status: 503 })

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const fills = await client.query(
      `SELECT rx.id, rx.medication_name, rx.strength, rx.quantity,
              rx.pharmacy_order_id, rx.tracking_number, rx.updated_at
         FROM clinical.prescriptions rx
        WHERE rx.tenant_id = $1 AND rx.pharmacy_partner = $2
          AND rx.status = 'fulfilled'
          AND NOT EXISTS (
            SELECT 1 FROM clinical.pharmacy_payout_batch_items i
             WHERE i.prescription_id = rx.id)
        ORDER BY rx.updated_at ASC`,
      [MASTER_TENANT(), partner.pharmacyName],
    )
    const batches = await client.query(
      `SELECT b.id, b.period_start, b.period_end, b.rx_count,
              b.fee_per_rx_cents, b.total_cents, b.external_ref, b.note,
              b.created_at
         FROM clinical.pharmacy_payout_batches b
        WHERE b.tenant_id = $1 AND b.pharmacy_profile_id = $2::uuid
        ORDER BY b.created_at DESC`,
      [MASTER_TENANT(), partner.id],
    )
    const totals = await client.query(
      `SELECT
         (SELECT count(*) FROM clinical.prescriptions rx
           WHERE rx.tenant_id = $1 AND rx.pharmacy_partner = $2
             AND rx.status = 'fulfilled') AS fulfilled_total,
         (SELECT count(*) FROM clinical.pharmacy_payout_batch_items i
           JOIN clinical.pharmacy_payout_batches b ON b.id = i.batch_id
           WHERE b.pharmacy_profile_id = $3::uuid) AS reconciled_total,
         (SELECT COALESCE(sum(b.total_cents), 0) FROM clinical.pharmacy_payout_batches b
           WHERE b.pharmacy_profile_id = $3::uuid) AS reconciled_cents`,
      [MASTER_TENANT(), partner.pharmacyName, partner.id],
    )
    return {
      kind: "ok" as const,
      unreconciled: fills.rows.map((r: any) => ({
        id: r.id,
        medicationName: r.medication_name,
        strength: r.strength,
        quantity: Number(r.quantity),
        pharmacyOrderId: r.pharmacy_order_id,
        trackingNumber: r.tracking_number,
        fulfilledAt: r.updated_at,
      })),
      batches: batches.rows.map((r: any) => ({
        id: r.id,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        rxCount: Number(r.rx_count),
        feePerRxCents: Number(r.fee_per_rx_cents),
        totalCents: Number(r.total_cents),
        externalRef: r.external_ref,
        note: r.note,
        recordedAt: r.created_at,
      })),
      totals: {
        fulfilledTotal: Number(totals.rows[0].fulfilled_total),
        reconciledTotal: Number(totals.rows[0].reconciled_total),
        reconciledCents: Number(totals.rows[0].reconciled_cents),
      },
    }
  })
  if (!result) return UNAVAILABLE()
  if (result.kind === "not_partner") return NOT_PARTNER()
  return NextResponse.json({
    ok: true,
    unreconciled: result.unreconciled,
    batches: result.batches,
    totals: result.totals,
  })
}

export async function POST(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const ids: string[] = Array.isArray(body?.prescriptionIds)
    ? body.prescriptionIds.map((x: any) => String(x)).filter(Boolean)
    : []
  const feePerRxCents = Number(body?.feePerRxCents)
  if (ids.length === 0) {
    return NextResponse.json({ error: "prescriptionIds must name at least one fulfilled prescription." }, { status: 400 })
  }
  if (!Number.isInteger(feePerRxCents) || feePerRxCents < 0) {
    return NextResponse.json({ error: "feePerRxCents must be a non-negative integer (the contract's per-Rx dispensing fee)." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const check = await client.query(
      `SELECT rx.id, rx.updated_at,
              EXISTS (SELECT 1 FROM clinical.pharmacy_payout_batch_items i
                       WHERE i.prescription_id = rx.id) AS already_batched
         FROM clinical.prescriptions rx
        WHERE rx.tenant_id = $1 AND rx.pharmacy_partner = $2
          AND rx.status = 'fulfilled' AND rx.id = ANY($3::uuid[])`,
      [MASTER_TENANT(), partner.pharmacyName, ids],
    )
    if (check.rows.length !== ids.length) {
      return { kind: "invalid" as const, error: "Every prescription must be one of this partner's fulfilled prescriptions." }
    }
    if (check.rows.some((r: any) => r.already_batched)) {
      return { kind: "invalid" as const, error: "One or more of these prescriptions is already in a payout batch." }
    }
    const dates = check.rows.map((r: any) => new Date(r.updated_at))
    const periodStart = new Date(Math.min(...dates.map((d: Date) => d.getTime())))
    const periodEnd = new Date(Math.max(...dates.map((d: Date) => d.getTime())))
    const totalCents = feePerRxCents * ids.length
    const batch = await client.query(
      `INSERT INTO clinical.pharmacy_payout_batches
         (tenant_id, pharmacy_profile_id, period_start, period_end,
          rx_count, fee_per_rx_cents, total_cents, external_ref, note,
          recorded_by)
       VALUES ($1, $2::uuid, $3::date, $4::date, $5, $6, $7, $8, $9, $10::uuid)
       RETURNING id, created_at`,
      [
        MASTER_TENANT(),
        partner.id,
        periodStart.toISOString().slice(0, 10),
        periodEnd.toISOString().slice(0, 10),
        ids.length,
        feePerRxCents,
        totalCents,
        body?.externalRef ? String(body.externalRef).trim() : null,
        body?.note ? String(body.note).trim() : null,
        user.authUserId,
      ],
    )
    const batchId = batch.rows[0].id
    for (const rxId of ids) {
      await client.query(
        `INSERT INTO clinical.pharmacy_payout_batch_items (batch_id, prescription_id)
         VALUES ($1::uuid, $2::uuid)`,
        [batchId, rxId],
      )
    }
    await client.query(
      `INSERT INTO clinical.pharmacy_audit_log
         (tenant_id, portal_user_id, action, prescription_id, reason)
       VALUES ($1, $2::uuid, 'prescription.payout_recorded', $3::uuid, $4)`,
      [
        MASTER_TENANT(),
        user.authUserId,
        ids[0],
        `Manual payout batch ${batchId}: ${ids.length} fulfilled Rx at ` +
          `${feePerRxCents} cents each, total ${totalCents} cents` +
          (body?.externalRef ? `, ref ${String(body.externalRef).trim()}` : "") +
          `.`,
      ],
    )
    return { kind: "ok" as const, batchId, rxCount: ids.length, totalCents }
  })
  if (!result) return UNAVAILABLE()
  if (result.kind === "not_partner") return NOT_PARTNER()
  if (result.kind === "invalid") {
    return NextResponse.json({ error: result.error }, { status: 409 })
  }
  return NextResponse.json({ ok: true, batchId: result.batchId, rxCount: result.rxCount, totalCents: result.totalCents })
}
