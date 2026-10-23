// ---------------------------------------------------------------------------
// sellers/public-bust.ts — the visibility contract for seller-side and
// admin-side writes (owner's product test: what a seller does must show
// up in the public store; what admin does must show up in the seller
// portal and on public pages).
//
// The public faces are ISR pages (daily revalidate) over 5-minute
// shared data caches. The enterprise catalog writers bust the page
// routes on every write (lib/enterprise/catalog.ts revalidateShopPaths)
// — that is the platform's freshness contract. Seller-side writes
// (listing retire/price/edit, stock, media, shop page) and admin seller
// decisions historically wrote the database and busted NOTHING, so a
// seller's own change stayed invisible on their own shop page for up
// to a day. Every such write now ends with this bust: the same path
// set the enterprise writers use, so a seller's action and an admin's
// action have the same public latency as a catalog edit.
//
// Best-effort by construction (revalidatePath during build or outside
// a request scope throws; the write already landed and the caches'
// own TTLs remain the backstop — the same floor live.ts documents).
// ---------------------------------------------------------------------------

import { revalidatePath } from "next/cache"

export function bustPublicShopFaces(): void {
  try {
    revalidatePath("/shop", "page")
    revalidatePath("/shop/[...slug]", "page")
    revalidatePath("/products/[slug]", "page")
    revalidatePath("/seller/[slug]", "page")
    revalidatePath("/", "page")
  } catch {
    /* non-fatal — the shared caches expire on their own TTLs */
  }
}

/** One seller's shop faces, by slug — the targeted form for writes
 * that concern a single shop (live flips, shop-page edits). */
export function bustSellerShopFaceBySlug(slug: string | null | undefined): void {
  if (!slug) return
  try {
    revalidatePath(`/seller/${slug}`, "page")
    revalidatePath(`/seller/${slug}/live`, "page")
  } catch {
    /* non-fatal */
  }
}
