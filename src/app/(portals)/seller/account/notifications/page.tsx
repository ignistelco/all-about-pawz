'use client'

// Notification Channels — how the platform actually reaches this
// seller, from the seller's real record: platform notifications land
// in the portal feed (and the bell count in the shell), account email
// is the sellers-row email of record, and SMS uses the phone on file
// when one exists. The previous version rendered channel toggles that
// saved nothing; there is no seller notification-preferences store in
// the schema, so this page reports the true channels instead of
// pretending to control them.

import Link from "next/link"
import { Bell, Mail, MessageSquareText } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { SellerShellData } from "@/lib/sellers/nav"

interface NotificationsData {
  unread: number
  notifications: Record<string, unknown>[]
}

export default function AccountNotificationsPage() {
  const shell = useSellerApi<SellerShellData>("/api/seller/shell")
  const notif = useSellerApi<NotificationsData>("/api/seller/notifications")

  if (shell.loading) return <SellerLoading label="Loading your notification channels…" />

  const seller = shell.data?.seller
  const channels = [
    {
      icon: Bell,
      label: "In-portal notifications",
      detail:
        "Fee changes, policy updates, payout events, and governance outcomes are delivered to your notification feed.",
      state: `${notif.data?.unread ?? 0} unread`,
      href: "/seller/communication/notifications",
    },
    {
      icon: Mail,
      label: "Email",
      detail: "Sent to the account email on your seller record.",
      state: seller?.email ? String(seller.email) : "No email on file",
    },
    {
      icon: MessageSquareText,
      label: "SMS",
      detail: "Urgent alerts (for example suspension notices) use the phone number on your record.",
      state: "Managed in Contact",
    },
  ]

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Notification Channels"
        description="How All About Pawz reaches you — from your seller record."
      />
      <div className="rounded-xl border bg-card">
        <ul className="divide-y">
          {channels.map((c) => (
            <li key={c.label} className="flex items-center justify-between gap-4 p-5">
              <div className="flex items-start gap-3">
                <c.icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="font-medium">{c.label}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
                </div>
              </div>
              {c.href ? (
                <Link href={c.href} className="shrink-0 text-sm font-medium text-primary hover:underline">
                  {c.state}
                </Link>
              ) : (
                <span className="shrink-0 text-sm text-muted-foreground">{c.state}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        Update your email or phone in{" "}
        <Link href="/seller/account/contact" className="font-medium text-primary hover:underline">
          Contact
        </Link>{" "}
        — the channels above follow your record automatically.
      </p>
    </div>
  )
}
