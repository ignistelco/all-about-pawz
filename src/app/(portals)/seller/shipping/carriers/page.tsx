'use client'

// Carrier accounts — the seller's own carrier accounts on record
// (seller_carrier_accounts). Connecting one records the carrier and
// the seller's account reference with that carrier; no carrier
// credentials are collected or stored in the portal.

import { useState } from "react"
import { Loader2, Building2, Plus, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

export default function CarriersPage() {
  const { data, loading, error, reload } = useShippingData()
  const [adding, setAdding] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [carrier, setCarrier] = useState("")
  const [accountRef, setAccountRef] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = async () => {
    if (!carrier.trim()) return
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "carrier",
          carrier: carrier.trim(),
          account_ref: accountRef.trim() || undefined,
        }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Carrier account recorded.")
      setAdding(false)
      setCarrier("")
      setAccountRef("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to record carrier account")
    } finally {
      setSaving(false)
    }
  }

  const patchCarrier = async (cRow: any, payload: Record<string, unknown>, okText: string) => {
    setBusyId(String(cRow.id))
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "carrier", id: String(cRow.id), ...payload }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That update didn't go through — please try again.")
      setNotice(okText)
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "That update didn't go through — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const disconnectCarrier = async (cRow: any) => {
    setBusyId(String(cRow.id))
    setNotice(null)
    try {
      const r = await fetch(
        `/api/seller/shipping?kind=carrier&id=${encodeURIComponent(String(cRow.id))}`,
        { method: "DELETE" },
      )
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Remove failed — please try again.")
      setNotice("Carrier account removed.")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Remove failed — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Carrier accounts"
        description="Your own carrier accounts, on record. Recording one keeps the carrier and your account reference with your shipping setup — the portal does not sign in to your carrier account, and labels are bought through the platform's label service when you ship, not against these accounts."
      />
      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-4">
        <button
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> Record a carrier account
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load carriers: {error}</p>
      ) : data.carriers.length === 0 ? (
        <SellerEmptyState
          icon={Building2}
          title="No carrier accounts on record"
          description="Record a carrier account to keep your carrier and account reference with your shipping setup. It is a record, not a connection: labels are purchased through the platform's label service at ship time, and tracking syncs from the labels you buy."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.carriers.map((c: any, i: number) => (
            <div key={field(c, "id") + i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">{field(c, "carrier_name", "carrier", "name")}</p>
              <p className="mt-1 text-sm capitalize text-muted-foreground">
                {field(c, "status").replace(/_/g, " ")}
              </p>
              {c.account_ref ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Account {String(c.account_ref)}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  onClick={() => patchCarrier(c, { action: "toggle" }, "Carrier account updated.")}
                  disabled={busyId !== null}
                  className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                >
                  {busyId === String(c.id) ? "Working…" : c.is_active === false ? "Activate" : "Deactivate"}
                </button>
                <button
                  onClick={() => disconnectCarrier(c)}
                  disabled={busyId !== null}
                  className="rounded-md border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-card p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Record a carrier account</h2>
              <button onClick={() => setAdding(false)} aria-label="Close">
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Carrier</span>
                <input
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value)}
                  placeholder="e.g. UPS"
                  list="carrier-suggestions"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <datalist id="carrier-suggestions">
                  <option value="USPS" />
                  <option value="UPS" />
                  <option value="FedEx" />
                  <option value="DHL" />
                </datalist>
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">
                  Account reference <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <input
                  value={accountRef}
                  onChange={(e) => setAccountRef(e.target.value)}
                  placeholder="Your account number with the carrier"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <p className="text-xs text-muted-foreground">
                This records the carrier account you hold — no password or API key is collected
                here. Label purchases continue to run through the platform's configured carriers.
              </p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAdding(false)}
                className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving || !carrier.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Connect carrier
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
