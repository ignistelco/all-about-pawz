"use client"

import { useEffect, useState } from "react"
import { Info, Loader2, User } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

type Seller = {
  display_name?: string | null
  legal_name?: string | null
  email?: string | null
  phone?: string | null
  website?: string | null
  status?: string | null
}

export default function ProfilePage() {
  const [seller, setSeller] = useState<Seller | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState("")
  const [description, setDescription] = useState("")
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/me")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Request failed"))))
      .then((data) => {
        if (cancelled) return
        const s: Seller = data.seller ?? {}
        setSeller(s)
        setDisplayName(s.display_name ?? "")
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load profile")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // No PUT endpoint on /api/seller/me yet — keep it honest.
    setNotice("Profile saving isn't wired to an API yet. Your changes are kept on this page only.")
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading profile…
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Seller Profile"
        description="How your business appears to buyers across All About Pawz."
      />
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Couldn't load your profile: {error}</span>
        </div>
      )}
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <User className="h-8 w-8 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium">Logo</p>
            <p className="text-sm text-muted-foreground">Logo upload isn't available yet.</p>
          </div>
        </div>
        <div>
          <label htmlFor="display-name" className="mb-1 block text-sm font-medium">
            Display name
          </label>
          <input
            id="display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your storefront name"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="profile-description" className="mb-1 block text-sm font-medium">
            Description
          </label>
          <textarea
            id="profile-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="Tell buyers what makes your shop special…"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        {seller && (
          <div className="grid gap-3 rounded-md bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Email</span>
              <span>{seller.email ?? "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Account status</span>
              <span className="capitalize">{seller.status ?? "—"}</span>
            </div>
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Save profile
          </button>
        </div>
      </form>
    </div>
  )
}
