'use client'

import { Loader2, BarChart3 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData } from "../_components/useReturnsData"

export default function ReturnInsightsPage() {
  const { data, loading, error } = useReturnsData()

  return (
    <div>
      <SellerPageHeader
        title="Return insights"
        description="Understand why customers return your products."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load insights: {error}</p>
      ) : (
        <SellerEmptyState
          icon={BarChart3}
          title="No return analytics yet"
          description="Return-reason analytics need a history of return requests to work from. Once customers start returning items and the return_requests table is wired, you'll see breakdowns by reason, product, and trend over time here."
        />
      )}
    </div>
  )
}
