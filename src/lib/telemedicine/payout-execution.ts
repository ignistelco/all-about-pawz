import Stripe from "stripe"
import { postBalancedJournalEntry } from "@/lib/accounting/journal"
import { emitEvent } from "@/lib/events/envelope"
import { PayoutExecutionError, payoutModeGate } from "@/lib/payments/execution-gate"
import { resolveVetConnectState } from "@/lib/telemedicine/connect"
import { writeTelemedAudit } from "@/lib/telemedicine/audit"

// ---------------------------------------------------------------------------
// TELEMEDICINE VET PAYOUT EXECUTION (§17.3) — the release leg for
// telemed_vet_payouts, built to the SELLER PAYOUT EXECUTOR'S DISCIPLINE
// (src/lib/sellers/payout-execution.ts). Owner ruling, 2026-10-16:
// telemedicine money execution is Stripe Connect Express, THE SAME
// RAIL AS SELLERS — it is not a separate gated system. The §20.5
// e-signature item concerns consult DOCUMENT signing; it is untouched
// by this ruling and this module, and it no longer gates payout
// execution (the earlier signature-boundary refusal that stopped every
// execution here is removed on the owner's word: the money model is
// decided).
//
// The rail: consultation_payments carries the §8/§17.1 split;
// telemed_vet_payouts records one payout per succeeded charge with the
// delay window (3/5/7, recorded per payout) and the Case freeze lock
// (§17, lib/telemedicine/payouts.ts — the state machine that schedules
// and guards these rows). This module executes a due release for real:
//
//   1. PREFLIGHT (no writes, fail-closed): the payout is 'scheduled'
//      and due; a frozen payout REFUSES (the Case lock — the freeze
//      must lift through §17's acts first); the vet's Connect account
//      resolves (telemedicine/connect.ts — the vet stripe-accounts
//      store first, the roster seat as fallback) with payouts enabled;
//      both GL accounts resolve in the tenant's chart; and the shared
//      mode gate allows execution (test mode, or live only
//      production-side with PAYOUT_EXECUTION_LIVE=enabled).
//   2. TRANSFER: stripe.transfers.create of the recorded amount_cents
//      to the vet's connected account — the post-collection form of
//      the destination-charge model, exactly the seller leg. Funds sit
//      in the platform balance; the transfer is the pass-through, and
//      the account's own payout schedule carries them to the vet's bank.
//   3. LEDGER (one pg transaction): the balanced GL entry (Dr telemed
//      vet payable / Cr cash — the payout extinguishes the payable the
//      charge's recorded split accrued), the payout row → 'released'
//      with released_at + stripe_payout_id + journal_entry_id, the
//      m3.payout.completed event on the outbox, and the telemed audit
//      row. There is no vet wallet store in the designed schema; the
//      payout record itself is the payable record, so no wallet leg
//      exists to debit — inventing one would be parallel money code.
//
// THE STORE'S SCHEMA: the §17 estate (sessions, payments, payouts'
// writer/reader of record in payouts.ts) lives in the clinical schema;
// the platform-rails migration record (20261092's sibling 20261062)
// describes the same store in public. Both records cannot be probed
// while the database is unreachable, so the executor RESOLVES the
// store's schema from information_schema at runtime (clinical first —
// the operative estate) instead of hardcoding either claim. The
// provenance columns (journal_entry_id / execution_error, migration
// 20261119) are used when present; the journal entry posts regardless,
// and its id rides the event + audit when the column is not there yet.
//
// REPAIR: if the transfer succeeded but the ledger transaction failed,
// the payout keeps status 'scheduled' with the transfer id (and the
// failure, when the column exists) recorded. Re-executing detects that
// state and completes ONLY the ledger leg — a second transfer is
// never created. No payout is ever marked released without a real
// Stripe transfer behind it.
// ---------------------------------------------------------------------------

export const TELEMED_VET_PAYABLE_GL_ACCOUNT = "2110"
export const PLATFORM_CASH_GL_ACCOUNT = "1000"

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>
}

export interface StripeTransferClient {
  transfers: { create: (params: Record<string, unknown>) => Promise<{ id: string }> }
}

let _stripe: Stripe | null = null
function defaultStripe(): StripeTransferClient {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return _stripe as unknown as StripeTransferClient
}

interface PayoutStore {
  /** Schema-qualified store name, e.g. "clinical.telemed_vet_payouts". */
  qualified: string
  schema: "clinical" | "public"
  /** journal_entry_id / execution_error present (migration 20261119). */
  hasProvenance: boolean
}

let _storeCache: PayoutStore | null = null

async function resolvePayoutStore(client: PgClient): Promise<PayoutStore> {
  if (_storeCache) return _storeCache
  const { rows } = await client.query(
    `SELECT table_schema FROM information_schema.tables
      WHERE table_name = 'telemed_vet_payouts'
        AND table_schema IN ('clinical', 'public')`,
  )
  const schemas = new Set(rows.map((r: any) => String(r.table_schema)))
  const schema: "clinical" | "public" | null = schemas.has("clinical")
    ? "clinical"
    : schemas.has("public")
      ? "public"
      : null
  if (!schema) {
    throw new PayoutExecutionError(
      "STORE_MISSING",
      "The telemed vet payout store (telemed_vet_payouts) exists in neither the clinical nor the public schema — its migration has not been applied, so no payout can execute.",
    )
  }
  const { rows: cols } = await client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'telemed_vet_payouts'
        AND column_name IN ('journal_entry_id', 'execution_error')`,
    [schema],
  )
  const store: PayoutStore = {
    qualified: `${schema}.telemed_vet_payouts`,
    schema,
    hasProvenance: cols.length >= 2,
  }
  _storeCache = store
  return store
}

export interface TelemedPayoutExecutionResult {
  payoutId: string
  vetId: string
  amountCents: number
  transferId: string
  journalEntryId: string
  mode: "test" | "live"
  repairedLedgerOnly: boolean
}

export async function executeTelemedVetPayout(
  client: PgClient,
  tenant: string,
  payoutId: string,
  opts: {
    actorId?: string | null
    ipAddress?: string | null
    userAgent?: string | null
    stripe?: StripeTransferClient
  } = {},
): Promise<TelemedPayoutExecutionResult> {
  const gate = payoutModeGate()
  if (!gate.allowed) throw new PayoutExecutionError("MODE_GATE", gate.reason || "Payout execution is not allowed in this environment")
  const mode = gate.mode as "test" | "live"
  const stripe = opts.stripe ?? defaultStripe()

  const store = await resolvePayoutStore(client)

  // ---- load the payout -----------------------------------------------------
  const { rows } = await client.query(
    `SELECT id::text AS id, vet_id::text AS vet_id, payment_id::text AS payment_id,
            session_id::text AS session_id, amount_cents, currency, status,
            scheduled_release_at, frozen_at, stripe_payout_id
       FROM ${store.qualified}
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [tenant, payoutId],
  )
  const payout = rows[0]
  if (!payout) throw new PayoutExecutionError("NOT_FOUND", "Telemed vet payout not found in this tenant")
  if (payout.status === "released") {
    throw new PayoutExecutionError("ALREADY_RELEASED", "Payout is already released — execution is idempotent by refusal, never by double transfer")
  }
  if (payout.status === "frozen" || payout.frozen_at) {
    throw new PayoutExecutionError("FROZEN", "Payout is frozen by an open Case — the decided model's lock. The Case must resolve (unfreeze, through the §17 desk) before any release can execute")
  }
  if (payout.status !== "scheduled") {
    throw new PayoutExecutionError("NOT_SCHEDULED", `Payout is "${payout.status}"; only a scheduled payout can execute`)
  }
  if (new Date(payout.scheduled_release_at).getTime() > Date.now()) {
    throw new PayoutExecutionError("NOT_DUE", `Payout releases at ${payout.scheduled_release_at} — the delay window has not lapsed`)
  }
  const amountCents = Number(payout.amount_cents)
  if (!(amountCents > 0)) throw new PayoutExecutionError("BAD_AMOUNT", "Payout amount must be positive")
  const vetId = String(payout.vet_id)
  const currency = (String(payout.currency || "USD").trim().toLowerCase() || "usd")
  const existingTransferId = (payout.stripe_payout_id as string | null) || null

  // ---- preflight: destination + GL -----------------------------------------
  const connect = await resolveVetConnectState(client as any, tenant, vetId)
  if (!connect.stripeAccountId) {
    throw new PayoutExecutionError("NO_CONNECT_ACCOUNT", "Vet has no Stripe Connect account on file — onboarding (§1.8 payout setup) must complete before a payout can execute")
  }
  if (!existingTransferId && connect.seat === "store" && !connect.payoutsEnabled) {
    throw new PayoutExecutionError("PAYOUTS_NOT_ENABLED", "The vet's connected account does not have payouts_enabled — Stripe has not cleared it for disbursement")
  }

  const { rows: glRows } = await client.query(
    `SELECT code FROM public.acct_chart_of_accounts
      WHERE tenant_id = $1 AND code = ANY($2) AND is_active IS NOT FALSE`,
    [tenant, [TELEMED_VET_PAYABLE_GL_ACCOUNT, PLATFORM_CASH_GL_ACCOUNT]],
  )
  const glCodes = new Set(glRows.map((r: any) => String(r.code)))
  for (const code of [TELEMED_VET_PAYABLE_GL_ACCOUNT, PLATFORM_CASH_GL_ACCOUNT]) {
    if (!glCodes.has(code)) {
      throw new PayoutExecutionError("GL_ACCOUNT_MISSING", `Tenant chart of accounts has no active GL account ${code} — the payout cannot tie to the books, so it does not execute`)
    }
  }

  // ---- transfer (skipped on the repair path) --------------------------------
  let transferId = existingTransferId
  if (!transferId) {
    const transfer = await stripe.transfers.create({
      amount: amountCents,
      currency,
      destination: connect.stripeAccountId,
      transfer_group: `telemed_payout_${payoutId}`,
      description: `Telemed vet payout ${payoutId}`,
      metadata: {
        payout_id: payoutId,
        vet_id: vetId,
        tenant_id: tenant,
        payment_id: String(payout.payment_id),
        session_id: String(payout.session_id),
        kind: "telemed_vet_payout",
      },
    })
    transferId = transfer.id
  }

  // ---- ledger transaction ----------------------------------------------------
  const query = (text: string, params?: unknown[]) => client.query(text, params)
  const amountDollars = amountCents / 100
  try {
    await client.query("BEGIN")

    const journalEntryId = await postBalancedJournalEntry(query as any, tenant, {
      source: "vendor_payment",
      sourceId: payoutId,
      reference: "telemed_vet_payout",
      memo: `Telemed vet payout ${payoutId} executed — Stripe transfer ${transferId} (${mode} mode)`,
      lines: [
        { accountCode: TELEMED_VET_PAYABLE_GL_ACCOUNT, debit: amountDollars, credit: 0, memo: "Telemed vet payable extinguished" },
        { accountCode: PLATFORM_CASH_GL_ACCOUNT, debit: 0, credit: amountDollars, memo: `Cash out via Stripe Connect transfer ${transferId}` },
      ],
    })

    const provenanceSet = store.hasProvenance
      ? `, journal_entry_id = $4::uuid, executed_at = now(), execution_error = NULL`
      : ``
    const { rows: upd } = await client.query(
      `UPDATE ${store.qualified}
          SET status = 'released', released_at = now(), stripe_payout_id = $3${provenanceSet}
        WHERE tenant_id = $1 AND id = $2::uuid AND status = 'scheduled' AND frozen_at IS NULL
        RETURNING id`,
      store.hasProvenance
        ? [tenant, payoutId, transferId, journalEntryId]
        : [tenant, payoutId, transferId],
    )
    if (!upd.length) throw new PayoutExecutionError("RACE", "Payout state changed under execution — the ledger leg rolled back; the transfer id is recorded for reconciliation")

    await emitEvent(client as any, {
      type: "m3.payout.completed",
      producedBy: "M3",
      tenantId: tenant,
      subjectType: "payout",
      subjectId: payoutId,
      actorId: opts.actorId ?? null,
      actorRole: opts.actorId ? "admin" : "system",
      data: {
        kind: "telemed_vet",
        vet_id: vetId,
        session_id: String(payout.session_id),
        payment_id: String(payout.payment_id),
        amount_cents: amountCents,
        stripe_transfer_id: transferId,
        journal_entry_id: journalEntryId,
        mode,
      },
    })

    await writeTelemedAudit(client as any, {
      tenantId: tenant,
      actorId: opts.actorId ?? null,
      actorType: "admin",
      action: "payout.released",
      consultationSessionId: String(payout.session_id),
      reason: "Telemed vet payout executed via Stripe Connect (seller-rail discipline)",
      details: {
        payoutId,
        vetId,
        amountCents,
        stripeTransferId: transferId,
        journalEntryId,
        mode,
        repairedLedgerOnly: Boolean(existingTransferId),
      },
      ipAddress: opts.ipAddress ?? null,
      userAgent: opts.userAgent ?? null,
    })

    await client.query("COMMIT")
    return {
      payoutId,
      vetId,
      amountCents,
      transferId,
      journalEntryId,
      mode,
      repairedLedgerOnly: Boolean(existingTransferId),
    }
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {})
    // Preserve the transfer id for the repair path — the money moved at
    // Stripe; the record must say so even though the payout is NOT
    // released. A re-execution completes only the ledger leg.
    const errSet = store.hasProvenance ? `, execution_error = $4` : ``
    await client.query(
      `UPDATE ${store.qualified}
          SET stripe_payout_id = COALESCE(stripe_payout_id, $3)${errSet}
        WHERE tenant_id = $1 AND id = $2::uuid AND status = 'scheduled'`,
      store.hasProvenance
        ? [tenant, payoutId, transferId, `transfer ${transferId} created; ledger leg failed: ${e instanceof Error ? e.message : String(e)}`]
        : [tenant, payoutId, transferId],
    ).catch(() => {})
    throw e
  }
}
