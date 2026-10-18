// Policies — the marketplace policies that govern sellers (the §2.3
// seller governance set). Reading is code (owner ruling 2026-10-18):
// this server component renders the policy list from the compiled
// document library (librarySellerPolicies()) — bodies are never fetched
// from the database at runtime. The seller_policies ROWS remain the
// acceptance ledger: the PolicyAcceptance island matches bundle policies
// to ledger rows BY SLUG to show acceptance state at the row's current
// version, and accepting POSTs {policy_id} to /api/seller/policies,
// writing the seller_policy_acceptances row the admin side reads —
// recorded, never a local checkbox that evaporates.

import { ScrollText } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { DocumentBody } from "@/components/documents/document-body"
import {
  PolicyAcceptance,
  PolicyAcceptanceProvider,
} from "@/components/pawz/seller/PolicyAcceptance"
import { librarySellerPolicies } from "@/lib/library/reading"

export default function PoliciesPage() {
  const policies = librarySellerPolicies()

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Policies"
        description="The marketplace policies that govern your seller account, and your acceptance of each."
      />
      <PolicyAcceptanceProvider>
        {policies.length === 0 ? (
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={ScrollText}
              title="No policies published yet"
              description="Marketplace policies published by the platform will appear here for your review and acceptance. None have been published yet."
            />
          </div>
        ) : (
          <div className="space-y-3">
            {policies.map((p) => (
              <div key={p.slug} className="rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{p.title}</h3>
                  {p.sellerPolicy ? (
                    <>
                      <Badge variant="secondary">{p.sellerPolicy.category}</Badge>
                      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {p.sellerPolicy.layer}
                      </span>
                    </>
                  ) : null}
                  <PolicyAcceptance slug={p.slug} title={p.title} />
                </div>
                {p.body ? (
                  <div className="mt-3">
                    <DocumentBody body={p.body} tone="portal" />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </PolicyAcceptanceProvider>
    </div>
  )
}
