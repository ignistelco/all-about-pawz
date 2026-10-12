'use client'

import { Tag, Plus } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function PromotionsPage() {
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          disabled
          title="Available once promotions are supported"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground opacity-50"
        >
          <Plus className="h-4 w-4" />
          Create promotion
        </button>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Tag}
          title="No promotions"
          description="Run coupons, sale events, and promotional pricing for your listings here."
        />
      </div>
    </div>
  )
}
