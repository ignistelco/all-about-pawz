import { create } from "zustand"

// ---------------------------------------------------------------------------
// Quick Add modal state — a tiny global store (the cart-store pattern
// without persistence): any product card anywhere in the chrome can open
// the ONE modal mounted in DesignChrome with its product payload.
//
// The payload is DISPLAY data only (title, image, the price the card
// showed) — every price is re-verified server-side at checkout, exactly
// like the bag. `options` carries purchasable variants ONLY when a
// surface has real option ids; today's cards have none, so the modal
// treats the product itself as the single option.
// ---------------------------------------------------------------------------

export type QuickAddOption = {
  id: string
  label: string
  priceCents: number
}

export type QuickAddProduct = {
  id: string
  name: string
  slug?: string | null
  priceCents: number | null
  image?: string | null
  category?: string | null
  description?: string | null
  ratingAvg?: number | null
  ratingCount?: number
  options?: QuickAddOption[] | null
}

type QuickAddState = {
  product: QuickAddProduct | null
  openQuickAdd: (product: QuickAddProduct) => void
  closeQuickAdd: () => void
}

export const useQuickAdd = create<QuickAddState>()((set) => ({
  product: null,
  openQuickAdd: (product) => set({ product }),
  closeQuickAdd: () => set({ product: null }),
}))
