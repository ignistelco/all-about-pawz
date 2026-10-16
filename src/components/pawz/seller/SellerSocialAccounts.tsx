'use client'

import { useEffect, useState } from "react"
import { Link2, TriangleAlert } from "lucide-react"

// Connected accounts (social module) — the seller's linked platform
// accounts from GET /api/seller/social/accounts. Honest states: while the
// module store is unavailable the section says so; with no accounts it
// says none are connected yet. Nothing is faked.
type Account = {
  id: string
  platform: string
  display_name: string | null
  handle: string | null
  status: string
  access_status: string
  last_refresh_error: string | null
}

export function SellerSocialAccounts() {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [storeAvailable, setStoreAvailable] = useState<boolean | null>(null)

  useEffect(() => {
    let live = true
    fetch("/api/seller/social/accounts")
      .then((r) => r.json())
      .then((j) => {
        if (!live) return
        setStoreAvailable(Boolean(j.storeAvailable))
        setAccounts(Array.isArray(j.accounts) ? j.accounts : [])
      })
      .catch(() => {
        if (!live) return
        setStoreAvailable(false)
        setAccounts([])
      })
    return () => {
      live = false
    }
  }, [])

  return (
    <section aria-label="Connected social accounts" className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Link2 className="h-5 w-5" /> Connected accounts
      </h2>
      {accounts === null ? (
        <p className="text-sm text-muted-foreground">Loading your connected accounts…</p>
      ) : storeAvailable === false ? (
        <p className="text-sm text-muted-foreground">
          The publishing module store is not available yet, so connected accounts can&apos;t be shown.
        </p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No accounts connected yet. When you connect a platform, it will appear here and you&apos;ll be
          able to publish and schedule to it from this portal.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="capitalize">{a.platform}</span>
              <span>{a.display_name ?? a.handle ?? "—"}</span>
              {a.access_status === "refresh_failed" ? (
                <span className="inline-flex items-center gap-1 text-red-700">
                  <TriangleAlert className="h-3.5 w-3.5" /> Token refresh failed — reconnect
                </span>
              ) : (
                <span className="text-muted-foreground">{a.status}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
