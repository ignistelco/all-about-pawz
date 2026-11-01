'use client'

// WFS inbound — the seller's inbound shipments to the fulfillment
// warehouse (seller_wfs_inbound_shipments). The create form below is
// the write leg: it builds a shipment from stock the seller holds
// (their seller_inventory rows), with carrier and tracking, and POSTs
// it to /api/seller/inventory { kind: "wfs_inbound" }, which records
// the shipment the table then reads back.

import { useState } from "react"
import { Truck } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  inventory: Record<string, unknown>[]
  inbound: Record<string, unknown>[]
}

export default function WfsInboundPage() {
  const { data, loading, error, reload } = useSellerApi<InventoryData>("/api/seller/inventory")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [carrier, setCarrier] = useState("")
  const [tracking, setTracking] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading inbound shipments…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const stockRows = data.inventory.filter((r) => Number(r.available ?? 0) > 0)

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const createShipment = async () => {
    const items = stockRows
      .filter((r) => selected.has(String(r.id)))
      .map((r) => {
        const raw = quantities[String(r.id)]
        const qty = raw === undefined || raw === "" ? Number(r.available ?? 0) : Number(raw)
        return {
          listing_id: r.listing_id ? String(r.listing_id) : undefined,
          sku: r.sku ? String(r.sku) : undefined,
          quantity: qty,
        }
      })
      .filter((i) => Number.isInteger(i.quantity) && i.quantity > 0)
    if (items.length === 0) {
      setNotice("Select at least one in-stock SKU and a quantity to ship.")
      return
    }
    setSaving(true)
    setNotice(null)
    try {
      const res = await sellerPost("/api/seller/inventory", {
        kind: "wfs_inbound",
        carrier: carrier.trim() || undefined,
        tracking_number: tracking.trim() || undefined,
        items,
      })
      setNotice(
        `Shipment ${String((res.shipment as Record<string, unknown>)?.shipment_ref || "")} created.`,
      )
      setSelected(new Set())
      setQuantities({})
      setCarrier("")
      setTracking("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to create shipment")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {notice && <p className="rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Create an inbound shipment</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Choose stock to send to the WFS fulfillment warehouse. Quantities default to your
          available stock for each selected SKU.
        </p>
        {stockRows.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No stock available to ship yet — record stock for a listing first, then build the
            shipment here.
          </p>
        ) : (
          <>
            <div className="mt-3 space-y-2">
              {stockRows.map((r) => {
                const id = String(r.id)
                return (
                  <div key={id} className="flex flex-wrap items-center gap-3 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected.has(id)}
                        onChange={() => toggle(id)}
                        aria-label={`Include ${String(r.sku || "SKU")}`}
                      />
                      <span className="font-mono text-xs">{String(r.sku || "—")}</span>
                    </label>
                    <span className="text-muted-foreground">
                      {String(r.available ?? 0)} available
                    </span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={quantities[id] ?? ""}
                      onChange={(e) =>
                        setQuantities((q) => ({ ...q, [id]: e.target.value }))
                      }
                      placeholder={String(r.available ?? 0)}
                      aria-label={`Quantity for ${String(r.sku || "SKU")}`}
                      className="w-24 rounded-lg border bg-background px-2 py-1.5 text-sm"
                      disabled={!selected.has(id)}
                    />
                  </div>
                )
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Carrier</span>
                <input
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value)}
                  placeholder="e.g. UPS"
                  className="rounded-lg border bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">
                  Tracking number (optional)
                </span>
                <input
                  value={tracking}
                  onChange={(e) => setTracking(e.target.value)}
                  placeholder="If already booked"
                  className="rounded-lg border bg-background px-3 py-2 text-sm"
                />
              </label>
              <button
                type="button"
                onClick={createShipment}
                disabled={saving || selected.size === 0}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {saving ? "Creating…" : "Create shipment"}
              </button>
            </div>
          </>
        )}
      </div>

      <SellerTable
        rows={data.inbound}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Truck}
              title="No inbound shipments"
              description="Plan and track shipments of inventory to the WFS fulfillment warehouse here. Shipments you send will appear with their reference, carrier, and status."
            />
          </div>
        }
        columns={[
          { header: "Reference", cell: (s) => <span className="font-medium">{field(s, "shipment_ref")}</span> },
          { header: "Status", cell: (s) => <StatusPill value={s.status} /> },
          { header: "Carrier", cell: (s) => field(s, "carrier") },
          { header: "Tracking", cell: (s) => field(s, "tracking_number") },
        ]}
      />
    </div>
  )
}
