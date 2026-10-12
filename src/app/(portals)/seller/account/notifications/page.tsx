"use client"

import { useState } from "react"
import { Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

const CHANNELS = [
  { id: "email", label: "Email", description: "Send notifications to your account email address." },
  { id: "sms", label: "SMS", description: "Send urgent alerts to your phone number." },
  { id: "push", label: "Push", description: "Browser push notifications while signed in." },
]

export default function AccountNotificationsPage() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>({
    email: true,
    sms: false,
    push: false,
  })
  const [saved, setSaved] = useState(false)

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Notification Channels"
        description="Control how All About Pawz reaches you."
      />
      <div className="rounded-xl border bg-card">
        <ul className="divide-y">
          {CHANNELS.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-medium">{c.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{c.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled[c.id]}
                aria-label={c.label}
                onClick={() => {
                  setEnabled((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                  setSaved(false)
                }}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  enabled[c.id] ? "bg-primary" : "bg-muted"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    enabled[c.id] ? "left-[22px]" : "left-0.5"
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
            Save channels
          </button>
          {saved && (
            <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              Channel syncing isn't wired yet — choices above are kept on this device only. To manage per-event preferences, see Communication → Notifications.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
