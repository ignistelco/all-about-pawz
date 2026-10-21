"use client"

// Seller Profile — the seller's public record from the sellers row,
// edited through PATCH /api/seller/account (whitelisted fields:
// display name, legal name, phone, website). Identity facts (email,
// status, commission rate, tax id on file) render read-only from the
// same record — they are platform-controlled.

import { useEffect, useState } from "react"
import { CheckCircle2, Info, Loader2, User } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { PortalThemeSetting } from "@/components/pawz/settings/PortalThemeSetting"

type Seller = {
  display_name?: string | null
  legal_name?: string | null
  email?: string | null
  phone?: string | null
  website?: string | null
  status?: string | null
  slug?: string | null
  seller_type?: string | null
  commission_rate?: number | string | null
  tax_id_last4?: string | null
  approved_at?: string | null
}

export default function ProfilePage() {
  const [seller, setSeller] = useState<Seller | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ display_name: "", legal_name: "", phone: "", website: "" })
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/account", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Request failed"))))
      .then((data) => {
        if (cancelled) return
        const s: Seller = data.seller ?? {}
        setSeller(s)
        setForm({
          display_name: s.display_name ?? "",
          legal_name: s.legal_name ?? "",
          phone: s.phone ?? "",
          website: s.website ?? "",
        })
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Save failed")
      setSeller(d.seller)
      setNotice({ kind: "ok", text: "Profile saved — your changes are on your seller record." })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Save failed" })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading profile…
      </div>
    )
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const facts: [string, string][] = seller
    ? [
        ["Email", seller.email ?? "—"],
        ["Account status", seller.status ?? "—"],
        ["Storefront slug", seller.slug ?? "—"],
        ["Seller type", seller.seller_type ?? "—"],
        [
          "Commission rate",
          seller.commission_rate != null ? `${(Number(seller.commission_rate) * 100).toFixed(2)}%` : "—",
        ],
        ["Tax ID on file", seller.tax_id_last4 ? `••••${seller.tax_id_last4}` : "Not on file"],
      ]
    : []

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Seller Profile"
        description="How your business appears to buyers across All About Pawz."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        Your public shop page — banner, description, videos and lives — is managed under{" "}
        <a href="/seller/shop-page" className="underline">
          Shop page
        </a>
        .
      </p>
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Couldn't load your profile: {error}</span>
        </div>
      )}
      {notice && (
        <div
          className={`mb-4 flex items-start gap-2 rounded-md border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
          }`}
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <User className="h-8 w-8 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium">{form.display_name || "Your storefront"}</p>
            <p className="text-sm text-muted-foreground">
              Your storefront name and contact details, as buyers see them.
            </p>
          </div>
        </div>
        <div>
          <label htmlFor="display-name" className="mb-1 block text-sm font-medium">
            Display name
          </label>
          <input
            id="display-name"
            value={form.display_name}
            onChange={set("display_name")}
            placeholder="Your storefront name"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="legal-name" className="mb-1 block text-sm font-medium">
            Legal name
          </label>
          <input
            id="legal-name"
            value={form.legal_name}
            onChange={set("legal_name")}
            placeholder="Legal business name"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="phone" className="mb-1 block text-sm font-medium">
              Phone
            </label>
            <input
              id="phone"
              value={form.phone}
              onChange={set("phone")}
              placeholder="(555) 555-5555"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="website" className="mb-1 block text-sm font-medium">
              Website
            </label>
            <input
              id="website"
              value={form.website}
              onChange={set("website")}
              placeholder="https://…"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
        </div>
        {seller && (
          <div className="grid gap-3 rounded-md bg-muted/50 p-4 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <span className="text-muted-foreground">{k}</span>
                <span className="capitalize">{v}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
      {/* The account's own Appearance pick (portal color profile) — the
          same shared setting every portal's account surface carries;
          stored per auth user, applied by the shared shell. */}
      <div className="mt-6">
        <PortalThemeSetting />
      </div>
    </div>
  )
}
