"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  Gauge,
  PackageX,
  PackageSearch,
  ThumbsDown,
  Truck,
  MapPin,
  Route,
} from "lucide-react"

const TABS = [
  { id: "overview", label: "Overview", href: "/seller/performance/overview", icon: Gauge },
  { id: "return-rate", label: "Return Rate", href: "/seller/performance/return-rate", icon: PackageX },
  { id: "inr-rate", label: "INR Rate", href: "/seller/performance/inr-rate", icon: PackageSearch },
  { id: "negative-feedback", label: "Negative Feedback", href: "/seller/performance/negative-feedback", icon: ThumbsDown },
  { id: "late-shipment", label: "Late Shipment", href: "/seller/performance/late-shipment", icon: Truck },
  { id: "carrier", label: "Carrier", href: "/seller/performance/carrier", icon: Route },
  { id: "regional", label: "Regional", href: "/seller/performance/regional", icon: MapPin },
]

export default function PerformanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Performance"
      description="Account health and the metrics that keep your seller status in good standing."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
