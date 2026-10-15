'use client'

// Step 8 — Referral fee schedule (Tree A). The marketplace's real
// published fee schedules (seller_fee_schedules via /api/seller/payments),
// read and acknowledged. The acknowledgment records which schedules
// were in front of the seller when they accepted them.

import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { fmtDollars, useSellerApi } from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  fees: Record<string, unknown>[]
}

export default function Step8Page() {
  const payments = useSellerApi<PaymentsData>("/api/seller/payments")
  const [ack, setAck] = useState(false)
  const fees = payments.data?.fees || []

  return (
    <OnboardingShell
      step={8}
      title="Referral fee schedule"
      description="The fees that apply when your products sell — per category, in writing, before you list anything."
      submitLabel="Acknowledge & continue"
      collectData={() => ({
        acknowledged: ack,
        schedule_ids: fees.map((f) => String(f.id)),
      })}
    >
      <div className="space-y-4">
        {payments.loading ? (
          <p className="text-sm text-muted-foreground">Loading the fee schedule…</p>
        ) : fees.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No fee schedules are published for your marketplace yet. When they are, they will be listed
            here and under Payments → Fees — and your acknowledgment will be recorded against them.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left">
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Referral fee</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {fees.map((f, i) => (
                  <tr key={String(f.id ?? i)}>
                    <td className="px-4 py-2.5 font-medium">{String(f.category_name || "All categories")}</td>
                    <td className="px-4 py-2.5 capitalize text-muted-foreground">{String(f.fee_type || "").replace(/_/g, " ")}</td>
                    <td className="px-4 py-2.5">
                      {(Number(f.rate ?? 0) * 100).toFixed(2)}%
                      {Number(f.flat_amount ?? 0) > 0 ? ` + ${fmtDollars(f.flat_amount)}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <label className="flex cursor-pointer items-start gap-3 rounded-md border p-4 hover:bg-muted/40">
          <Checkbox checked={ack} onCheckedChange={(v) => setAck(v === true)} className="mt-0.5" />
          <span className="text-sm">
            I have read the referral fee schedule and understand it applies to my sales from activation.
          </span>
        </label>
      </div>
    </OnboardingShell>
  )
}
