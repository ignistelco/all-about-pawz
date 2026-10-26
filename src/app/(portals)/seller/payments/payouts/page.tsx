'use client'

// Payouts — the seller's real payout record (seller_payouts, data-graph
// E1): every payout the platform scheduled or sent, with its status and
// the payout method it went to. The seller can also REQUEST a payout
// here (H.2): the request is recorded as a 'pending' seller_payouts row
// against the wallet's available balance (net of what open payouts
// already commit) and enters the same platform review queue as
// accrual-scheduled payouts — nothing is marked paid by the request.

import { useState } from "react"
import Link from "next/link"
import { Banknote, Landmark, Loader2, ShieldAlert } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  fmtDollars,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  wallet: Record<string, unknown> | null
  payouts: Record<string, unknown>[]
  methods: Record<string, unknown>[]
  disputes: Record<string, unknown>[]
  connect: {
    stripeAccountId: string | null
    chargesEnabled: boolean
    payoutsEnabled: boolean
    onboardingComplete: boolean
  } | null
}

const OPEN_PAYOUT_STATUSES = ["pending", "approved", "on_hold"]
const CLOSED_DISPUTE_STATUSES = ["released", "refunded", "reversed", "closed", "won", "lost"]

export default function PayoutsPage() {
  const { data, loading, error, reload } = useSellerApi<PaymentsData>("/api/seller/payments")
  const [amount, setAmount] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading payouts…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const methodLabel = (id: unknown) => {
    const m = data.methods.find((x) => String(x.id) === String(id))
    if (!m) return "—"
    // seller_payment_methods carries method_type + brand (no label/type
    // columns) — read the real fields, with the legacy names as fallback.
    const kind = String(m.label || m.method_type || m.type || "Method").replace(/_/g, " ")
    const brand = m.brand ? ` ${String(m.brand)}` : ""
    return `${kind}${brand}${m.last4 ? ` ····${String(m.last4)}` : ""}`
  }

  const balance = data.wallet ? Number(data.wallet.balance) || 0 : 0
  const committed = data.payouts
    .filter((p) => OPEN_PAYOUT_STATUSES.includes(String(p.status || "").toLowerCase()))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  const available = Math.round((balance - committed) * 100) / 100

  const openDisputes = (data.disputes || []).filter(
    (d) => !CLOSED_DISPUTE_STATUSES.includes(String(d.status || "open").toLowerCase()),
  )

  const requestPayout = async () => {
    setBusy(true)
    setNotice(null)
    setRequestError(null)
    try {
      const out = (await sellerPost("/api/seller/payments", {
        action: "request_payout",
        amount: amount.trim() ? Number(amount) : undefined,
      })) as { payout: Record<string, unknown>; delayDays: number | null }
      setNotice(
        `Payout of ${fmtDollars(out.payout.amount)} requested — it's pending platform review` +
          (out.payout.scheduled_at
            ? ` and scheduled for ${fmtDate(out.payout.scheduled_at)}.`
            : ". Its schedule date is set once your payout timing is confirmed."),
      )
      setAmount("")
      reload()
    } catch (e) {
      setRequestError(e instanceof Error ? e.message : "The payout request didn't go through.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Payouts"
        description="Money sent from your seller wallet to your connected Stripe payout account."
        actionLabel="Manage payout methods"
        actionHref="/seller/payments/methods"
      />

      {data.connect && !data.connect.payoutsEnabled && (
        <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Landmark className="h-5 w-5 shrink-0" />
          <span>
            {!data.connect.stripeAccountId ? (
              <>
                <strong>Your payout account isn&apos;t connected yet.</strong> Payouts are sent
                to your connected Stripe account — an approved payout can&apos;t be sent until
                you connect one.{" "}
              </>
            ) : (
              <>
                <strong>Your Stripe payout account setup isn&apos;t finished.</strong> Approved
                payouts stay queued until Stripe enables payouts on your account.{" "}
              </>
            )}
            <Link href="/seller/payments/methods" className="font-medium underline">
              {data.connect.stripeAccountId ? "Finish payout setup" : "Connect your payout account"}
            </Link>
          </span>
        </div>
      )}

      <div className="mb-6 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Request a payout</h2>
        {!data.wallet ? (
          <p className="mt-1 text-sm text-muted-foreground">
            You don&apos;t have a seller wallet yet — it&apos;s created when your first sale settles.
            Once it holds a balance, you can request a payout here.
          </p>
        ) : available <= 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Available balance {fmtDollars(balance)}
            {committed > 0 ? <> — {fmtDollars(committed)} is already committed to open payouts below</> : null}.
            There&apos;s nothing further to request right now; new settled earnings will appear here as
            they accrue.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              {fmtDollars(available)} is available to request
              {committed > 0 ? <> (wallet balance {fmtDollars(balance)} minus {fmtDollars(committed)} already committed to open payouts)</> : null}.
              A request enters platform review as a pending payout; approved payouts are sent to your
              connected Stripe payout account after your payout-delay window.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Amount (USD)</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={available}
                  value={amount}
                  placeholder={available.toFixed(2)}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-40 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>
              <button
                type="button"
                onClick={requestPayout}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
                Request payout
              </button>
              <span className="text-sm text-muted-foreground">Leave the amount blank to request the full {fmtDollars(available)}.</span>
            </div>
          </>
        )}
        {requestError && <p className="mt-3 text-sm text-destructive">{requestError}</p>}
        {notice && <p className="mt-3 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      </div>

      {openDisputes.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>
            <strong>{openDisputes.length} open payment dispute{openDisputes.length === 1 ? "" : "s"}</strong>{" "}
            (chargebacks) on your orders need your evidence.{" "}
            <Link href="/seller/returns/disputes" className="font-medium underline">
              Review and respond
            </Link>
          </span>
        </div>
      )}

      {data.payouts.length > 0 && (
        <p className="mb-4 text-sm">
          <a href="/api/seller/payments/export?kind=payouts" className="font-medium text-primary hover:underline">
            Export payouts as CSV
          </a>
        </p>
      )}
      <SellerTable
        rows={data.payouts}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Banknote}
              title="No payouts yet"
              description="Payouts are scheduled from your settled wallet balance. When the platform sends one, it will appear here with its amount, status, and destination."
            />
          </div>
        }
        columns={[
          { header: "Scheduled", cell: (p) => fmtDate(p.scheduled_at || p.created_at) },
          { header: "Amount", cell: (p) => <span className="font-medium">{fmtDollars(p.amount)}</span> },
          { header: "Status", cell: (p) => <StatusPill value={p.status} /> },
          { header: "Method", cell: (p) => methodLabel(p.payout_method_id) },
          { header: "Paid", cell: (p) => fmtDate(p.paid_at) },
        ]}
      />
    </div>
  )
}
