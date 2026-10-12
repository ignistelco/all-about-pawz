'use client'

import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { BarChart3, DollarSign, ShoppingCart, Package } from "lucide-react"

const KPIS = [
  { icon: DollarSign, label: "Revenue", hint: "Total sales in the selected period." },
  { icon: ShoppingCart, label: "Orders", hint: "Number of orders in the selected period." },
  { icon: Package, label: "Units sold", hint: "Units shipped in the selected period." },
]

export default function SalesPage() {
  return (
    <div>
      <SellerPageHeader
        title="Sales Analytics"
        description="Track revenue, orders, and units over time."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {KPIS.map((kpi) => (
          <div key={kpi.label} className="rounded-xl border bg-card p-6">
            <div className="flex items-center gap-2">
              <kpi.icon className="h-4 w-4 text-muted-foreground" />
              <p className="text-sm font-medium text-muted-foreground">{kpi.label}</p>
            </div>
            <p className="mt-2 text-3xl font-bold tracking-tight">—</p>
            <p className="mt-2 text-sm text-muted-foreground">{kpi.hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-xl border bg-card">
        <div className="border-b px-6 py-4">
          <h2 className="font-semibold">Sales over time</h2>
        </div>
        <SellerEmptyState
          icon={BarChart3}
          title="No sales data to chart yet"
          description="The sales chart will appear here once the analytics pipeline is connected and your orders start flowing in. KPIs and the trend line above will update automatically."
        />
      </div>
    </div>
  )
}
