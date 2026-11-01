'use client'

// Payout methods — the seller's real payment methods on file
// (seller_payment_methods). Two writes live here, both recorded
// through POST /api/seller/payments:
//   · "Set as default" (H.5) — makes an existing active method the
//     default payout destination.
//   · the bank form (H.6) — replaces the payout bank account; only
//     the last four digits are ever stored, and the new account
//     becomes the default (the same record the onboarding bank step
//     writes — that wizard step still posts against pre-rename
//     columns and errors; this page is the working path, flagged in
//     the payments API route).
// The page lists what's on file per type and which one is default.

import { useState } from "react"
import Link from "next/link"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerConnectPanel } from "@/components/pawz/seller/SellerConnectPanel"
import { CreditCard, Landmark, Wallet as WalletIcon, Plus, BadgeCheck, Loader2 } from "lucide-react"
import {
  SellerLoading,
  SellerLoadError,
  fmtDate,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  methods: Record<string, unknown>[]
}

const SECTIONS = [
  {
    id: "bank",
    match: ["bank", "ach", "bank_account"],
    icon: Landmark,
    name: "ACH / Bank Account",
    desc: "Direct bank transfers are the standard payout method. Funds typically arrive 1–3 business days after a payout is issued.",
  },
  {
    id: "card",
    match: ["card", "credit_card", "debit", "debit_card", "credit"],
    icon: CreditCard,
    name: "Card",
    desc: "A card on file for charges the platform makes to you. Payouts are never sent to a card — payouts go to your bank account.",
  },
  {
    id: "paypal",
    match: ["paypal"],
    icon: WalletIcon,
    name: "PayPal",
    desc: "PayPal payouts aren't available on this marketplace. A PayPal record can be kept on file, but it receives nothing — payouts go to your bank account.",
  },
]

export default function MethodsPage() {
  const { data, loading, error, reload } = useSellerApi<PaymentsData>("/api/seller/payments")
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showBankForm, setShowBankForm] = useState(false)
  const [bankName, setBankName] = useState("")
  const [accountLast4, setAccountLast4] = useState("")
  const [bankBusy, setBankBusy] = useState(false)

  if (loading) return <SellerLoading label="Loading payout methods…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  // seller_payment_methods stores the kind in method_type (with brand) —
  // there are no type/label columns, so reading those (the previous
  // version) filed every real method under "Other" with a generic name.
  const methodKind = (m: Record<string, unknown>) =>
    String(m.method_type || m.type || "").toLowerCase()
  const forSection = (match: string[]) =>
    data.methods.filter((m) => match.includes(methodKind(m)))
  const other = data.methods.filter(
    (m) => !SECTIONS.some((s) => s.match.includes(methodKind(m))),
  )

  const setDefault = async (m: Record<string, unknown>) => {
    setBusyId(String(m.id))
    setNotice(null)
    setActionError(null)
    try {
      await sellerPost("/api/seller/payments", { action: "set_default_method", method_id: String(m.id) })
      setNotice("Default payout method updated.")
      reload()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "That change didn't go through.")
    } finally {
      setBusyId(null)
    }
  }

  const saveBank = async () => {
    setBankBusy(true)
    setNotice(null)
    setActionError(null)
    try {
      await sellerPost("/api/seller/payments", {
        action: "update_bank",
        bank_name: bankName.trim(),
        account_last4: accountLast4.trim(),
      })
      setNotice("Bank account updated — it is now your default payout method.")
      setShowBankForm(false)
      setBankName("")
      setAccountLast4("")
      reload()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The bank update didn't go through.")
    } finally {
      setBankBusy(false)
    }
  }

  // Only a bank record can be the payout destination — the default
  // badge and the Set-as-default action render for bank rows only
  // (the payments API enforces the same rule server-side). Card and
  // PayPal rows are records on file; they never present as payout
  // methods (census G.6/G.8).
  const MethodRow = ({ m }: { m: Record<string, unknown> }) => {
    const isBank = /bank|ach/.test(methodKind(m))
    return (
    <div className="flex items-center justify-between px-6 py-4">
      <div>
        <p className="font-medium capitalize">
          {String(m.label || m.method_type || m.type || "Payment method").replace(/_/g, " ")}
          {m.brand ? <span className="normal-case"> · {String(m.brand)}</span> : null}
          {m.last4 ? <span className="text-muted-foreground"> ····{String(m.last4)}</span> : null}
        </p>
        <p className="text-sm text-muted-foreground">Added {fmtDate(m.created_at)}</p>
      </div>
      {isBank && m.is_default ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
          <BadgeCheck className="h-3.5 w-3.5" /> Default
        </span>
      ) : isBank && String(m.status || "active") === "active" ? (
        <button
          type="button"
          onClick={() => setDefault(m)}
          disabled={busyId === String(m.id)}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          {busyId === String(m.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Set as default
        </button>
      ) : !isBank ? (
        <span className="text-xs text-muted-foreground">On file — not a payout destination</span>
      ) : null}
    </div>
    )
  }

  const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

  return (
    <div>
      <SellerPageHeader
        title="Payment Methods"
        description="How you receive payouts. At least one payout method is required."
      />
      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {actionError && <p className="mb-4 text-sm text-destructive">{actionError}</p>}
      <div className="mb-6">
        <SellerConnectPanel returnTo="methods" />
      </div>
      <div className="space-y-6">
        {SECTIONS.map((section) => {
          const rows = forSection(section.match)
          return (
            <section key={section.id} id={section.id} className="rounded-xl border bg-card">
              <div className="flex items-center justify-between border-b px-6 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
                    <section.icon className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <h2 className="font-semibold">{section.name}</h2>
                </div>
                {section.id === "bank" && (
                  <button
                    type="button"
                    onClick={() => setShowBankForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    <Plus className="h-4 w-4" /> {rows.length > 0 ? "Update bank account" : "Add bank account"}
                  </button>
                )}
              </div>
              {section.id === "bank" && showBankForm && (
                <div className="border-b px-6 py-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-muted-foreground">Bank name</span>
                      <input
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. First National Bank"
                        className={inputCls}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-muted-foreground">Account last four digits</span>
                      <input
                        value={accountLast4}
                        onChange={(e) => setAccountLast4(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
                        placeholder="1234"
                        inputMode="numeric"
                        className={inputCls}
                      />
                    </label>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Only the last four digits are stored — never the full account number. The new
                    account becomes your default payout method.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={saveBank}
                      disabled={bankBusy || !bankName.trim() || accountLast4.length !== 4}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                      {bankBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Save bank account
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBankForm(false)}
                      className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {rows.length === 0 ? (
                <div className="px-6 py-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    No {section.name.toLowerCase()} methods on file.
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{section.desc}</p>
                </div>
              ) : (
                <div className="divide-y">{rows.map((m) => <MethodRow key={String(m.id)} m={m} />)}</div>
              )}
            </section>
          )
        })}
        {other.length > 0 && (
          <section className="rounded-xl border bg-card">
            <div className="border-b px-6 py-4">
              <h2 className="font-semibold">Other methods</h2>
            </div>
            <div className="divide-y">{other.map((m) => <MethodRow key={String(m.id)} m={m} />)}</div>
          </section>
        )}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        The methods below are your payout methods of record — bank accounts are stored by their
        last four digits only, and &ldquo;Set as default&rdquo; chooses which record a payout is
        booked against. The payout itself is sent to your connected Stripe account (above):
        to change the bank Stripe actually pays, update it in the Stripe Connect panel or use{" "}
        <Link href="/seller/onboarding/wizard?step=3" className="font-medium text-primary hover:underline">
          Bank Info in onboarding
        </Link>
        .
      </p>
    </div>
  )
}
