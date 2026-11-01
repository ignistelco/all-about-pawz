'use client';

// Wish List — My Orders tree (spec §7.3).
// Real: renders the SAME wishlist store the shop's heart buttons write
// (@/lib/wishlist-store, persisted per device), resolved against the
// live catalog for current price/image. Remove writes the store back;
// Add to Bag writes the shop's one cart store. Products the catalog no
// longer carries are listed as unavailable with a remove action, never
// silently dropped.

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Heart, ShoppingBag, Check, X } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';
import { useWishlist } from '@/lib/wishlist-store';
import { useCart } from '@/lib/wizard/cart-store';

interface Resolved { id: string; name: string; slug: string; price: string; priceCents: number; compareAtPriceCents: number | null; image: string | null; inStock: boolean }

export default function WishListPage() {
  const ids = useWishlist((s) => s.ids);
  const toggle = useWishlist((s) => s.toggle);
  const hydrate = useWishlist((s) => s.hydrate);
  const addToBag = useCart((s) => s.add);
  const [resolved, setResolved] = useState<Map<string, Resolved>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);

  // The account-backed list (§2.3): pull the customer's saved items from
  // /api/customer/wishlist and merge anything saved on this device up.
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (ids.length === 0) {
      setResolved(new Map());
      setLoaded(true);
      return;
    }
    let alive = true;
    fetch('/api/customer/products/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
      .then((r) => (r.ok ? r.json() : { products: [] }))
      .then((d) => {
        if (!alive) return;
        setResolved(new Map((d.products || []).map((p: Resolved) => [p.id, p])));
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [ids]);

  if (ids.length === 0) {
    return (
      <PortalEmptyState
        icon={Heart}
        title="My Wish List"
        description="Save the products your pup loves so they're one tap away."
        cta={{ label: 'Browse the Shop', href: '/shop' }}
      />
    );
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Heart className="size-5" /> My Wish List
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          {ids.length} saved {ids.length === 1 ? 'product' : 'products'} — tap the heart on any product in the shop to add more.
        </p>
      </div>

      {!loaded ? (
        <p className="text-[13px] text-muted-foreground">Loading your wish list…</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ids.map((id) => {
            const p = resolved.get(id);
            return (
              <div key={id} className="border border-border rounded-2xl bg-card p-4 flex gap-3.5">
                <div className="size-16 shrink-0 rounded-xl bg-muted overflow-hidden flex items-center justify-center">
                  {p?.image ? (
                    <Image src={p.image} alt={p.name} width={64} height={64} className="size-full object-cover" />
                  ) : (
                    <ShoppingBag className="size-5 text-muted-foreground/50" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  {p ? (
                    <>
                      <p className="text-[13px] font-semibold leading-snug line-clamp-2">{p.name}</p>
                      <p className="mt-1 text-[14px] font-bold">
                        {p.price}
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
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[11px] font-bold uppercase tracking-wide text-brand-teal transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {addedId === p.id ? <><Check className="size-3.5" /> Added</> : 'Add to Bag'}
                        </button>
                        <Link href={`/products/${p.slug}`} className="text-[12px] font-medium text-primary hover:underline">
                          View
                        </Link>
                      </div>
                    </>
                  ) : (
                    <p className="text-[12px] text-muted-foreground">This product is no longer available in the shop.</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  aria-label="Remove from wish list"
                  className="self-start rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
