'use client'

import { useState } from "react"
import { Loader2, CalendarCheck } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

// Delivery promise settings: the handling-time and transit-time defaults
// shown to customers at checkout. Saved via the shipping API when the
// delivery_promises table is wired; otherwise an honest notice is shown.
export default function DeliveryPromisesPage() {
  const { data, loading, error, reload } = useShippingData()
  const [handlingDays, setHandlingDays] = useState("2")
  const [transitDays, setTransitDays] = useState("5")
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

  return (
    <div>
      <SellerPageHeader
        title="Delivery promises"
        description="The handling and transit times shown to customers at checkout."
      />

      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-6 max-w-xl rounded-xl border bg-card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Handling time (days)</span>
            <input
              type="number"
              min={0}
              value={handlingDays}
              onChange={(e) => setHandlingDays(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Transit time (days)</span>
            <input
              type="number"
              min={0}
              value={transitDays}
              onChange={(e) => setTransitDays(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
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
          description={
            data.tables.delivery_promises
              ? "Save a promise above and it will appear here."
              : "The delivery_promises table isn't wired yet, so promises can't be persisted. Set your defaults above anyway — they'll take effect once the table is connected."
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.promises.map((p: any, i: number) => (
            <div key={i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">{field(p, "name", "title")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Handling {field(p, "handling_days")}d · Transit {field(p, "transit_days")}d
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
