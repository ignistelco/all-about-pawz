// ---------------------------------------------------------------------------
// sellers/stock-bridge.ts — the public stock bridge.
//
// Every public stock read on the platform (the /shop grid, the PDP,
// search cards) derives from the ERP variant's attributes.in_stock
// flag (defaulting true when the variant carries none), while the
// seller's own stock truth is seller_inventory.available. Without
// this mirror, a seller setting their stock to zero changed NOTHING
// the public could see: the product kept rendering in stock and
// purchasable. After every seller stock write (stock editor, bulk
// CSV), the listing's variant flag is set from the seller's quantity
// (available > 0), so the seller's stock change IS the public stock
// state. Items with no ERP chain (a not-yet-approved seller's bare
// listings) are not in the public shop at all, so the join simply
// matches nothing for them.
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function mirrorStockToPublic(
  c: any,
  tenant: string,
  listingId: string,
  available: number,
): Promise<void> {
  await c.query(
    `UPDATE public.erp_product_variants ev
        SET attributes = COALESCE(ev.attributes, '{}'::jsonb)
                         || jsonb_build_object('in_stock', $3 > 0),
            updated_at = now()
       FROM public.seller_listings sl
       JOIN public.commerce_catalog_items ci ON ci.id = sl.product_id
       JOIN public.erp_product_skus es ON es.id = ci.sku_id
      WHERE sl.id = $1::uuid AND sl.tenant_id = $2 AND es.variant_id = ev.id`,
    [listingId, tenant, available],
  )
}
