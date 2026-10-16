'use client'

// Tax identity — the EIN/SSN tail on the seller record and the
// state of tax verification. The number itself is never stored in
// full and never shown — last four only, bank-style. Updates are
// filed through onboarding (Step 9), which re-verifies.

import Link from "next/link"
import { Landmark } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"

type TaxData = { taxIdLast4: string | null }

export default function TaxIdentityPage() {
  const { data, loading, error } = useSellerApi<TaxData>("/api/seller/tax")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Tax identity"
        description="The taxpayer identity the platform reports your income under."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : (
        <div className="max-w-xl rounded-xl border bg-card p-6">
          <span className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">Taxpayer identification number</h3>
          </span>
          {data.taxIdLast4 ? (
            <>
              <p className="mt-4 text-2xl font-bold tracking-widest">•••• •{data.taxIdLast4}</p>
              <p className="mt-2 text-sm text-muted-foreground">
                On file. Only the last four digits are ever stored or shown. If the number changes,
                re-file it in onboarding — the change goes through verification again before it takes effect.
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No tax ID on file yet. Add it in onboarding (Step 9 — Tax classifications) so the platform
              can report your income and issue your year-end documents.
            </p>
          )}
          <Link
            href="/seller/onboarding/wizard?step=9"
            className="mt-4 inline-flex rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            {data.taxIdLast4 ? "Update in onboarding" : "Add in onboarding"}
          </Link>
        </div>
      )}
    </div>
  )
}
