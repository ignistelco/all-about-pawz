"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Inbox, MessagesSquare, Bell, LifeBuoy, MailPlus } from "lucide-react"

const TABS = [
  { id: "inbox", label: "Inbox", href: "/seller/communication/inbox", icon: Inbox },
  { id: "templates", label: "Templates", href: "/seller/communication/templates", icon: MailPlus },
  { id: "forum", label: "Forum", href: "/seller/communication/forum/threads", icon: MessagesSquare },
  { id: "notifications", label: "Notifications", href: "/seller/communication/notifications", icon: Bell },
  { id: "support", label: "Support", href: "/seller/communication/support", icon: LifeBuoy },
]

export default function CommunicationLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Communication"
      description="Buyer messages, the seller community forum, and notification preferences."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
