'use client'

import { useState } from "react"
import { Loader2, CalendarCheck } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

const REGION_LABELS: Record<string, string> = {
  us: "United States",
  ca: "Canada",
  uk: "United Kingdom",
  eu: "European Union",
  au: "Australia",
}

// Delivery promise settings: the handling-time and transit-time defaults
// shown to customers at checkout, saved via the shipping API to
// seller_delivery_promises.
export default function DeliveryPromisesPage() {
  const { data, loading, error, reload } = useShippingData()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [handlingDays, setHandlingDays] = useState("2")
  const [transitDays, setTransitDays] = useState("5")
  const [region, setRegion] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = async () => {
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "promise",
          name: "Default delivery promise",
          region: region || undefined,
          metadata: { handling_days: Number(handlingDays), transit_days: Number(transitDays) },
        }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Delivery promise saved.")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  const deletePromise = async (row: any) => {
    const id = String(row.id)
    setBusyId(id)
    setNotice(null)
    try {
      const r = await fetch(`/api/seller/shipping?kind=promise&id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Delete failed — please try again.")
      setNotice("Delivery promise removed.")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Delete failed — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  // The current default promise is the most recent one with no listing
  // attached — it is the promise the lateness leg judges unshipped
  // orders against (lib/sellers/lateness.ts), so the page names it.
  // (The shipping API returns promises newest-first.)
  const defaultPromise = data
    ? data.promises.find((x: any) => !x.listing_id)
    : undefined

  return (
    <div>
      <SellerPageHeader
        title="Delivery promises"
        description="The handling and transit times shown to customers at checkout."
      />

      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {defaultPromise && (
        <p className="mb-4 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2 text-sm">
          Current default promise: delivered within {field(defaultPromise, "promised_days")} days
          {defaultPromise.region ? ` (${String(defaultPromise.region)})` : ""}. Saving below replaces it as the
          promise new orders are judged against.
        </p>
      )}

      <div className="mb-6 max-w-xl rounded-xl border bg-card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Handling time (days)</span>
            <input
              type="number"
              min={0}
              value={handlingDays}
              onChange={(e) => setHandlingDays(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Transit time (days)</span>
            <input
              type="number"
              min={0}
              value={transitDays}
              onChange={(e) => setTransitDays(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
        </div>
        <label className="mt-4 block">
          <span className="mb-1 block text-sm font-medium">Market (region)</span>
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All regions — no specific market</option>
            {(data?.markets || []).map((m) => (
              <option key={m} value={m}>
                {REGION_LABELS[m] || m}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted-foreground">
            {(data?.markets || []).length > 0 ? (
              <>
                Promises are scoped to the markets you selected at onboarding (Step 7:
                Global markets) — {(data?.markets || []).map((m) => REGION_LABELS[m] || m).join(", ")}.
                Change them under Account → Markets &amp; favorites.
              </>
            ) : (
              <>
                You haven&apos;t selected any markets yet (onboarding Step 7), so promises
                aren&apos;t scoped by region. Pick your markets under Account → Markets &amp;
                favorites to scope them.
              </>
            )}
          </span>
        </label>
        <button
          onClick={save}
          disabled={saving}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save promise
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[200px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load promises: {error}</p>
      ) : data.promises.length === 0 ? (
        <SellerEmptyState
          icon={CalendarCheck}
          title="No saved delivery promises"
          description="Save a promise above and it will appear here."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.promises.map((p: any, i: number) => (
            <div key={field(p, "id") + i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">
                {field(p, "region") !== "—" ? `${field(p, "region")} delivery promise` : "Delivery promise"}
                {p.listing_id ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">listing-specific</span>
                ) : defaultPromise && String(p.id) === String(defaultPromise.id) ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">current default</span>
                ) : null}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Delivered within {field(p, "promised_days")} days
              </p>
              <button
                onClick={() => deletePromise(p)}
                disabled={busyId !== null}
                className="mt-3 rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
              >
                {busyId === String(p.id) ? "Working…" : "Remove"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
