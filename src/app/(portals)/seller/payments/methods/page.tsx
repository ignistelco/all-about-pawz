'use client'

// Payout methods — the seller's real payment methods on file
// (seller_payment_methods). Bank methods are added through the
// onboarding bank step, which stores only the account's last four
// digits; this page lists what's on file per type and which one is the
// default payout destination.

import Link from "next/link"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { CreditCard, Landmark, Wallet as WalletIcon, Plus, BadgeCheck } from "lucide-react"
import {
  SellerLoading,
  SellerLoadError,
  fmtDate,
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
    desc: "Receive payouts to a debit or credit card on file. Useful for quick access to funds and as a backup payout method.",
  },
  {
    id: "paypal",
    match: ["paypal"],
    icon: WalletIcon,
    name: "PayPal",
    desc: "Receive payouts to your linked PayPal account for fast, flexible access to your earnings.",
  },
]

export default function MethodsPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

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

  const MethodRow = ({ m }: { m: Record<string, unknown> }) => (
    <div className="flex items-center justify-between px-6 py-4">
      <div>
        <p className="font-medium capitalize">
          {String(m.label || m.method_type || m.type || "Payment method").replace(/_/g, " ")}
          {m.brand ? <span className="normal-case"> · {String(m.brand)}</span> : null}
          {m.last4 ? <span className="text-muted-foreground"> ····{String(m.last4)}</span> : null}
        </p>
        <p className="text-sm text-muted-foreground">Added {fmtDate(m.created_at)}</p>
      </div>
      {m.is_default ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
          <BadgeCheck className="h-3.5 w-3.5" /> Default
        </span>
      ) : null}
    </div>
  )

  return (
    <div>
      <SellerPageHeader
        title="Payment Methods"
        description="How you receive payouts. At least one payout method is required."
      />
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
                  <Link
                    href="/seller/onboarding/wizard?step=3"
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    <Plus className="h-4 w-4" /> Add bank account
                  </Link>
                )}
              </div>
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
        Bank accounts are stored by their last four digits only. To change your default payout
        method, add the new account in Bank Info — it becomes the default — or contact Seller Support.
      </p>
    </div>
  )
}
