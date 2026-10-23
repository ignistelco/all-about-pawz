'use client'

// Markets & Favorites (§1.6 global markets, §1.7 customer favorites) —
// the post-onboarding settings surface for the two wizard steps whose
// choices lived only in seller_onboarding_state JSON with no way to
// change them later. This page reads the CURRENT values from that same
// state (GET /api/seller/account/onboarding-settings) and saves back
// to the same rows, same steps, same keys the wizard writes:
//   step-7: { regions }
//   step-5: { placements, primary_categories, tagline }
// There is no markets table; the consumers are keyed on this state:
// Step 7's regions scope the seller's delivery promises (Shipping →
// Delivery promises, enforced in /api/seller/shipping), and Step 5's
// preferences are the record the Success Hub → Customer Favorites
// featured-placement surface reads and writes.

import { useEffect, useState } from "react"
import { CheckCircle2, Globe2, Star } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, SellerLoadError, sellerPost, useSellerApi } from "@/components/pawz/seller/SellerData"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

const REGIONS = [
  { id: "us", label: "United States", detail: "All 50 states" },
  { id: "ca", label: "Canada", detail: "English and French listings" },
  { id: "uk", label: "United Kingdom", detail: "GBP pricing" },
  { id: "eu", label: "European Union", detail: "EUR pricing, VAT handling required" },
  { id: "au", label: "Australia", detail: "AUD pricing" },
]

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

export default function MarketsFavoritesPage() {
  const { data, loading, error } = useSellerApi<SettingsData>("/api/seller/account/onboarding-settings")
  const [regions, setRegions] = useState<Record<string, boolean>>({})
  const [placements, setPlacements] = useState<Record<string, boolean>>({})
  const [categories, setCategories] = useState<Record<string, boolean>>({})
  const [tagline, setTagline] = useState("")
  const [hydrated, setHydrated] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [saving, setSaving] = useState<"markets" | "favorites" | null>(null)

  useEffect(() => {
    if (!data || hydrated) return
    const toMap = (arr?: string[]) =>
      Object.fromEntries((arr ?? []).map((v) => [v, true])) as Record<string, boolean>
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRegions(toMap(data.step7?.regions))
    setPlacements(toMap(data.step5?.placements))
    setCategories(toMap(data.step5?.primary_categories))
    setTagline(data.step5?.tagline ?? "")
    setHydrated(true)
  }, [data, hydrated])

  const picked = (m: Record<string, boolean>) =>
    Object.entries(m).filter(([, v]) => v).map(([k]) => k)

  async function saveMarkets(e: React.FormEvent) {
    e.preventDefault()
    setSaving("markets")
    setNotice(null)
    try {
      await sellerPost("/api/seller/account/onboarding-settings", {
        step: "step-7",
        data: { regions: picked(regions) },
      })
      setNotice({ kind: "ok", text: "Your selling regions are saved." })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to save regions" })
    } finally {
      setSaving(null)
    }
  }

  async function saveFavorites(e: React.FormEvent) {
    e.preventDefault()
    setSaving("favorites")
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
      setNotice({ kind: "ok", text: "Your featured-placement preferences are saved." })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to save preferences" })
    } finally {
      setSaving(null)
    }
  }

  if (loading) return <SellerLoading label="Loading your markets and favorites…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const toggle =
    (setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>, id: string) =>
    (v: boolean | "indeterminate") =>
      setter((s) => ({ ...s, [id]: v === true }))

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="Markets & Favorites"
        description="The region and featured-placement choices from onboarding steps 5 and 7 — viewable and changeable here."
      />

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-md border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
          }`}
        >
          {notice.kind === "ok" && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <form onSubmit={saveMarkets} className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Globe2 className="h-4 w-4" /> Global markets
        </h2>
        <p className="text-sm text-muted-foreground">
          The regions you chose in onboarding step 7. Each region may have its own tax,
          shipping, and compliance requirements; currency conversion is handled at checkout.
        </p>
        <div className="space-y-3">
          {REGIONS.map((region) => (
            <label
              key={region.id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors",
                regions[region.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40",
              )}
            >
              <Checkbox checked={!!regions[region.id]} onCheckedChange={toggle(setRegions, region.id)} />
              <div>
                <p className="text-sm font-semibold">{region.label}</p>
                <p className="text-xs text-muted-foreground">{region.detail}</p>
              </div>
            </label>
          ))}
        </div>
        {!data.step7 && (
          <p className="text-sm text-muted-foreground">
            No regions are on file yet — onboarding step 7 was never saved. Choosing regions
            here records them in the same place the wizard would.
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving === "markets"}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving === "markets" ? "Saving…" : "Save regions"}
          </button>
        </div>
      </form>

      <form onSubmit={saveFavorites} className="space-y-5 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Star className="h-4 w-4" /> Customer favorites
        </h2>
        <p className="text-sm text-muted-foreground">
          Where you&apos;d like your products featured, from onboarding step 5. Placement is
          merit-based — these are your recorded preferences, read from the same onboarding
          record the wizard wrote.
        </p>
        <div className="space-y-3">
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
        </div>
        <div className="space-y-3">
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
        </div>
        <div className="space-y-2">
          <Label htmlFor="tagline">Brand tagline</Label>
          <Input
            id="tagline"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="e.g. Small-batch treats for happy pups"
            maxLength={80}
          />
          <p className="text-xs text-muted-foreground">Shown on your storefront and featured placements.</p>
        </div>
        {!data.step5 && (
          <p className="text-sm text-muted-foreground">
            No favorites are on file yet — onboarding step 5 was never saved. Saving here
            records them in the same place the wizard would.
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving === "favorites"}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving === "favorites" ? "Saving…" : "Save favorites"}
          </button>
        </div>
      </form>
    </div>
  )
}
