import { create } from "zustand"
import { persist, createJSONStorage } from "zustand/middleware"
import { track, priceToDollars, type AnalyticsItem } from "@/lib/analytics"

// ---------------------------------------------------------------------------
// Shop Cart & Checkout Store
//   - Single source of truth for the shop cart + multi-step checkout flow
//     (mirrors the booking wizard store pattern).
//   - Persisted to localStorage so the bag survives page refresh.
//   - Prices are stored as display strings ("$22.00") exactly as the catalog
//     shows them — the SERVER re-verifies every price at checkout time and
//     never trusts these values.
// ---------------------------------------------------------------------------

export type DeliveryMethod = "ship" | "pickup"

// An offer the shopper attached to this bag — from the Offers page APPLY
// button or a code typed into the bag. One at a time (the coupon
// machinery validates a single code; an automatic deal only applies when
// no offer is attached). The code is re-validated server-side at
// checkout; the label is display-only.
export type AppliedOffer = {
  code: string
  label: string
}

// A gift card attached in the bag (§2.7). A TENDER, not an offer: it
// spends down after any offer at checkout. The balance is quoted by
// /api/gift-cards/balance for display; the server re-validates the
// code and clamps to the live balance at checkout and at debit time.
export type AppliedGiftCard = {
  code: string
  balanceCents: number
  last4: string
}

export type CartItem = {
  productId: string
  name: string
  price: string // display price, e.g. "$22.00" — server re-verifies at checkout
  image?: string | null
  alt?: string | null
  badge?: string | null
  category?: string | null
  quantity: number
}

export type ShopState = {
  // ---- bag ----
  items: CartItem[]
  deliveryMethod: DeliveryMethod

  // ---- attached offer (persisted with the bag) ----
  appliedOffer: AppliedOffer | null

  // ---- attached gift card tender (persisted with the bag) ----
  appliedGiftCard: AppliedGiftCard | null

  // ---- checkout navigation (0 = browsing the catalog) ----
  step: number

  // ---- result id (populated by /api/customers during checkout) ----
  customerId: string | null

  // ---- contact (step 2) ----
  firstName: string
  lastName: string
  email: string
  phone: string

  // ---- shipping (step 3, ship orders only) ----
  address: string
  addressLine2: string
  city: string
  state: string
  postalCode: string

  // ---- order notes (step 3) ----
  notes: string

  // ---- actions ----
  add: (p: Omit<CartItem, "quantity">) => void
  remove: (productId: string) => void
  setQty: (productId: string, qty: number) => void
  setOffer: (o: AppliedOffer | null) => void
  setGiftCard: (g: AppliedGiftCard | null) => void
  setStep: (n: number) => void
  patch: (p: Partial<Omit<ShopState, "add" | "remove" | "setQty" | "setOffer" | "setGiftCard" | "setStep" | "patch" | "clearCart" | "reset">>) => void
  clearCart: () => void
  reset: () => void
}

// GA4 item shape for this cart line (ecommerce events).
const toAnalyticsItem = (i: CartItem): AnalyticsItem => ({
  item_id: i.productId,
  item_name: i.name,
  item_category: i.category ?? undefined,
  price: priceToDollars(i.price),
  quantity: i.quantity,
})

const MAX_PER_ITEM = 10

export const useCart = create<ShopState>()(
  persist(
    (set) => ({
      items: [],
      deliveryMethod: "ship",
      appliedOffer: null,
      appliedGiftCard: null,
      step: 0,
      customerId: null,
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      address: "",
      addressLine2: "",
      city: "",
      state: "",
      postalCode: "",
      notes: "",

      add: (p) =>
        set((s) => {
          const found = s.items.find((i) => i.productId === p.productId)
          // GA4 add_to_cart — fired where the bag changes (the single source
          // of truth), so every entry point (buy box, quick-add) is covered.
          track.addToCart({
            item_id: p.productId,
            item_name: p.name,
            item_category: p.category ?? undefined,
            price: priceToDollars(p.price),
            quantity: 1,
          })
          if (found) {
            return {
              items: s.items.map((i) =>
                i.productId === p.productId
                  ? { ...i, quantity: Math.min(MAX_PER_ITEM, i.quantity + 1) }
                  : i,
              ),
            }
          }
          return { items: [...s.items, { ...p, quantity: 1 }] }
        }),

      remove: (productId) =>
        set((s) => {
          const removed = s.items.find((i) => i.productId === productId)
          if (removed) track.removeFromCart(toAnalyticsItem(removed))
          return { items: s.items.filter((i) => i.productId !== productId) }
        }),

      setQty: (productId, qty) =>
        set((s) => {
          const before = s.items.find((i) => i.productId === productId)
          if (before) {
            const after = Math.max(0, Math.min(MAX_PER_ITEM, qty))
            if (after > before.quantity) {
              track.addToCart({ ...toAnalyticsItem(before), quantity: after - before.quantity })
            } else if (after < before.quantity) {
              track.removeFromCart({ ...toAnalyticsItem(before), quantity: before.quantity - after })
            }
          }
          return {
            items: s.items
              .map((i) =>
                i.productId === productId
                  ? { ...i, quantity: Math.max(0, Math.min(MAX_PER_ITEM, qty)) }
                  : i,
              )
              .filter((i) => i.quantity > 0),
          }
        }),

      setOffer: (o) => set({ appliedOffer: o }),

      setGiftCard: (g) => set({ appliedGiftCard: g }),

      setStep: (n) => set({ step: n }),

      patch: (p) => set(p as any),

      clearCart: () => set({ items: [] }),

      reset: () =>
        set({
          items: [],
          deliveryMethod: "ship",
          appliedOffer: null,
          appliedGiftCard: null,
          step: 0,
          customerId: null,
          firstName: "",
          lastName: "",
          email: "",
          phone: "",
          address: "",
          addressLine2: "",
          city: "",
          state: "",
          postalCode: "",
          notes: "",
        }),
    }),
    {
      name: "aapawz-shop-cart-v1",
      storage: createJSONStorage(() => localStorage),
    },
  ),
)

// Parse a display price ("$22.00" / "$1,240.50") into integer cents.
// Returns null when the string can't be parsed.
export function parsePriceToCents(p: string | null | undefined): number | null {
  if (!p) return null
  const cleaned = String(p).replace(/[^0-9.]/g, "")
  const v = parseFloat(cleaned)
  if (!isFinite(v) || v <= 0) return null
  return Math.round(v * 100)
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
}

// ---------------------------------------------------------------------------
// Server mirror of the bag (signed-in shoppers only): every bag change is
// debounced-POSTed to /api/shop/bag/sync, which writes commerce_carts +
// commerce_cart_lines. That mirror is what makes the abandoned-cart
// recovery email possible — before it, the bag existed only in this
// browser's localStorage and the server could never follow up. Anonymous
// shoppers get a 401 the sync ignores by design.
// ---------------------------------------------------------------------------
if (typeof window !== "undefined") {
  let bagSyncTimer: ReturnType<typeof setTimeout> | null = null
  let lastBagPayload = ""
  useCart.subscribe((state) => {
    const payload = JSON.stringify(state.items)
    if (payload === lastBagPayload) return
    lastBagPayload = payload
    if (bagSyncTimer) clearTimeout(bagSyncTimer)
    bagSyncTimer = setTimeout(() => {
      fetch("/api/shop/bag/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: state.items }),
      }).catch(() => {})
    }, 1500)
  })
}
