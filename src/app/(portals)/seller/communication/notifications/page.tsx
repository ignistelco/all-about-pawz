"use client"

import { useState } from "react"
import { Bell, History, Info } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

const PREFERENCES = [
  { id: "order-events", label: "Order events", description: "New orders, cancellations, and status changes." },
  { id: "buyer-messages", label: "Buyer messages", description: "New messages and replies in your inbox." },
  { id: "performance", label: "Performance alerts", description: "Account health warnings and metric changes." },
  { id: "policy", label: "Policy updates", description: "New or changed marketplace policies." },
  { id: "promotions", label: "Promotions & campaigns", description: "Advertising credits, deals events, and offers." },
]

export default function NotificationsPage() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>(
    Object.fromEntries(PREFERENCES.map((p) => [p.id, true]))
  )
  const [saved, setSaved] = useState(false)

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="Notifications"
        description="Choose which events notify you, and review recent notifications."
      />

      <div className="rounded-xl border bg-card">
        <div className="border-b p-5">
          <h2 className="font-semibold">Preferences</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Notifications are sent to the email address on your account.
          </p>
        </div>
        <ul className="divide-y">
          {PREFERENCES.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-medium">{p.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{p.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled[p.id]}
                aria-label={p.label}
                onClick={() => {
                  setEnabled((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                  setSaved(false)
                }}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  enabled[p.id] ? "bg-primary" : "bg-muted"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    enabled[p.id] ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t p-5">
          <button
            type="button"
            onClick={() => setSaved(true)}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Save preferences
          </button>
          {saved && (
            <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              Preference syncing to your account isn't wired yet — choices above are kept on this device only.
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-6">
        <h2 className="mb-2 flex items-center gap-2 font-semibold">
          <History className="h-4 w-4" /> Recent notifications
        </h2>
        <SellerEmptyState
          icon={Bell}
          title="No notifications yet"
          description="Your notification history will appear here."
        />
      </div>
    </div>
  )
}
