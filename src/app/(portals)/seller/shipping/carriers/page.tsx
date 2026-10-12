'use client'

import { Loader2, Building2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

export default function CarriersPage() {
  const { data, loading, error } = useShippingData()

  return (
    <div>
      <SellerPageHeader
        title="Carrier accounts"
        description="Carriers connected to buy labels and sync tracking."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load carriers: {error}</p>
      ) : data.carriers.length === 0 ? (
        <SellerEmptyState
          icon={Building2}
          title="No carrier accounts connected"
          description={
            data.tables.carrier_accounts
              ? "Connect a carrier to buy shipping labels at your negotiated rates and sync tracking automatically."
              : "The carrier_accounts table isn't wired yet, so carrier connections can't be managed. Once it's connected, you'll link your USPS, UPS, FedEx, and other accounts here."
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.carriers.map((c: any, i: number) => (
            <div key={i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">{field(c, "carrier_name", "carrier", "name")}</p>
              <p className="mt-1 text-sm capitalize text-muted-foreground">
                {field(c, "status").replace(/_/g, " ")}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
