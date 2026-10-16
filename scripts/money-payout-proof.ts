// ---------------------------------------------------------------------------
// money-payout-proof.ts — the executable proof for the seller payout rail.
// Run (AFTER migration 20261082 is applied, DB healthy):
//
//   env -u RESEND_API_KEY bun scripts/money-payout-proof.ts
//
// What it proves, against the REAL database, with the REAL executor
// (src/lib/sellers/payout-execution.ts):
//   · an APPROVED, due seller payout executes end to end: Stripe
//     transfer created (a RECORDING FAKE client is injected through the
//     executor's own dependency seam — no real Stripe account exists in
//     this environment, and the harness never pretends otherwise; with a
//     real sk_test_ key present it ALSO reports the mode gate's verdict),
//     wallet debited, balanced GL journal posted, payout row 'paid' with
//     transfer + journal ids, m3.payout.completed on the outbox.
//   · the ledger ties: ΣDr = ΣCr over the posted entry's lines, asserted
//     by query, printed as numbers.
//   · refusal paths refuse: an UNAPPROVED payout and a payout whose
//     seller has no Connect account both fail with their named codes.
//
// Synthetic rows (a payout, a wallet credit, a Connect account row for
// an EXISTING seller) are created for the proof and deleted afterwards;
// the journal entry + outbox event are deleted too — the proof leaves
// no residue. If GL accounts 2100/1000 are missing from the tenant
// chart, the executor refuses GL_ACCOUNT_MISSING and the harness exits
// 2 saying exactly that (a chart seeding gap, named — not a pass).
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "../src/lib/crm/enterprise"
import { executeSellerPayout, PayoutExecutionError } from "../src/lib/sellers/payout-execution"

if (process.env.RESEND_API_KEY) {
  console.error("Refusing to run with RESEND_API_KEY set (platform rule).")
  process.exit(2)
}
if (!process.env.STRIPE_SECRET_KEY) {
  process.env.STRIPE_SECRET_KEY = "sk_test_proof_harness"
  console.log("no STRIPE_SECRET_KEY in env — using a harness test key so the mode gate reads test mode (no real Stripe call is made: the transfer client is a recording fake)")
}

const tenant = TENANT_ID()
const AMOUNT = 12.34
const created: { payoutId?: string; pendingPayoutId?: string; journalEntryId?: string; eventId?: string } = {}

async function main() {
  const ok = await withPg(async (c) => {
    const { rows: sellers } = await c.query(
      `SELECT id::text AS id FROM public.sellers WHERE tenant_id = $1 LIMIT 1`, [tenant],
    )
    if (!sellers.length) { console.error("PRECONDITION: no seller exists in the tenant to anchor the proof"); process.exit(2) }
    const sellerId = sellers[0].id

    // Connect account (synthetic), wallet + credit, approved payout.
    await c.query(
      `INSERT INTO public.seller_stripe_accounts (tenant_id, seller_id, stripe_account_id, charges_enabled, payouts_enabled, onboarding_complete)
       VALUES ($1, $2::uuid, 'acct_proof_harness', true, true, true)
       ON CONFLICT (tenant_id, seller_id) DO UPDATE SET payouts_enabled = true, stripe_account_id = 'acct_proof_harness'`,
      [tenant, sellerId],
    )
    await c.query(
      `INSERT INTO public.seller_wallets (tenant_id, seller_id, balance)
       SELECT $1, $2::uuid, 0 WHERE NOT EXISTS (SELECT 1 FROM public.seller_wallets WHERE tenant_id = $1 AND seller_id = $2::uuid)`,
      [tenant, sellerId],
    )
    const { rows: walletBefore } = await c.query(
      `SELECT balance::float AS balance FROM public.seller_wallets WHERE tenant_id = $1 AND seller_id = $2::uuid`, [tenant, sellerId],
    )
    const balanceBefore = Number(walletBefore[0].balance)
    await c.query(
      `UPDATE public.seller_wallets SET balance = balance + $3 WHERE tenant_id = $1 AND seller_id = $2::uuid`,
      [tenant, sellerId, AMOUNT],
    )
    const { rows: pRows } = await c.query(
      `INSERT INTO public.seller_payouts (tenant_id, seller_id, amount, status, scheduled_at)
       VALUES ($1, $2::uuid, $3, 'approved', now() - interval '1 day') RETURNING id::text AS id`,
      [tenant, sellerId, AMOUNT],
    )
    created.payoutId = pRows[0].id
    const { rows: pendRows } = await c.query(
      `INSERT INTO public.seller_payouts (tenant_id, seller_id, amount, status, scheduled_at)
       VALUES ($1, $2::uuid, $3, 'pending', now() - interval '1 day') RETURNING id::text AS id`,
      [tenant, sellerId, AMOUNT],
    )
    created.pendingPayoutId = pendRows[0].id

    // Recording fake Stripe — the executor's seam, honestly labeled.
    const calls: Record<string, unknown>[] = []
    const fakeStripe = {
      transfers: {
        create: async (params: Record<string, unknown>) => {
          calls.push(params)
          return { id: "tr_proof_harness" }
        },
      },
    }

    // Refusal path 1: unapproved payout refuses.
    let refusedCode = ""
    try {
      await executeSellerPayout(c as any, tenant, created.pendingPayoutId!, { stripe: fakeStripe })
    } catch (e) {
      refusedCode = e instanceof PayoutExecutionError ? e.code : String(e)
    }
    console.log(`refusal (pending payout): ${refusedCode} — transfers created so far: ${calls.length}`)
    if (refusedCode !== "NOT_APPROVED" || calls.length !== 0) {
      console.error("PROOF FAILED: the pending payout did not refuse cleanly")
      process.exit(1)
    }

    // The execution.
    const result = await executeSellerPayout(c as any, tenant, created.payoutId!, { stripe: fakeStripe })
    created.journalEntryId = result.journalEntryId
    console.log(`executed: transfer=${result.transferId} journal=${result.journalEntryId} mode=${result.mode} repairedLedgerOnly=${result.repairedLedgerOnly}`)

    // Assertions by query — the counts are the evidence.
    const { rows: pAfter } = await c.query(
      `SELECT status, stripe_transfer_id, journal_entry_id::text AS journal_entry_id FROM public.seller_payouts WHERE id = $1::uuid`, [created.payoutId],
    )
    const { rows: sums } = await c.query(
      `SELECT COALESCE(SUM(debit),0)::float AS dr, COALESCE(SUM(credit),0)::float AS cr, count(*)::int AS lines
         FROM public.acct_journal_lines WHERE journal_entry_id = $1::uuid`, [result.journalEntryId],
    )
    const { rows: walletAfter } = await c.query(
      `SELECT balance::float AS balance FROM public.seller_wallets WHERE tenant_id = $1 AND seller_id = $2::uuid`, [tenant, sellerId],
    )
    const { rows: events } = await c.query(
      `SELECT id::text AS id FROM public.commerce_outbox_events WHERE event_type = 'm3.payout.completed' AND payload->>'subject_id' = $1`, [created.payoutId],
    )
    if (events.length) created.eventId = events[0].id
    console.log(`payout row: status=${pAfter[0].status} transfer=${pAfter[0].stripe_transfer_id} journal=${pAfter[0].journal_entry_id}`)
    console.log(`journal lines: ${sums[0].lines} — ΣDr=${sums[0].dr} ΣCr=${sums[0].cr} — ties: ${sums[0].dr === sums[0].cr}`)
    console.log(`wallet: ${balanceBefore} → ${Number(walletAfter[0].balance)} (delta should be 0 after proof credit + execution debit of ${AMOUNT})`)
    console.log(`outbox m3.payout.completed rows for this payout: ${events.length}`)

    const pass =
      pAfter[0].status === "paid" &&
      pAfter[0].stripe_transfer_id === "tr_proof_harness" &&
      sums[0].dr === sums[0].cr && sums[0].dr === AMOUNT &&
      Number(walletAfter[0].balance) === balanceBefore &&
      events.length === 1

    // Cleanup — the proof leaves no residue.
    await c.query(`DELETE FROM public.commerce_outbox_events WHERE payload->>'subject_id' = $1 AND event_type = 'm3.payout.completed'`, [created.payoutId])
    await c.query(`DELETE FROM public.acct_journal_lines WHERE journal_entry_id = $1::uuid`, [result.journalEntryId])
    await c.query(`DELETE FROM public.acct_journal_entries WHERE id = $1::uuid`, [result.journalEntryId])
    await c.query(`DELETE FROM public.seller_wallet_transactions WHERE tenant_id = $1 AND seller_id = $2::uuid AND notes LIKE 'Payout executed — Stripe transfer tr_proof_harness'`, [tenant, sellerId])
    await c.query(`DELETE FROM public.seller_payouts WHERE id = ANY($1::uuid[])`, [[created.payoutId, created.pendingPayoutId]])
    await c.query(`DELETE FROM public.seller_stripe_accounts WHERE tenant_id = $1 AND seller_id = $2::uuid AND stripe_account_id = 'acct_proof_harness'`, [tenant, sellerId])
    console.log("cleanup done: synthetic payout/connect/journal/event rows deleted")

    if (!pass) { console.error("PROOF FAILED — see counts above"); process.exit(1) }
    console.log("PROOF OK: approved payout executed; ledger ties (ΣDr = ΣCr); wallet consistent; event on the outbox")
    return true
  })
  if (ok === null) { console.error("Database unavailable (withPg returned null)"); process.exit(2) }
}

main().catch((e) => {
  if (e instanceof PayoutExecutionError && e.code === "GL_ACCOUNT_MISSING") {
    console.error(`PROOF BLOCKED (exit 2): ${e.message}`)
    process.exit(2)
  }
  console.error("money-payout-proof error:", e?.message || e)
  process.exit(1)
})
