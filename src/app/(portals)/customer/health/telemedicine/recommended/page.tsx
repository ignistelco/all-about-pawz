'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';

// ============================================================================
// Telemedicine — Customer Portal §22.3, the owner's face: products
// their veterinarian recommended for their pets (GET
// /api/customer/telemedicine/recommendations —
// clinical.vet_product_recommendations with the product's live name,
// brand, price, and PDP slug read from the commerce tables). Buying
// runs through the ordinary shop product page; the orders land on
// the commerce spine and show on the Billing page's product-orders
// section (§8.5).
// ============================================================================

interface Recommendation {
  id: string;
  petName: string | null;
  vetName: string | null;
  productName: string;
  brand: string | null;
  slug: string | null;
  priceCents: number | null;
  note: string | null;
  createdAt: string;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function TelemedicineRecommendedPage() {
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/telemedicine/recommendations', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { recommendations: [] }))
      .then((d) => setRecs(Array.isArray(d.recommendations) ? d.recommendations : []))
      .catch(() => setRecs([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <ShoppingBag className="size-5" /> Recommended by your vet
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Over-the-counter and diet products your veterinarian recommended for your
          pets during their care.
        </p>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card">
        {loading ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">Loading recommendations…</p>
        ) : recs.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <ShoppingBag className="size-8 mx-auto text-muted-foreground/50" />
            <p className="text-[14px] font-medium mt-3">Nothing recommended yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              When your veterinarian recommends a product during a visit, it appears
              here with their note.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {recs.map((r) => (
              <div key={r.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium">{r.productName}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {r.brand ? `${r.brand} · ` : ''}
                      {r.petName ? `for ${r.petName} · ` : ''}
                      {r.vetName ? `recommended by ${r.vetName} · ` : ''}
                      {fmtDate(r.createdAt)}
                    </p>
                    {r.note ? (
                      <p className="text-[12px] text-muted-foreground mt-1">
                        “{r.note}”
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {r.priceCents != null ? (
                      <span className="text-[13px] font-semibold tabular-nums">
                        {money(r.priceCents)}
                      </span>
                    ) : null}
                    {r.slug ? (
                      <Link
                        href={`/products/${r.slug}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        View product
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-[12px] text-muted-foreground">
        Recommendations are your veterinarian&rsquo;s suggestions for your pet — always
        follow the usage directions on the product and your vet&rsquo;s note.
      </p>
    </div>
  );
}
