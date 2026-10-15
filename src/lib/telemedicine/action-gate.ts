import "server-only"
import type pg from "pg"

// ============================================================================
// telemedicine/action-gate.ts — the portal ACTION-PERMISSION gate for the
// telemedicine working surfaces (the grant model the /vet shell's layout
// documents: portal_action_permissions rows, assigned per portal user in
// Admin → Settings → Users, gate actions inside surfaces).
//
// DEFAULT POSTURE (the tree's, per the owner's portal spec): a vet may
// REVIEW LEADS and WRITE CASE NOTES natively — those are the first
// granted actions on a vet account. Starting a telemedicine session,
// issuing a prescription, forwarding a prescription, and viewing full
// patient history require an explicit admin grant. Pharmacy actions are
// HIPAA-strict: viewing patient history and forwarding a prescription
// require an explicit grant; the operational queue actions (view the
// queue, dispense, refill, contact prescriber) are native to the
// partner's staff accounts.
//
// An explicit is_allowed = true grants; an explicit is_allowed = false
// denies — either way the recorded row wins over the default. No row →
// the default posture above decides. Deny-by-default would brick every
// account provisioned before the grant system existed (grants are
// assigned by an admin after provisioning, exactly like module grants
// on the /vet shell); grant-required-by-default for the sensitive keys
// keeps the tree's named gates real from the first account.
// ============================================================================

const VET_DEFAULT_ALLOW = new Set(["vet.review_lead", "vet.write_case_notes"])

const PHARMACY_DEFAULT_ALLOW = new Set([
  "pharmacy.view_prescription",
  "pharmacy.dispense",
  "pharmacy.refill",
  "pharmacy.contact_prescriber",
])

async function recordedDecision(
  client: pg.Client,
  authUserId: string,
  actionKey: string,
): Promise<boolean | null> {
  const res = await client.query(
    `SELECT pap.is_allowed
       FROM public.portal_action_permissions pap
       JOIN public.portal_users pu ON pu.id = pap.portal_user_id
      WHERE pu.user_id = $1::uuid AND pap.action_key = $2`,
    [authUserId, actionKey],
  )
  if (res.rows.length === 0) return null
  // Any explicit grant wins; otherwise the recorded rows deny.
  return res.rows.some((r) => r.is_allowed === true)
}

/** Vet action gate — see the posture note above. */
export async function vetActionAllowed(
  client: pg.Client,
  authUserId: string | null | undefined,
  actionKey: string,
): Promise<boolean> {
  if (!authUserId) return false
  const recorded = await recordedDecision(client, authUserId, actionKey)
  if (recorded !== null) return recorded
  return VET_DEFAULT_ALLOW.has(actionKey)
}

/** Pharmacy action gate — HIPAA-strict defaults, see the note above. */
export async function pharmacyActionAllowed(
  client: pg.Client,
  authUserId: string | null | undefined,
  actionKey: string,
): Promise<boolean> {
  if (!authUserId) return false
  const recorded = await recordedDecision(client, authUserId, actionKey)
  if (recorded !== null) return recorded
  return PHARMACY_DEFAULT_ALLOW.has(actionKey)
}
