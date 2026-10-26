'use client';

// Buy Again — My Orders tree (spec §7.3): reorder favorites.
// Real: every product from the customer's own order history
// (/api/customer/orders), deduped most-recent first, priced from the
// LIVE catalog (/api/customer/products/resolve — never the price frozen
// on the old order). Add to Bag writes the shop's one cart store; items
// the catalog no longer carries say so instead of silently vanishing.

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { RotateCcw, ShoppingBag, Check } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';
import { useCart } from '@/lib/wizard/cart-store';

interface OrderItem { id: string; productId: string | null; name: string; quantity: number; unitPrice: string }
interface CustomerOrder { id: string; placedAt: string | null; items: OrderItem[] }
interface Resolved { id: string; name: string; slug: string; price: string; priceCents: number; compareAtPriceCents: number | null; image: string | null; inStock: boolean }

interface Row { productId: string; name: string; lastOrderedAt: string | null; resolved: Resolved | null }

export default function BuyAgainPage() {
  const addToBag = useCart((s) => s.add);
  const [orders, setOrders] = useState<CustomerOrder[] | null>(null);
  const [resolved, setResolved] = useState<Map<string, Resolved>>(new Map());
  const [addedId, setAddedId] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/customer/orders', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { orders: [] }))
      .then((d) => setOrders(Array.isArray(d.orders) ? d.orders : []))
      .catch(() => setOrders([]));
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!orders) return [];
    const seen = new Map<string, Row>();
    for (const o of orders) {
      for (const it of o.items || []) {
        if (!it.productId || seen.has(it.productId)) continue;
        seen.set(it.productId, {
          productId: it.productId,
          name: it.name,
          lastOrderedAt: o.placedAt,
          resolved: resolved.get(it.productId) || null,
        });
      }
    }
    return [...seen.values()];
  }, [orders, resolved]);

  useEffect(() => {
    if (!orders) return;
    const ids = [...new Set(orders.flatMap((o) => (o.items || []).map((i) => i.productId).filter(Boolean) as string[]))];
    if (ids.length === 0) return;
    fetch('/api/customer/products/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
      .then((r) => (r.ok ? r.json() : { products: [] }))
      .then((d) => setResolved(new Map((d.products || []).map((p: Resolved) => [p.id, p]))))
      .catch(() => {});
  }, [orders]);

  if (orders === null) {
    return <p className="p-6 text-[13px] text-muted-foreground">Loading your past orders…</p>;
  }

  if (rows.length === 0) {
    return (
      <PortalEmptyState
        icon={RotateCcw}
        title="Buy Again"
        description="You can quickly reorder your favorite items from your Buy Again. Every item you've ever purchased will appear here."
        cta={{ label: 'Shop Now', href: '/shop' }}
      />
    );
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <RotateCcw className="size-5" /> Buy Again
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Everything you&apos;ve ordered before — priced at today&apos;s catalog price.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => {
          const p = row.resolved;
          return (
            <div key={row.productId} className="border border-border rounded-2xl bg-card p-4 flex gap-3.5">
              <div className="size-16 shrink-0 rounded-xl bg-muted overflow-hidden flex items-center justify-center">
                {p?.image ? (
                  <Image src={p.image} alt={p.name} width={64} height={64} className="size-full object-cover" />
                ) : (
                  <ShoppingBag className="size-5 text-muted-foreground/50" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold leading-snug line-clamp-2">{p?.name || row.name}</p>
                {p ? (
                  <>
                    <p className="mt-1 text-[14px] font-bold">
                      {p.price}
                      {p.compareAtPriceCents != null && p.compareAtPriceCents > p.priceCents && (
                        <span className="ml-1.5 text-[12px] font-normal text-muted-foreground line-through">
                          ${(p.compareAtPriceCents / 100).toFixed(2)}
                        </span>
                      )}
                      {!p.inStock && <span className="ml-2 text-[11px] font-medium text-destructive">Out of stock</span>}
                    </p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!p.inStock}
                        onClick={() => {
                          addToBag({ productId: p.id, name: p.name, price: p.price, image: p.image });
                          setAddedId(p.id);
                          setTimeout(() => setAddedId((cur) => (cur === p.id ? null : cur)), 1800);
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[11px] font-bold uppercase tracking-wide text-brand-teal transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {addedId === p.id ? <><Check className="size-3.5" /> Added</> : 'Add to Bag'}
                      </button>
                      <Link href={`/products/${p.slug}`} className="text-[12px] font-medium text-primary hover:underline">
                        View
                      </Link>
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-[12px] text-muted-foreground">No longer available in the shop.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
