"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  LayoutDashboard,
  Wallet,
  FileText,
  Banknote,
  Percent,
  CreditCard,
  ReceiptText,
} from "lucide-react"

const TABS = [
  { id: "overview", label: "Overview", href: "/seller/payments/overview", icon: LayoutDashboard },
  { id: "wallet", label: "Wallet", href: "/seller/payments/wallet", icon: Wallet },
  { id: "statements", label: "Statements", href: "/seller/payments/statements", icon: FileText },
  { id: "payouts", label: "Payouts", href: "/seller/payments/payouts", icon: Banknote },
  { id: "fees", label: "Fees", href: "/seller/payments/fees", icon: Percent },
  { id: "methods", label: "Methods", href: "/seller/payments/methods", icon: CreditCard },
  { id: "tax-docs", label: "Tax Docs", href: "/seller/payments/tax-docs", icon: ReceiptText },
]

export default function PaymentsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Payments"
      description="Track your balance, payouts, fees, and tax documents."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
