'use client'

// Customer Favorites — the featured-placement surface (census D.7 /
// SH.4). This is the consumer the onboarding Step 5 preferences never
// had: the placements, primary categories, and tagline a seller files
// at Step 5 (or edits under Account → Markets & favorites) are read
// AND written here, against the same store (seller_onboarding_state
// step-5 via /api/seller/account/onboarding-settings) — and the
// seller's live catalog standing (listing count, active count, and
// listing-quality health from /api/seller/products) is shown beside
// them, because placement on this marketplace is merit-based: those
// are the signals that exist today, named as what they are. No
// favorites counts are shown — customers' favorites are not a stored
// signal the platform can report, so none is invented.

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowLeft, Star } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError,
  SellerLoading,
  field,
  fmtCents,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

const PLACEMENTS = [
  { id: "homepage", label: "Homepage carousel", detail: "Rotating featured products on the storefront" },
  { id: "category", label: "Category spotlight", detail: "Top placement in your best categories" },
  { id: "deals", label: "Deals & promotions", detail: "Eligible for sale events and coupon pages" },
  { id: "email", label: "Email newsletters", detail: "Consideration for curated customer emails" },
]

const CATEGORIES = ["Dog food", "Dog toys", "Cat food", "Cat toys", "Grooming", "Health & wellness", "Accessories"]

interface SettingsData {
  step5: { placements?: string[]; primary_categories?: string[]; tagline?: string } | null
  step7: { regions?: string[] } | null
}

type ProductsData = { products: Record<string, unknown>[] }

export default function Page() {
  const settings = useSellerApi<SettingsData>("/api/seller/account/onboarding-settings")
  const products = useSellerApi<ProductsData>("/api/seller/products")
  const [placements, setPlacements] = useState<Record<string, boolean>>({})
  const [categories, setCategories] = useState<Record<string, boolean>>({})
  const [tagline, setTagline] = useState("")
  const [hydrated, setHydrated] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)

  useEffect(() => {
    if (!settings.data || hydrated) return
    const toMap = (arr?: string[]) =>
      Object.fromEntries((arr ?? []).map((v) => [v, true])) as Record<string, boolean>
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlacements(toMap(settings.data.step5?.placements))
    setCategories(toMap(settings.data.step5?.primary_categories))
    setTagline(settings.data.step5?.tagline ?? "")
    setHydrated(true)
  }, [settings.data, hydrated])

  const picked = (m: Record<string, boolean>) =>
    Object.entries(m).filter(([, v]) => v).map(([k]) => k)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await sellerPost("/api/seller/account/onboarding-settings", {
        step: "step-5",
        data: {
          placements: picked(placements),
          primary_categories: picked(categories),
          tagline: tagline.trim(),
        },
      })
      setNotice({ kind: "ok", text: "Your featured-placement preferences are saved — they are the same record your onboarding Step 5 and account settings read." })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to save preferences" })
    } finally {
      setSaving(false)
    }
  }

  const toggle =
    (setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>, id: string) =>
    (value: boolean | "indeterminate") =>
      setter((s) => ({ ...s, [id]: value === true }))

  const listings = products.data?.products ?? []
  const activeCount = listings.filter((p) => p.active !== false).length
  const scored = listings
    .map((p) => ({ p, score: typeof p.health_score === "number" ? p.health_score : null }))
    .filter((x) => x.score !== null) as { p: Record<string, unknown>; score: number }[]
  const avgHealth =
    scored.length > 0 ? scored.reduce((a, x) => a + x.score, 0) / scored.length : null
  const topListings = [...scored].sort((a, b) => b.score - a.score).slice(0, 5)

  if (settings.loading) return <SellerLoading label="Loading your featured-placement preferences…" />
  if (settings.error || !settings.data)
    return <SellerLoadError error={settings.error || "Failed to load"} />

  return (
    <div>
      <Link
        href="/seller/analytics/success-hub"
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Success Hub
      </Link>
      <SellerPageHeader
        title="Customer Favorites"
        description="Your featured-placement preferences — the record onboarding Step 5 files — and the live catalog standing placement is earned from."
      />

      {notice && (
        <p
          className={cn(
            "mb-4 rounded-md px-4 py-2 text-sm",
            notice.kind === "ok" ? "bg-muted" : "bg-destructive/10 text-destructive",
          )}
        >
          {notice.text}
        </p>
      )}

      <form onSubmit={save} className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Featured placement interests</h3>
          {PLACEMENTS.map((p) => (
            <label
              key={p.id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors",
                placements[p.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40",
              )}
            >
              <Checkbox checked={!!placements[p.id]} onCheckedChange={toggle(setPlacements, p.id)} />
              <div>
                <p className="text-sm font-semibold">{p.label}</p>
                <p className="text-xs text-muted-foreground">{p.detail}</p>
              </div>
            </label>
          ))}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Primary categories</h3>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <label
                key={c}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  categories[c] ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
                )}
              >
                <Checkbox
                  checked={!!categories[c]}
                  onCheckedChange={toggle(setCategories, c)}
                  className="sr-only"
                />
                {c}
              </label>
            ))}
          </div>
        </section>

        <section className="max-w-xl space-y-2">
          <Label htmlFor="fav-tagline">Brand tagline</Label>
          <Input
            id="fav-tagline"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="e.g. Small-batch treats for happy pups"
            maxLength={80}
          />
          <p className="text-xs text-muted-foreground">Filed with your placement preferences.</p>
        </section>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save preferences"}
        </button>
      </form>

      <section className="mt-10 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Star className="h-4 w-4" /> Your catalog standing
        </h3>
        <p className="text-sm text-muted-foreground">
          Placement is merit-based — strong listing quality earns more visibility. These are the
          live signals from your catalog today, read from your listings themselves.
        </p>
        {products.loading ? (
          <SellerLoading label="Loading your catalog…" />
        ) : products.error ? (
          <SellerLoadError error={products.error} />
        ) : listings.length === 0 ? (
          <p className="rounded-md border px-4 py-3 text-sm text-muted-foreground">
            No listings yet — placement starts with your first listing. Create one from Catalog →
            Listings.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-card p-4">
                <p className="text-2xl font-semibold">{listings.length}</p>
                <p className="text-xs text-muted-foreground">Listings in your catalog</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="text-2xl font-semibold">{activeCount}</p>
                <p className="text-xs text-muted-foreground">Active listings</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="text-2xl font-semibold">
                  {avgHealth !== null ? avgHealth.toFixed(0) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Average listing-quality score{avgHealth === null ? " (not scored yet)" : ""}
                </p>
              </div>
            </div>
            {topListings.length > 0 && (
              <ul className="divide-y rounded-md border">
                {topListings.map(({ p, score }) => (
                  <li key={String(p.id)} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="font-medium">{field(p, "name")}</span>
                    <span className="text-muted-foreground">
                      Quality {score.toFixed(0)}
                      {typeof p.price_cents === "number" && p.price_cents > 0
                        ? ` · ${fmtCents(p.price_cents)}`
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  )
}
