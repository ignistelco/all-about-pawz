// ---------------------------------------------------------------------------
// orders/split-shipments.ts — per-seller shipment progress for a
// checkout-split order, shaped for the customer's order surface.
//
// A multi-seller checkout leaves ONE customer order (the parent,
// which holds every line and the payment) plus one fulfillment
// record per seller (the children, hidden from the customer's order
// list). This module turns the children into the plain-language
// parts list the customer sees on that order: who each part comes
// from, where it stands, and its tracking when the seller has
// shipped it. No internal vocabulary crosses this boundary — no
// "child", no "split": a part is a package from a seller.
//
// Platform/Dropshift lines stay on the parent itself (no seller), so
// when the parent carries a platform remainder it appears as a
// "Pawz Shop" part — the same name the marketplace uses for
// platform-sold products. Its state is derived only from facts the
// parent row itself records (its tracking), never from the parent's
// fulfillment_status, which is the whole order's roll-up.
// ---------------------------------------------------------------------------

export interface SplitShipmentPart {
  sellerId: string | null
  sellerName: string
  /** The normalized fulfillment vocabulary value behind the label. */
  fulfillmentStatus: string
  /** Plain-language state, written for the customer. */
  statusLabel: string
  carrier: string
  trackingNumber: string
}

function parseMetadata(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  if (raw && typeof raw === "object") return raw as Record<string, unknown>
  return {}
}

function normalizeFulfillment(raw: unknown): string {
  const v = String(raw ?? "").trim().toLowerCase()
  if (v === "" || v === "unfulfilled") return "pending"
  return v
}

const SHIPPED_LIKE = new Set(["shipped", "fulfilled", "complete", "completed"])
const WORKING = new Set([
  "acknowledged",
  "processing",
  "picking",
  "packing",
  "packed",
  "ready",
])

/** The customer's words for one part's fulfillment state. */
export function splitShipmentStatusLabel(raw: unknown): string {
  const v = normalizeFulfillment(raw)
  if (v === "delivered") return "Delivered"
  if (SHIPPED_LIKE.has(v)) return "Shipped"
  if (v === "cancelled") return "Cancelled"
  if (WORKING.has(v)) return "Being prepared"
  return "Not yet shipped"
}

interface OrderLike extends Record<string, unknown> {
  fulfillment_status?: unknown
  carrier?: unknown
  tracking_number?: unknown
  tracking_status?: unknown
  metadata?: unknown
}

/**
 * Build the parts list for one parent order from its checkout-split
 * children (rows already fetched — the customer orders query loads
 * the children alongside the parent because they carry the same
 * customer identity). `sellerNames` maps seller id → display name.
 */
export function buildSplitShipmentParts(args: {
  parent: OrderLike
  children: OrderLike[]
  sellerNames: Map<string, string>
}): SplitShipmentPart[] {
  const parts: SplitShipmentPart[] = args.children.map((child) => {
    const meta = parseMetadata(child.metadata)
    const sellerId = typeof meta.seller_id === "string" ? meta.seller_id : null
    const status = normalizeFulfillment(child.fulfillment_status)
    return {
      sellerId,
      sellerName:
        (sellerId && args.sellerNames.get(sellerId)) || "Marketplace seller",
      fulfillmentStatus: status,
      statusLabel: splitShipmentStatusLabel(status),
      carrier: String(child.carrier ?? ""),
      trackingNumber: String(child.tracking_number ?? ""),
    }
  })
  parts.sort((a, b) => a.sellerName.localeCompare(b.sellerName))

  // The platform's own remainder, when the split recorded one: its
  // progress is read from the parent's own tracking facts.
  const parentMeta = parseMetadata(args.parent.metadata)
  const platformCents = Number(parentMeta.platform_subtotal_cents || 0)
  if (platformCents > 0) {
    const trackingNumber = String(args.parent.tracking_number ?? "")
    const delivered =
      String(args.parent.tracking_status ?? "").trim().toUpperCase() ===
      "DELIVERED"
    const status = delivered ? "delivered" : trackingNumber ? "shipped" : "pending"
    parts.push({
      sellerId: null,
      sellerName: "Pawz Shop",
      fulfillmentStatus: status,
      statusLabel: splitShipmentStatusLabel(status),
      carrier: String(args.parent.carrier ?? ""),
      trackingNumber,
    })
  }

  return parts
}
