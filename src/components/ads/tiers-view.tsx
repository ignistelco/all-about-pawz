"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MetricCard, EmptyState, Button } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Account Tier System (AB7) — the tier catalog is platform reference
// data (ad_account_tiers); the account's standing is its real lifetime
// ad spend against the thresholds, computed by GET /api/ads/tiers.

interface Tier {
  id: string;
  name: string;
  spend_threshold: number;
  benefits: string[];
  sort_order: number;
}
interface TierData {
  tiers: Tier[];
  lifetime_spend: number;
  current: Tier | null;
  next: Tier | null;
  progress_to_next: number;
}

export function TiersView() {
  const [data, setData] = useState<TierData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/tiers")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setData(d);
      })
      .catch(() => setError("We couldn't load your account tier."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="text-sm text-neutral-400">Loading tier…</p>;
  if (data.tiers.length === 0)
    return <EmptyState title="No tiers defined" description="The platform has not published account tiers yet." />;

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Current tier" value={data.current?.name ?? "—"} />
        <MetricCard label="Lifetime ad spend" value={money(data.lifetime_spend)} />
        <MetricCard
          label={data.next ? `To ${data.next.name}` : "Top tier"}
          value={data.next ? money(Math.max(0, data.next.spend_threshold - data.lifetime_spend)) : "Reached"}
          delta={data.next ? `${Math.round(data.progress_to_next * 100)}% of the way there` : "Highest tier reached"}
        />
      </div>
      {data.next && (
        <div className="mb-6 h-2 overflow-hidden rounded-full bg-neutral-100">
          <div className="h-full bg-orange-500" style={{ width: `${Math.round(data.progress_to_next * 100)}%` }} />
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.tiers.map((tier) => {
          const isCurrent = data.current?.id === tier.id;
          return (
            <div
              key={tier.id}
              className={`rounded-xl border bg-white p-5 ${isCurrent ? "border-orange-400 ring-1 ring-orange-200" : "border-neutral-200"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-neutral-900">{tier.name}</h3>
                {isCurrent && <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">Your tier</span>}
              </div>
              <p className="mt-1 text-sm text-neutral-500">
                {tier.spend_threshold === 0 ? "From your first campaign" : `From ${money(tier.spend_threshold)} lifetime spend`}
              </p>
              <ul className="mt-3 space-y-1.5 text-sm text-neutral-700">
                {(tier.benefits ?? []).map((b) => (
                  <li key={b} className="flex gap-2"><span className="text-emerald-500">✓</span>{b}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-sm text-neutral-500">
        Tiers advance automatically as lifetime spend crosses each threshold — there is nothing to
        buy. Spend is the same total serve accrues and billing charges.{" "}
        <Link href="/ads/billing/transactions" className="font-medium text-neutral-900 underline">
          See the billing ledger
        </Link>
        .
      </p>
      <div className="mt-4">
        <Link href="/ads/campaigns/create">
          <Button variant="secondary">Grow spend with a new campaign</Button>
        </Link>
      </div>
    </div>
  );
}
