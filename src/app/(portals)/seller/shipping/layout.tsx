'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Package, Building2, Tag, Gauge, AlertTriangle, CalendarCheck, MapPin } from "lucide-react"

const tabs = [
  { id: "templates", label: "Templates", href: "/seller/shipping/templates", icon: Package },
  { id: "carriers", label: "Carriers", href: "/seller/shipping/carriers", icon: Building2 },
  { id: "labels", label: "Labels", href: "/seller/shipping/labels", icon: Tag },
  { id: "return-address", label: "Return Address", href: "/seller/shipping/return-address", icon: MapPin },
  { id: "performance", label: "Performance", href: "/seller/shipping/performance", icon: Gauge },
  { id: "exceptions", label: "Exceptions", href: "/seller/shipping/exceptions", icon: AlertTriangle },
  { id: "promises", label: "Delivery Promises", href: "/seller/shipping/delivery-promises", icon: CalendarCheck },
]

export default function ShippingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Shipping"
      description="Set up shipping templates, connect carriers, and track delivery performance."
      tabs={tabs}
    >
      {children}
    </SellerSectionShell>
  )
}
