"use client"

import { create } from "zustand"
import { persist, createJSONStorage } from "zustand/middleware"

// ---------------------------------------------------------------------------
// Wishlist — saved products (zustand, persisted per device for guests).
// Signed-in customers get the account-backed store behind
// /api/customer/wishlist (public.customer_wishlist_items): hydrate()
// merges the account list with anything saved on this device (pushing
// device-only saves up), and toggle() writes through, so the list is
// the customer's — not the browser's. The bag/cart remains the single
// source of truth for checkout.
// ---------------------------------------------------------------------------

type WishlistState = {
  ids: string[]
  hydrated: boolean
  has: (id: string) => boolean
  toggle: (id: string) => void
  hydrate: () => Promise<void>
}

let hydrateInFlight: Promise<void> | null = null

export const useWishlist = create<WishlistState>()(
  persist(
    (set, get) => ({
      ids: [],
      hydrated: false,
      has: (id) => get().ids.includes(id),
      toggle: (id) => {
        const adding = !get().ids.includes(id)
        set((s) => ({
          ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id],
        }))
        if (get().hydrated) {
          fetch("/api/customer/wishlist", {
            method: adding ? "POST" : "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productId: id }),
          }).catch(() => {
            /* local copy stays correct; next hydrate reconciles */
          })
        }
      },
      hydrate: () => {
        if (hydrateInFlight) return hydrateInFlight
        hydrateInFlight = (async () => {
          try {
            const r = await fetch("/api/customer/wishlist")
            if (!r.ok) return
            const d = await r.json().catch(() => ({ ids: [] }))
            const serverIds: string[] = Array.isArray(d?.ids) ? d.ids.map(String) : []
            const localOnly = get().ids.filter((id) => !serverIds.includes(id))
            set({ ids: [...serverIds, ...localOnly], hydrated: true })
            if (localOnly.length > 0) {
              await fetch("/api/customer/wishlist", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ productIds: localOnly }),
              }).catch(() => {})
            }
          } catch {
            /* signed-out or offline: the local store is the whole list */
          } finally {
            hydrateInFlight = null
          }
        })()
        return hydrateInFlight
      },
    }),
    {
      name: "pawz-wishlist",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ ids: s.ids }) as WishlistState,
    },
  ),
)
