'use client'

// Notifications — the seller's real notification feed
// (seller_notifications). Unread items can be marked read one by one
// or all at once; rows with a link jump to the surface they belong
// to. Channel reporting lives on Settings → Notifications — there is
// no separate preference store to toggle here.

import { Bell, CheckCheck, ExternalLink } from "lucide-react"
import Link from "next/link"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, field, fmtDateTime, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type NotifData = {
  notifications: Record<string, unknown>[]
  unread: number
}

export default function NotificationsPage() {
  const { data, loading, error, reload } = useSellerApi<NotifData>("/api/seller/notifications")

  const mark = async (body: Record<string, unknown>) => {
    try {
      await sellerPost("/api/seller/notifications", body)
    } catch {
      // reload below shows the server state either way
    }
    reload()
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Notifications"
        description="Policy changes, payout updates, order alerts, and everything the platform sends to your seller account."
      />

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.notifications.length === 0 ? (
        <SellerEmptyState
          icon={Bell}
          title="No notifications"
          description="Nothing yet. Policy changes, payout updates, review decisions, and order alerts will land here as they happen."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {data.unread} unread of {data.notifications.length}
            </p>
            {data.unread > 0 && (
              <button
                type="button"
                onClick={() => mark({ all: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                <CheckCheck className="h-4 w-4" /> Mark all read
              </button>
            )}
          </div>
          <div className="divide-y rounded-xl border bg-card">
            {data.notifications.map((n) => {
              const unread = n.is_read !== true
              const link = typeof n.link === "string" && n.link ? n.link : null
              return (
                <div key={String(n.id)} className={`flex items-start gap-3 px-5 py-4 ${unread ? "bg-primary/5" : ""}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${unread ? "bg-primary" : "bg-muted-foreground/30"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{field(n, "title") || "Notification"}</p>
                    {field(n, "body") && <p className="mt-0.5 text-sm text-muted-foreground">{field(n, "body")}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {(field(n, "notification_type") || "").replace(/_/g, " ")} · {fmtDateTime(n.created_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {link && (
                      <Link
                        href={link}
                        className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {unread && (
                      <button
                        type="button"
                        onClick={() => mark({ id: n.id })}
                        className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
