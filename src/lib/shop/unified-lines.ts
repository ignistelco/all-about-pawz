import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

// ============================================================================
// Unified order lines — §19.3 (build-list B7.4): a consult and a
// prescription fill ride the ONE shop checkout alongside (or instead
// of) the commerce cart. Prices are resolved server-side from the
// records themselves, never from the client:
//   - consult      → the fee stamped on the consultation session at
//                    booking (gross_consult_fee_cents), refused when a
//                    succeeded charge already exists for the session.
//   - prescription → the chosen pharmacy partner's live published
//                    quote for that medication (clinical.
//                    pharmacy_price_quotes, the §19.2 store), refused
//                    when the partner has not quoted it.
// Settlement rides the Stripe webhook: on payment it records +
// succeeds the consult charge through telemedicine/billing's own
// writers and marks the prescription paid + routed to the partner.
// ============================================================================

export interface UnifiedLineRequest {
  kind: "consult" | "prescription"
  id: string
  pharmacyProfileId?: string
}

export interface ResolvedUnifiedLine {
  kind: "consult" | "prescription"
  refId: string
  name: string
  amountCents: number
  pharmacyProfileId?: string
  pharmacyName?: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function resolveUnifiedLines(
  crmCustomerId: string | null,
  requests: UnifiedLineRequest[],
): Promise<
  | { ok: true; lines: ResolvedUnifiedLine[]; totalCents: number }
  | { ok: false; error: string; status: number }
> {
  if (!crmCustomerId) {
    return { ok: false, error: "Your customer profile is required to check out a consult or prescription.", status: 400 }
  }
  if (requests.length > 10) return { ok: false, error: "Too many consult/prescription lines.", status: 400 }
  const out = await withPg(async (client) => {
    const lines: ResolvedUnifiedLine[] = []
    for (const reqLine of requests) {
      if (!UUID_RE.test(reqLine.id || "")) {
        return { ok: false as const, error: "A consult or prescription line was not recognized.", status: 400 }
      }
      if (reqLine.kind === "consult") {
        const { rows } = await client.query(
          `SELECT s.id, s.status, s.gross_consult_fee_cents, p.name AS pet_name,
                  cp.status AS charge_status
             FROM clinical.consultation_sessions s
             LEFT JOIN public.crm_pets p ON p.id = s.pet_id
             LEFT JOIN clinical.consultation_payments cp ON cp.session_id = s.id
            WHERE s.tenant_id = $1 AND s.id = $2::uuid AND s.client_id = $3::uuid`,
          [TENANT_ID(), reqLine.id, crmCustomerId],
        )
        const s = rows[0]
        if (!s) return { ok: false as const, error: "That consult is not on your account.", status: 404 }
        if (s.status === "cancelled" || s.status === "no_show" || s.status === "failed") {
          return { ok: false as const, error: "That consult can no longer be checked out.", status: 409 }
        }
        if (s.charge_status === "succeeded") {
          return { ok: false as const, error: "That consult is already paid.", status: 409 }
        }
        const fee = Number(s.gross_consult_fee_cents)
        if (!Number.isFinite(fee) || fee <= 0) {
          return { ok: false as const, error: "That consult has no fee to check out.", status: 409 }
        }
        lines.push({
          kind: "consult",
          refId: String(s.id),
          name: `Veterinary consult${s.pet_name ? ` — ${s.pet_name}` : ""}`,
          amountCents: Math.round(fee),
        })
      } else {
        if (!reqLine.pharmacyProfileId || !UUID_RE.test(reqLine.pharmacyProfileId)) {
          return { ok: false as const, error: "Choose the pharmacy whose published price you want to pay.", status: 400 }
        }
        const { rows } = await client.query(
          `SELECT rx.id, rx.medication_name, rx.strength, rx.pharmacy_status
             FROM clinical.prescriptions rx
             JOIN clinical.consultation_sessions s ON s.id = rx.session_id
            WHERE s.tenant_id = $1 AND rx.id = $2::uuid AND s.client_id = $3::uuid`,
          [TENANT_ID(), reqLine.id, crmCustomerId],
        )
        const rx = rows[0]
        if (!rx) return { ok: false as const, error: "That prescription is not on your account.", status: 404 }
        if (rx.pharmacy_status === "paid" || rx.pharmacy_status === "filled" || rx.pharmacy_status === "shipped") {
          return { ok: false as const, error: "That prescription is already paid for.", status: 409 }
        }
        const quotes = await client.query(
          `SELECT q.price_cents, p.pharmacy_name
             FROM clinical.pharmacy_price_quotes q
             JOIN clinical.pharmacy_profiles p ON p.id = q.pharmacy_profile_id
            WHERE q.tenant_id = $1 AND q.pharmacy_profile_id = $2::uuid
              AND lower(q.medication_name) = lower($3)
              AND (q.expires_at IS NULL OR q.expires_at > now())
            ORDER BY q.quoted_at DESC LIMIT 1`,
          [TENANT_ID(), reqLine.pharmacyProfileId, rx.medication_name],
        )
        const q = quotes.rows[0]
        if (!q) {
          return {
            ok: false as const,
            error: "That pharmacy has not published a price for this prescription yet.",
            status: 409,
          }
        }
        lines.push({
          kind: "prescription",
          refId: String(rx.id),
          name: `Prescription — ${rx.medication_name}${rx.strength ? ` ${rx.strength}` : ""} (${q.pharmacy_name || "pharmacy"})`,
          amountCents: Math.round(Number(q.price_cents)),
          pharmacyProfileId: reqLine.pharmacyProfileId,
          pharmacyName: q.pharmacy_name || null,
        })
      }
    }
    return { ok: true as const, lines }
  }).catch(() => null)
  if (!out) return { ok: false, error: "Checkout is unavailable right now.", status: 503 }
  if (!out.ok) return out
  return {
    ok: true,
    lines: out.lines,
    totalCents: out.lines.reduce((sum, l) => sum + l.amountCents, 0),
  }
}
