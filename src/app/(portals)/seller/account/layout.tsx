"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  User,
  Building2,
  Phone,
  Users,
  Bell,
  ShieldCheck,
  HeartPulse,
  FileCheck2,
  Repeat,
  Globe2,
} from "lucide-react"

const TABS = [
  { id: "profile", label: "Profile", href: "/seller/account/profile", icon: User },
  { id: "company-info", label: "Company Info", href: "/seller/account/company-info", icon: Building2 },
  { id: "contact", label: "Contact", href: "/seller/account/contact", icon: Phone },
  { id: "users", label: "Users", href: "/seller/account/users", icon: Users },
  { id: "notifications", label: "Notifications", href: "/seller/account/notifications", icon: Bell },
  { id: "markets-favorites", label: "Markets & Favorites", href: "/seller/account/markets-favorites", icon: Globe2 },
  { id: "security", label: "Security", href: "/seller/account/security", icon: ShieldCheck },
  { id: "health-compliance", label: "Health Compliance", href: "/seller/account/health-compliance", icon: HeartPulse },
  { id: "policy-acceptances", label: "Policy Acceptances", href: "/seller/account/policy-acceptances", icon: FileCheck2 },
  { id: "subscriptions", label: "My Subscriptions", href: "/seller/account/subscriptions", icon: Repeat },
]

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Account"
      description="Your seller profile, company details, team, security, and compliance."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
