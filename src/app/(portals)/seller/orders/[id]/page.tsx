'use client'

import { useCallback, useEffect, useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Loader2, User, MapPin, Truck, FileText, History, ClipboardCheck, PackageCheck, Ban, Save, Split, Printer } from "lucide-react"
import {
  OrderRow,
  OrderStatusBadge,
  orderTotal,
  orderCustomer,
  formatOrderDate,
} from "../_components/OrdersTable"
import { packageStatusLabel } from "@/lib/fulfillment/tracking-core"

type OrderItem = {
  id: string
  product_id?: string | null
  name?: string | null
  quantity?: number | null
  unit_price?: number | string | null
}

type TimelineEvent = { at: string; title: string; detail?: string }

type SellerPackage = {
  id: string
  state: string
  trackingNumber: string | null
  carrier: string | null
  trackingStatus: string | null
  trackingUrl: string | null
  serviceLevel: string | null
  lines: { orderItemId: string; name: string | null; quantity: number }[]
}

type Detail = {
  order: OrderRow & Record<string, any>
  items: OrderItem[]
  timeline: TimelineEvent[]
  packages?: SellerPackage[]
  fulfillment?: { state: string; label: string } | null
}

function Card({ title, icon: Icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className="h-4 w-4" /> {title}
      </h2>
      {children}
    </div>
  )
}

const SHIPPED_LIKE = ["shipped", "delivered", "fulfilled", "complete", "completed"]

// The order's Quick Actions (tree family E): acknowledge, pack, ship
// with the seller's own carrier + tracking, buy a platform label
// (rates → buy → print, via the order's label route), mark delivered,
// update tracking, cancel. Each stage action emails the customer. The
// own-carrier ship never invents a tracking number; a platform label
// carries the carrier's real one.
function OrderActions({ order, onDone }: { order: OrderRow & Record<string, any>; onDone: () => void }) {
  const fulfillment = String(order.fulfillment_status || order.status || "pending").toLowerCase()
  const status = String(order.status || "").toLowerCase()
  const cancelled = status === "cancelled" || fulfillment === "cancelled"
  const shipped = SHIPPED_LIKE.includes(fulfillment)
  const [carrier, setCarrier] = useState(String(order.carrier || ""))
  const [tracking, setTracking] = useState(String(order.tracking_number || ""))
  const [reason, setReason] = useState("")
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [weight, setWeight] = useState("2")
  const [rates, setRates] = useState<{ provider: string; service: string; cents: number; days: number | null }[] | null>(null)
  const [boughtLabel, setBoughtLabel] = useState<{ labelUrl: string; trackingNumber: string; provider: string; service: string; testMode?: boolean } | null>(null)
  const [labelBusy, setLabelBusy] = useState(false)

  const labelCall = async (method: "GET" | "POST") => {
    setLabelBusy(true)
    setActionError(null)
    try {
      const w = Math.max(0.1, Number(weight) || 2)
      const url = `/api/seller/orders/${encodeURIComponent(String(order.id))}/label${method === "GET" ? `?weight_lb=${w}` : ""}`
      const r = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(method === "POST" ? { body: JSON.stringify({ weight_lb: w }) } : {}),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.message || d.error || "The label service didn't answer — please try again.")
      if (method === "GET") {
        setRates(Array.isArray(d.rates) ? d.rates : [])
      } else {
        setBoughtLabel(d.label || null)
        setCarrier(String(d.label?.provider || carrier))
        setTracking(String(d.label?.trackingNumber || tracking))
        setNote("Platform label bought — print it, pack the order, then mark it shipped with this tracking number.")
        onDone()
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The label service didn't answer — please try again.")
    } finally {
      setLabelBusy(false)
    }
  }

  const run = async (payload: Record<string, unknown>, okText: string) => {
    setBusy(true)
    setActionError(null)
    setNote(null)
    try {
      const r = await fetch(`/api/seller/orders/${encodeURIComponent(String(order.id))}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That update didn't go through — please try again.")
      setNote(okText)
      setConfirmingCancel(false)
      onDone()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "That update didn't go through — please try again.")
    } finally {
      setBusy(false)
    }
  }

  const inputCls = "w-full rounded-md border bg-background px-3 py-2 text-sm"
  const primaryBtn = "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
  const ghostBtn = "inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50"

  return (
    <Card title="Actions" icon={ClipboardCheck}>
      {cancelled ? (
        <p className="text-sm text-muted-foreground">This order was cancelled — no fulfillment actions remain.</p>
      ) : (
        <div className="space-y-4">
          {note && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300">{note}</p>}
          {actionError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{actionError}</p>}

          {!shipped && fulfillment !== "acknowledged" && fulfillment !== "packed" && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Confirm you can fulfill this order.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run({ action: "acknowledge" }, "Order acknowledged.")}
                className={primaryBtn}
              >
                <ClipboardCheck className="h-4 w-4" /> Acknowledge
              </button>
            </div>
          )}
          {!shipped && fulfillment === "acknowledged" && (
            <p className="text-sm text-muted-foreground">Acknowledged — ready to pack.</p>
          )}
          {!shipped && fulfillment !== "packed" && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Pack the items for shipment — the customer is emailed that their order is being prepared.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run({ action: "pack" }, "Order marked as packed — the customer has been emailed.")}
                className={ghostBtn}
              >
                <PackageCheck className="h-4 w-4" /> Mark as packed
              </button>
            </div>
          )}
          {!shipped && fulfillment === "packed" && (
            <p className="text-sm text-muted-foreground">Packed — ready to ship.</p>
          )}
          {shipped && fulfillment !== "delivered" && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Confirm the customer received it — the customer is emailed that their order was delivered.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run({ action: "deliver" }, "Order marked as delivered — the customer has been emailed.")}
                className={ghostBtn}
              >
                <Truck className="h-4 w-4" /> Mark as delivered
              </button>
            </div>
          )}
          {fulfillment === "delivered" && (
            <p className="text-sm text-muted-foreground">Delivered.</p>
          )}

          <div className="flex items-center justify-between gap-3 border-t pt-3">
            <p className="text-sm text-muted-foreground">The slip that goes in the box — items, quantities, and the ship-to.</p>
            <button
              type="button"
              onClick={() => window.open(`/api/seller/orders/${encodeURIComponent(String(order.id))}/packing-slip`, "_blank")}
              className={ghostBtn}
            >
              <Printer className="h-4 w-4" /> Packing slip
            </button>
          </div>

          <div className="space-y-2 border-t pt-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={inputCls} placeholder="Carrier (e.g. UPS, USPS, FedEx)" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
              <input className={inputCls} placeholder="Tracking number" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </div>
            {shipped ? (
              <button
                type="button"
                disabled={busy || !carrier.trim() || !tracking.trim()}
                onClick={() => void run({ action: "update_tracking", carrier: carrier.trim(), tracking_number: tracking.trim() }, "Tracking updated.")}
                className={ghostBtn}
              >
                <Save className="h-4 w-4" /> Update tracking
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || !carrier.trim() || !tracking.trim()}
                onClick={() => void run({ action: "ship", carrier: carrier.trim(), tracking_number: tracking.trim() }, "Order marked as shipped.")}
                className={primaryBtn}
              >
                <PackageCheck className="h-4 w-4" /> Mark as shipped
              </button>
            )}
            {!shipped && (
              <p className="text-xs text-muted-foreground">
                Records a shipment you made with your own carrier — the customer is emailed the tracking. Or buy a platform label below.
              </p>
            )}
          </div>

          {!shipped && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm font-medium">Platform shipping label</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm text-muted-foreground" htmlFor="label-weight">Weight (lb)</label>
                <input id="label-weight" className="w-20 rounded-md border bg-background px-3 py-2 text-sm" value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" />
                <button type="button" disabled={labelBusy} onClick={() => void labelCall("GET")} className={ghostBtn}>
                  <Truck className="h-4 w-4" /> Get rates
                </button>
                <button type="button" disabled={labelBusy} onClick={() => void labelCall("POST")} className={primaryBtn}>
                  <FileText className="h-4 w-4" /> Buy label
                </button>
              </div>
              {rates && (
                rates.length ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {rates.map((r, i) => (
                      <li key={i}>{r.provider} · {r.service} — ${(r.cents / 100).toFixed(2)}{r.days != null ? ` · ~${r.days} day${r.days === 1 ? "" : "s"}` : ""}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No rates came back for this address and weight.</p>
                )
              )}
              {boughtLabel && (
                <p className="text-sm">
                  {boughtLabel.provider} tracking {boughtLabel.trackingNumber}
                  {boughtLabel.testMode ? " (test label)" : ""} —{" "}
                  <a className="font-medium underline" href={boughtLabel.labelUrl} target="_blank" rel="noreferrer">Print label</a>
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Buying fills in the carrier and tracking above; mark the order shipped once the parcel is with the carrier. Purchased labels are listed under Shipping → Labels.
              </p>
            </div>
          )}

          {!shipped && (
            <div className="border-t pt-3">
              {confirmingCancel ? (
                <div className="space-y-2">
                  <input className={inputCls} placeholder="Reason for cancelling (shared with the buyer record)" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run({ action: "cancel", reason: reason.trim() }, "Order cancelled.")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground disabled:opacity-50"
                    >
                      <Ban className="h-4 w-4" /> Confirm cancel
                    </button>
                    <button type="button" disabled={busy} onClick={() => setConfirmingCancel(false)} className={ghostBtn}>
                      Keep order
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmingCancel(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-3 py-2 text-sm font-medium text-destructive disabled:opacity-50"
                >
                  <Ban className="h-4 w-4" /> Cancel order
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

// Split order (E.5): move whole items — or part of a line's quantity —
// into a new child order so each part ships separately. The API performs
// the split transactionally and links parent/child in both directions;
// at least one unit always stays on this order.
function SplitOrder({
  order,
  items,
  onDone,
}: {
  order: OrderRow & Record<string, any>
  items: OrderItem[]
  onDone: () => void
}) {
  const fulfillment = String(order.fulfillment_status || order.status || "pending").toLowerCase()
  const status = String(order.status || "").toLowerCase()
  const cancelled = status === "cancelled" || fulfillment === "cancelled"
  const shipped = SHIPPED_LIKE.includes(fulfillment)
  const [qty, setQty] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [childId, setChildId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
  const moves = items
    .map((it) => ({ item_id: String(it.id), quantity: Math.trunc(Number(qty[String(it.id)] ?? 0)) || 0 }))
    .filter((m) => m.quantity > 0)
  const movedUnits = moves.reduce((s, m) => s + m.quantity, 0)
  const overMoved = items.some(
    (it) => (Math.trunc(Number(qty[String(it.id)] ?? 0)) || 0) > (Number(it.quantity) || 0),
  )
  const valid = moves.length > 0 && !overMoved && movedUnits < totalUnits

  const run = async () => {
    setBusy(true)
    setActionError(null)
    setNote(null)
    try {
      const r = await fetch(`/api/seller/orders/${encodeURIComponent(String(order.id))}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "split", items: moves }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The split didn't go through — please try again.")
      setChildId(String(d.child_order_id))
      setNote("Split complete — the moved items are now their own order.")
      setQty({})
      onDone()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The split didn't go through — please try again.")
    } finally {
      setBusy(false)
    }
  }

  const meta = (order.metadata && typeof order.metadata === "object" ? order.metadata : {}) as Record<string, any>
  const splitInto: string[] = Array.isArray(meta.split_into) ? meta.split_into.map(String) : []

  return (
    <Card title="Split order" icon={Split}>
      {meta.split_from && (
        <p className="mb-2 text-sm text-muted-foreground">
          This order was split from{" "}
          <Link href={`/seller/orders/${String(meta.split_from)}`} className="font-medium text-primary hover:underline">
            order #{String(meta.split_from).slice(0, 8)}
          </Link>
          .
        </p>
      )}
      {splitInto.length > 0 && (
        <p className="mb-2 text-sm text-muted-foreground">
          Split into:{" "}
          {splitInto.map((cid, i) => (
            <span key={cid}>
              {i > 0 ? ", " : ""}
              <Link href={`/seller/orders/${cid}`} className="font-medium text-primary hover:underline">
                #{cid.slice(0, 8)}
              </Link>
            </span>
          ))}
        </p>
      )}
      {cancelled || shipped || items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {cancelled
            ? "A cancelled order can't be split."
            : shipped
              ? "This order has shipped — it can no longer be split."
              : "No line items are recorded for this order, so there is nothing to split."}
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Choose how many units of each item move into a new order. At least one unit stays here;
            the new order gets its own acknowledgement, shipment, and tracking.
          </p>
          {note && (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300">
              {note}
              {childId && (
                <>
                  {" "}
                  <Link href={`/seller/orders/${childId}`} className="font-medium underline">
                    Open order #{childId.slice(0, 8)}
                  </Link>
                </>
              )}
            </p>
          )}
          {actionError && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{actionError}</p>
          )}
          <ul className="divide-y rounded-md border">
            {items.map((it) => {
              const id = String(it.id)
              const max = Number(it.quantity) || 0
              return (
                <li key={id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    {it.name || "Unnamed item"}{" "}
                    <span className="text-muted-foreground">· {max} on this order</span>
                  </span>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Move
                    <input
                      type="number"
                      min={0}
                      max={max}
                      step={1}
                      value={qty[id] ?? ""}
                      onChange={(e) => setQty((prev) => ({ ...prev, [id]: e.target.value }))}
                      className="w-16 rounded-md border bg-background px-2 py-1 text-sm text-foreground"
                      aria-label={`Units of ${it.name || "item"} to move`}
                    />
                  </label>
                </li>
              )
            })}
          </ul>
          {moves.length > 0 && movedUnits >= totalUnits && (
            <p className="text-xs text-destructive">A split has to leave at least one unit on this order.</p>
          )}
          {overMoved && <p className="text-xs text-destructive">You can't move more units than the order holds.</p>}
          <button
            type="button"
            disabled={busy || !valid}
            onClick={() => void run()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            <Split className="h-4 w-4" /> {busy ? "Splitting…" : "Split into new order"}
          </button>
        </div>
      )}
    </Card>
  )
}

// Your fulfillment packages for this order (step 8 plan + step 10
// tracking): only THIS seller's packages arrive from the API, each
// with its carrier-observed state from the one derivation the
// customer surface also reads. Refresh re-asks the carrier through
// the step-10 recovery door — a tracking event the platform never
// received lands exactly as if the webhook had delivered it.
function SellerPackages({ packages, onDone }: { packages: SellerPackage[]; onDone: () => void }) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const refresh = async (pkg: SellerPackage) => {
    setBusyId(pkg.id)
    setNote(null)
    try {
      const r = await fetch(`/api/seller/packages/${encodeURIComponent(pkg.id)}/tracking/refresh`, {
        method: "POST",
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.message || d.error || "Tracking refresh failed.")
      setNote(
        d.refreshed
          ? "Carrier status re-checked."
          : "The carrier didn't return a status just now — the recorded status stands.",
      )
      onDone()
    } catch (e: any) {
      setNote(e?.message || "Tracking refresh failed.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card title="Your packages" icon={PackageCheck}>
      <div className="divide-y">
        {packages.map((pkg, i) => (
          <div key={pkg.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {packages.length > 1 ? `Package ${i + 1} of ${packages.length}` : "Package"}
                {pkg.serviceLevel ? (
                  <span className="ml-2 text-xs font-normal capitalize text-muted-foreground">
                    {pkg.serviceLevel.replace(/_/g, " ")}
                  </span>
                ) : null}
              </p>
              <span className="inline-flex items-center rounded-full border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                {packageStatusLabel(pkg.state, pkg.trackingStatus)}
              </span>
            </div>
            {pkg.lines.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                {pkg.lines.map((l) => `${l.name || "Item"} × ${l.quantity}`).join(" · ")}
              </p>
            )}
            {pkg.trackingNumber ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm">
                <span className="text-muted-foreground">{pkg.carrier || "Carrier"}</span>
                {pkg.trackingUrl ? (
                  <a
                    href={pkg.trackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {pkg.trackingNumber}
                  </a>
                ) : (
                  <span className="font-mono text-xs">{pkg.trackingNumber}</span>
                )}
                <button
                  type="button"
                  disabled={busyId === pkg.id}
                  onClick={() => void refresh(pkg)}
                  className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                >
                  {busyId === pkg.id ? "Checking…" : "Refresh tracking"}
                </button>
              </div>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">No tracking number yet — buy the label to start tracking.</p>
            )}
          </div>
        ))}
      </div>
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </Card>
  )
}

export default function OrderDetailPage() {
  const params = useParams()
  const id = typeof params?.id === "string" ? params.id : ""
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!id) return
    fetch(`/api/seller/orders/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setDetail(d)
      })
      .catch((e) => setError(e.message))
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (error) {
    return (
      <div>
        <Link href="/seller/orders/inbox" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to orders
        </Link>
        <div className="rounded-xl border bg-card p-8 text-center">
          <p className="text-sm font-medium text-destructive">Couldn't load this order</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const { order, items, timeline } = detail
  const address = order.shipping_address
    ? typeof order.shipping_address === "string"
      ? order.shipping_address
      : JSON.stringify(order.shipping_address, null, 2)
    : null

  return (
    <div>
      <Link href="/seller/orders/inbox" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to orders
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Order #{String(order.id).slice(0, 8)}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Placed {formatOrderDate(order.created_at)} · {items.length} item{items.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OrderStatusBadge order={order} />
          <span className="text-lg font-bold">${orderTotal(order).toFixed(2)}</span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Line items" icon={FileText}>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No line items recorded for this order.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 font-medium">Item</th>
                  <th className="py-2 font-medium text-right">Qty</th>
                  <th className="py-2 font-medium text-right">Price</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={String(it.id)} className="border-b last:border-0">
                    <td className="py-2">{it.name || "Unnamed item"}</td>
                    <td className="py-2 text-right">{it.quantity ?? "—"}</td>
                    <td className="py-2 text-right">
                      {it.unit_price != null
                        ? (() => {
                            // commerce_order_items.unit_price is dollar
                            // text ("$12.84"), not cents — parse the
                            // number out and render it as dollars.
                            const m = String(it.unit_price).match(/[0-9]+(?:\.[0-9]+)?/)
                            return m ? `$${Number(m[0]).toFixed(2)}` : "—"
                          })()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="grid gap-4">
          <OrderActions order={order} onDone={load} />

          <SplitOrder order={order} items={items} onDone={load} />

          <Card title="Customer" icon={User}>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Email</dt><dd>{orderCustomer(order)}</dd></div>
              {order.customer_id && (
                <div className="flex justify-between"><dt className="text-muted-foreground">Customer ID</dt><dd className="font-mono text-xs">{String(order.customer_id).slice(0, 12)}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-muted-foreground">Payment</dt><dd className="capitalize">{String(order.payment_status || "—").replace(/_/g, " ")}</dd></div>
            </dl>
          </Card>

          <Card title="Shipping" icon={Truck}>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Method</dt><dd className="capitalize">{String(order.fulfillment_method || "—").replace(/_/g, " ")}</dd></div>
              {order.carrier && <div className="flex justify-between"><dt className="text-muted-foreground">Carrier</dt><dd>{order.carrier}</dd></div>}
              {order.tracking_number && <div className="flex justify-between"><dt className="text-muted-foreground">Tracking</dt><dd className="font-mono text-xs">{order.tracking_number}</dd></div>}
              {order.tracking_status && <div className="flex justify-between"><dt className="text-muted-foreground">Tracking status</dt><dd className="capitalize">{String(order.tracking_status).replace(/_/g, " ")}</dd></div>}
            </dl>
            {address && (
              <div className="mt-3 border-t pt-3">
                <p className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground"><MapPin className="h-3 w-3" /> Ship to</p>
                <p className="whitespace-pre-wrap text-sm">{address}</p>
              </div>
            )}
            {order.notes && (
              <p className="mt-3 border-t pt-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">Note: </span>{order.notes}</p>
            )}
          </Card>
        </div>
      </div>

      {detail.packages && detail.packages.length > 0 && (
        <div className="mt-4">
          <SellerPackages packages={detail.packages} onDone={load} />
          {detail.fulfillment && (
            <p className="mt-2 text-xs text-muted-foreground">
              Your fulfillment progress: <span className="font-medium text-foreground">{detail.fulfillment.label}</span>
            </p>
          )}
        </div>
      )}

      <div className="mt-4">
        <Card title="Timeline" icon={History}>
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">No order events recorded.</p>
          ) : (
            <ol className="relative space-y-4 border-l pl-5">
              {timeline.map((ev, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full bg-primary" />
                  <p className="text-sm font-medium">{ev.title}</p>
                  {ev.detail && <p className="text-sm text-muted-foreground">{ev.detail}</p>}
                  <p className="text-xs text-muted-foreground">{formatOrderDate(ev.at)}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  )
}
