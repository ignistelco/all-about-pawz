'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Inbox, Truck, Clock, XCircle } from "lucide-react"

const tabs = [
  { id: "inbox", label: "Inbox", href: "/seller/orders/inbox", icon: Inbox },
  { id: "unshipped", label: "Unshipped", href: "/seller/orders/unshipped", icon: Truck },
  { id: "late", label: "Late", href: "/seller/orders/late", icon: Clock },
  { id: "cancelled", label: "Cancelled", href: "/seller/orders/cancelled", icon: XCircle },
]

export default function OrdersLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Orders"
      description="Manage your incoming orders — acknowledge, ship, and track fulfillment."
      tabs={tabs}
    >
      {children}
    </SellerSectionShell>
  )
}
